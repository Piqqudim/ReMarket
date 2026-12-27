import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { PaymentRefundStatus, PaymentStatus, Prisma } from "@prisma/client";

import { requireAdmin } from "@/lib/admin-auth";
import { writeAdminAuditLog } from "@/lib/admin-audit";
import {
  getParentOrderUnallocatedAmount,
  getSellerOrderRefundableAmount,
  getSellerOrderRefundEligibility,
  summarizeSellerOrderRefunds,
} from "@/lib/seller-order-refunds";
import { prisma } from "@/lib/prisma";
import { createPaystackRefund, getPaystackRefundByReference, PaystackError, type PaystackRefund } from "@/lib/paystack";
import { applyPaystackRefundState, type PaystackRefundState } from "@/lib/payment-refunds";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const noStore = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};
const OPEN_REFUND_STATUSES = [PaymentRefundStatus.PENDING, PaymentRefundStatus.PROCESSING, PaymentRefundStatus.NEEDS_ATTENTION] as const;
const MAX_AMOUNT = 2_147_483_647;

type RouteContext = { params: Promise<{ orderId: string; sellerOrderId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status, headers: noStore });
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function getOriginalTransactionReference(payment: { providerReference: string | null; providerTransactionId: string | null }) {
  return payment.providerReference?.trim() || payment.providerTransactionId?.trim() || "";
}
function transactionReferenceFromRefund(refund: PaystackRefund): string | null {
  if (isRecord(refund.transaction) && typeof refund.transaction.reference === "string") return refund.transaction.reference.trim() || null;
  return null;
}
function providerState(value: unknown): PaystackRefundState {
  const normalized = typeof value === "string" ? value.toLowerCase().replaceAll("_", "-") : "pending";
  if (normalized === "processing") return "PROCESSING";
  if (normalized === "needs-attention") return "NEEDS_ATTENTION";
  if (normalized === "failed") return "FAILED";
  if (normalized === "processed") return "PROCESSED";
  return "PENDING";
}
async function markUncertain(refundId: string, reason: string) {
  await prisma.paymentRefund.update({ where: { id: refundId }, data: { failureReason: reason.slice(0, 500) } });
}
async function applyProviderRefund(
  refundId: string,
  localReference: string,
  expectedAmountNaira: number,
  expectedTransactionReference: string,
  providerRefund: PaystackRefund,
) {
  const amountMatches = typeof providerRefund.amount === "number" && providerRefund.amount === expectedAmountNaira * 100;
  const currencyMatches = typeof providerRefund.currency === "string" && providerRefund.currency.toUpperCase() === "NGN";
  const referenceMatches = providerRefund.reference === localReference;
  const returnedTransaction = transactionReferenceFromRefund(providerRefund);
  const transactionMatches = returnedTransaction === null || returnedTransaction === expectedTransactionReference;
  if (!amountMatches || !currencyMatches || !referenceMatches || !transactionMatches) {
    await applyPaystackRefundState({
      refundId,
      state: "NEEDS_ATTENTION",
      providerStatus: typeof providerRefund.status === "string" ? providerRefund.status : "response-mismatch",
      providerRefundId: providerRefund.id === undefined || providerRefund.id === null ? null : String(providerRefund.id),
      failureReason: "Paystack refund response did not match the seller-order refund amount, currency, reference or transaction. Manual reconciliation is required.",
    });
    return false;
  }
  const state = providerState(providerRefund.status);
  await applyPaystackRefundState({
    refundId,
    state,
    providerStatus: typeof providerRefund.status === "string" ? providerRefund.status : state.toLowerCase(),
    providerRefundId: providerRefund.id === undefined || providerRefund.id === null ? null : String(providerRefund.id),
  });
  return true;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const access = await requireAdmin();
    if (!access.authorized) return access.response;
    const { orderId, sellerOrderId } = await context.params;
    if (!orderId || orderId.length > 128 || !sellerOrderId || sellerOrderId.length > 128) return errorResponse("Invalid order or seller-order reference.", 400);

    const sellerOrder = await prisma.sellerOrder.findFirst({
      where: { id: sellerOrderId, orderId },
      select: {
        id: true, sellerOrderCode: true, status: true, subtotal: true,
        sellerFundedDiscount: true, platformFundedDiscount: true,
        shipments: { take: 1, select: { id: true } },
        dispute: { select: { id: true, status: true } },
        refunds: {
          orderBy: { createdAt: "desc" },
          select: { id: true, amount: true, currency: true, reason: true, status: true, providerRefundReference: true, providerStatus: true, failureReason: true, requestedAt: true, processedAt: true, failedAt: true },
        },
        order: {
          select: {
            id: true, orderCode: true, paidAt: true,
            sellerOrders: { select: { subtotal: true, sellerFundedDiscount: true, platformFundedDiscount: true } },
            payments: {
              where: { provider: "PAYSTACK", status: { in: [PaymentStatus.SUCCESS, PaymentStatus.PARTIALLY_REFUNDED] } },
              orderBy: { createdAt: "desc" },
              take: 1,
              select: {
                id: true, amount: true, currency: true, status: true, provider: true,
                providerReference: true, providerTransactionId: true, paidAt: true,
                refunds: { select: { id: true, amount: true, status: true, sellerOrderId: true } },
              },
            },
          },
        },
      },
    });
    if (!sellerOrder) return errorResponse("Seller order not found for this parent order.", 404);

    let sellerOrderAmount = 0;
    try {
      sellerOrderAmount = getSellerOrderRefundableAmount(sellerOrder);
    } catch {
      return errorResponse("The seller-order refund allocation is invalid and requires manual review.", 409);
    }
    const summary = summarizeSellerOrderRefunds(sellerOrder.refunds);
    const payment = sellerOrder.order.payments[0] ?? null;
    const paymentSummary = payment ? summarizeSellerOrderRefunds(payment.refunds) : { reservedAmount: 0, processedAmount: 0, hasOpenRefund: false };
    const activeRefunds = payment?.refunds.filter((refund) => refund.status !== PaymentRefundStatus.FAILED) ?? [];
    const parentReserved = activeRefunds.filter((refund) => refund.sellerOrderId === null).reduce((total, refund) => total + refund.amount, 0);
    let parentCapacity = 0;
    let parentAllocationValid = true;
    try {
      parentCapacity = payment
        ? getParentOrderUnallocatedAmount(payment.amount, sellerOrder.order.sellerOrders)
        : 0;
    } catch {
      parentAllocationValid = false;
      parentCapacity = 0;
    }
    const hasParentScopeConflict = !parentAllocationValid || parentReserved > parentCapacity;
    const originalReference = payment ? getOriginalTransactionReference(payment) : "";
    const providerVerified = Boolean(
      payment && payment.currency.toUpperCase() === "NGN" && sellerOrder.order.paidAt && payment.paidAt && originalReference &&
      (payment.status === PaymentStatus.SUCCESS || payment.status === PaymentStatus.PARTIALLY_REFUNDED),
    );
    const availableSellerOrderRefundAmount = Math.max(0, Math.min(
      sellerOrderAmount - summary.reservedAmount,
      (payment?.amount ?? 0) - paymentSummary.reservedAmount,
    ));
    const hasOpenRefund = paymentSummary.hasOpenRefund;
    const hasSellerScopeConflict = summary.reservedAmount > sellerOrderAmount ||
      Boolean(payment && paymentSummary.reservedAmount > payment.amount);
    const refundEligibility = getSellerOrderRefundEligibility({
      status: sellerOrder.status,
      shipmentCount: sellerOrder.shipments.length,
      disputeStatus: sellerOrder.dispute?.status ?? null,
    });
    const { preDispatchRefundEligible, disputeRefundEligible } = refundEligibility;
    const canInitiate = Boolean(
      providerVerified && !hasParentScopeConflict && !hasSellerScopeConflict && !hasOpenRefund &&
      availableSellerOrderRefundAmount > 0 &&
      refundEligibility.canRefund,
    );
    return NextResponse.json({
      success: true,
      sellerOrder: { id: sellerOrder.id, sellerOrderCode: sellerOrder.sellerOrderCode, status: sellerOrder.status },
      hasOpenDispute: sellerOrder.dispute !== null && sellerOrder.dispute !== undefined && ["OPEN", "SELLER_RESPONDED", "ESCALATED"].includes(sellerOrder.dispute.status),
      disputeRefundEligible,
      preDispatchRefundEligible,
      paymentId: payment?.id ?? null,
      currency: payment?.currency ?? "NGN",
      sellerOrderRefundableAmount: sellerOrderAmount,
      reservedSellerOrderRefundAmount: summary.reservedAmount,
      processedSellerOrderRefundAmount: summary.processedAmount,
      availableSellerOrderRefundAmount,
      hasOpenRefund,
      parentRefundableAmount: parentCapacity,
      reservedParentRefundAmount: parentReserved,
      hasParentScopeConflict,
      hasSellerScopeConflict,
      parentAllocationValid,
      providerVerified,
      canInitiate,
      deliveryFeeExcluded: true,
      refunds: sellerOrder.refunds,
    }, { status: 200, headers: noStore });
  } catch (error) {
    console.error("ADMIN_SELLER_ORDER_REFUNDS_GET_ERROR:", error);
    return errorResponse("Unable to load seller-order refund records.", 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const access = await requireAdmin();
    if (!access.authorized) return access.response;
    const { orderId, sellerOrderId } = await context.params;
    if (!orderId || orderId.length > 128 || !sellerOrderId || sellerOrderId.length > 128) return errorResponse("Invalid order or seller-order reference.", 400);

    const body: unknown = await request.json().catch(() => null);
    if (!isRecord(body)) return errorResponse("A valid JSON request body is required.", 400);
    const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
    const amount = typeof body.amount === "number" ? body.amount : Number.NaN;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
    if (!paymentId || paymentId.length > 100) return errorResponse("A verified Paystack payment is required.", 400);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT) return errorResponse("Refund amount must be a positive whole amount in NGN.", 400);
    if (reason.length < 10 || reason.length > 500) return errorResponse("Provide a refund reason between 10 and 500 characters.", 400);
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey)) return errorResponse("A valid refund request key is required.", 400);

    const existingByKey = await prisma.paymentRefund.findUnique({
      where: { idempotencyKey },
      select: { id: true, orderId: true, paymentId: true, sellerOrderId: true, amount: true, status: true, providerRefundReference: true },
    });
    if (existingByKey) {
      if (existingByKey.orderId !== orderId || existingByKey.paymentId !== paymentId || existingByKey.sellerOrderId !== sellerOrderId || existingByKey.amount !== amount) {
        return errorResponse("This request key has already been used for a different refund.", 409);
      }
      return NextResponse.json({ success: true, alreadySubmitted: true, refund: existingByKey, message: "This seller-order refund was already recorded. Reconcile its status; it will not be submitted twice." }, { status: 200, headers: noStore });
    }

    const refundReference = `rmkt_sor_${randomUUID().replaceAll("-", "")}`;
    const customerNote = `Refund for seller order ${sellerOrderId}`.slice(0, 100);
    const merchantNote = `ReMarket seller-order refund: ${reason}`.slice(0, 200);
    let reservation: { id: string; orderCode: string; sellerOrderCode: string; transactionReference: string };
    try {
      reservation = await prisma.$transaction(async (tx) => {
        // Lock the seller-order row shared with payout initiation. This makes
        // a refund reservation and a transfer claim mutually ordered.
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "SellerOrder" WHERE "id" = ${sellerOrderId} AND "orderId" = ${orderId} FOR UPDATE
        `;
        const sellerOrder = await tx.sellerOrder.findFirst({
          where: { id: sellerOrderId, orderId },
          select: {
            id: true, sellerOrderCode: true, status: true, subtotal: true,
            sellerFundedDiscount: true, platformFundedDiscount: true,
            shipments: { take: 1, select: { id: true } },
            dispute: { select: { id: true, status: true } },
            settlement: { select: { payout: { select: { status: true } } } },
            order: {
              select: {
                id: true, orderCode: true, paidAt: true,
                sellerOrders: { select: { subtotal: true, sellerFundedDiscount: true, platformFundedDiscount: true } },
              },
            },
          },
        });
        if (!sellerOrder) throw new Error("SELLER_ORDER_NOT_FOUND");
        const refundEligibility = getSellerOrderRefundEligibility({
          status: sellerOrder.status,
          shipmentCount: sellerOrder.shipments.length,
          disputeStatus: sellerOrder.dispute?.status ?? null,
        });
        const disputeRefundEligible = refundEligibility.disputeRefundEligible;
        if (!refundEligibility.canRefund) throw new Error("SELLER_ORDER_NOT_REFUNDABLE");
        const payoutStatus = sellerOrder.settlement?.payout?.status ?? null;
        if (payoutStatus && ["INITIATING", "PENDING", "SUCCESS", "REVERSED", "REQUIRES_REVIEW"].includes(payoutStatus)) {
          throw new Error("SELLER_PAYOUT_RECONCILIATION_REQUIRED");
        }

        const payment = await tx.payment.findFirst({
          where: { id: paymentId, orderId, provider: "PAYSTACK", status: { in: [PaymentStatus.SUCCESS, PaymentStatus.PARTIALLY_REFUNDED] } },
          select: { id: true, amount: true, currency: true, status: true, providerReference: true, providerTransactionId: true, paidAt: true },
        });
        if (!payment || !sellerOrder.order.paidAt || !payment.paidAt || payment.currency.toUpperCase() !== "NGN") throw new Error("PAYMENT_NOT_REFUNDABLE");
        const transactionReference = getOriginalTransactionReference(payment);
        if (!transactionReference) throw new Error("PAYMENT_REFERENCE_MISSING");
        const refundWindowStart = new Date();
        refundWindowStart.setFullYear(refundWindowStart.getFullYear() - 1);
        if (payment.paidAt < refundWindowStart) throw new Error("REFUND_WINDOW_EXPIRED");

        const parentTotals = await tx.paymentRefund.aggregate({
          where: { paymentId, sellerOrderId: null, status: { not: PaymentRefundStatus.FAILED } },
          _sum: { amount: true },
        });
        const parentReserved = parentTotals._sum.amount ?? 0;
        let parentCapacity = 0;
        try { parentCapacity = getParentOrderUnallocatedAmount(payment.amount, sellerOrder.order.sellerOrders); }
        catch { throw new Error("REFUND_ALLOCATION_INVALID"); }
        if (parentReserved > parentCapacity) throw new Error("REFUND_SCOPE_CONFLICT");

        const openRefund = await tx.paymentRefund.findFirst({ where: { paymentId, status: { in: [...OPEN_REFUND_STATUSES] } }, select: { id: true } });
        if (openRefund) throw new Error("REFUND_ALREADY_IN_PROGRESS");

        const allocation = getSellerOrderRefundableAmount(sellerOrder);
        const sellerRefunds = await tx.paymentRefund.aggregate({
          where: { paymentId, sellerOrderId, status: { not: PaymentRefundStatus.FAILED } },
          _sum: { amount: true },
        });
        const sellerReserved = sellerRefunds._sum.amount ?? 0;
        const paymentRefunds = await tx.paymentRefund.aggregate({
          where: { paymentId, status: { not: PaymentRefundStatus.FAILED } },
          _sum: { amount: true },
        });
        const paymentReserved = paymentRefunds._sum.amount ?? 0;
        if (sellerReserved > allocation || paymentReserved > payment.amount) throw new Error("REFUND_SCOPE_CONFLICT");
        const available = Math.max(0, Math.min(allocation - sellerReserved, payment.amount - paymentReserved));
        if (available <= 0 || amount > available) throw new Error("REFUND_AMOUNT_EXCEEDS_AVAILABLE");

        const refund = await tx.paymentRefund.create({
          data: {
            orderId, paymentId, sellerOrderId,
            initiatedById: access.user.id,
            amount, currency: "NGN", reason, customerNote, merchantNote,
            provider: "PAYSTACK", providerRefundReference: refundReference,
            providerTransactionReference: transactionReference,
            idempotencyKey,
          },
          select: { id: true },
        });

        await writeAdminAuditLog(tx, {
          adminId: access.user.id,
          action: "SELLER_ORDER_PAYMENT_REFUND_INITIATED",
          entityType: "PAYMENT_REFUND",
          entityId: refund.id,
          reason,
          afterData: {
            orderId, orderCode: sellerOrder.order.orderCode,
            sellerOrderId, sellerOrderCode: sellerOrder.sellerOrderCode,
            paymentId, amount, currency: "NGN", provider: "PAYSTACK",
            providerRefundReference: refundReference, status: PaymentRefundStatus.PENDING,
            refundContext: disputeRefundEligible ? "OPEN_DISPUTE" : "PRE_DISPATCH",
            disputeId: disputeRefundEligible ? sellerOrder.dispute?.id ?? null : null,
          } as Prisma.InputJsonValue,
        });
        return { id: refund.id, orderCode: sellerOrder.order.orderCode, sellerOrderCode: sellerOrder.sellerOrderCode, transactionReference };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "SELLER_ORDER_NOT_FOUND") return errorResponse("Seller order not found for this parent order.", 404);
      if (message === "SELLER_ORDER_NOT_REFUNDABLE") return errorResponse("Seller-order refunds are available before courier booking or dispatch, or after dispatch/delivery only while a buyer dispute is open.", 409);
      if (message === "SELLER_PAYOUT_RECONCILIATION_REQUIRED") return errorResponse("A seller transfer has already started, completed or entered financial review. This refund requires manual financial reconciliation before it can be submitted.", 409);
      if (message === "PAYMENT_NOT_REFUNDABLE") return errorResponse("Only verified, successful NGN Paystack payments can be refunded.", 409);
      if (message === "PAYMENT_REFERENCE_MISSING") return errorResponse("The original Paystack transaction reference is missing. Manual reconciliation is required.", 409);
      if (message === "REFUND_WINDOW_EXPIRED") return errorResponse("Paystack only supports ordinary refunds for transactions within its one-year refund window.", 409);
      if (message === "REFUND_ALLOCATION_INVALID") return errorResponse("Seller-order allocations exceed the verified payment amount. Refund allocation requires manual review.", 409);
      if (message === "REFUND_SCOPE_CONFLICT") return errorResponse("Existing refund records exceed this seller-order allocation or the original payment balance. Refund allocation requires manual review.", 409);
      if (message === "REFUND_ALREADY_IN_PROGRESS") return errorResponse("Another refund for this payment is pending or processing. Reconcile it before starting a seller-order refund.", 409);
      if (message === "REFUND_AMOUNT_EXCEEDS_AVAILABLE") return errorResponse("The requested amount exceeds this seller order's remaining refundable allocation or the payment's remaining balance.", 409);
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        const existing = await prisma.paymentRefund.findUnique({ where: { idempotencyKey }, select: { id: true, orderId: true, paymentId: true, sellerOrderId: true, amount: true, status: true, providerRefundReference: true } });
        if (existing && existing.orderId === orderId && existing.paymentId === paymentId && existing.sellerOrderId === sellerOrderId && existing.amount === amount) {
          return NextResponse.json({ success: true, alreadySubmitted: true, refund: existing }, { status: 200, headers: noStore });
        }
        if (error.code === "P2034") return errorResponse("Another refund request was submitted at the same time. Refresh the payment record before trying again.", 409);
      }
      throw error;
    }

    try {
      const providerRefund = await createPaystackRefund({
        transactionReference: reservation.transactionReference,
        amountKobo: amount * 100,
        reference: refundReference,
        currency: "NGN",
        customerNote,
        merchantNote,
      });
      const matched = await applyProviderRefund(reservation.id, refundReference, amount, reservation.transactionReference, providerRefund);
      const refund = await prisma.paymentRefund.findUnique({ where: { id: reservation.id }, select: { id: true, sellerOrderId: true, amount: true, currency: true, status: true, providerStatus: true, providerRefundReference: true, requestedAt: true, processedAt: true, failureReason: true } });
      return NextResponse.json({ success: true, accepted: matched, refund }, { status: matched ? 201 : 202, headers: noStore });
    } catch (error) {
      if (error instanceof PaystackError && error.status === 409) {
        try {
          const existingRefunds = await getPaystackRefundByReference(refundReference);
          const matching = existingRefunds.find((item) => item.reference === refundReference);
          if (matching) {
            const matched = await applyProviderRefund(reservation.id, refundReference, amount, reservation.transactionReference, matching);
            const refund = await prisma.paymentRefund.findUnique({ where: { id: reservation.id }, select: { id: true, sellerOrderId: true, amount: true, currency: true, status: true, providerStatus: true, providerRefundReference: true, requestedAt: true, processedAt: true, failureReason: true } });
            return NextResponse.json({ success: true, accepted: matched, alreadyExistsAtProvider: true, refund }, { status: 200, headers: noStore });
          }
        } catch (reconcileError) {
          console.error("PAYSTACK_SELLER_ORDER_REFUND_DUPLICATE_RECONCILIATION_ERROR:", reconcileError);
        }
        await markUncertain(reservation.id, "Paystack reported that this refund reference already exists, but its current status could not be retrieved. Reconciliation is required before another refund is attempted.");
        return NextResponse.json({ success: true, accepted: false, reconciliationRequired: true, message: "Paystack already has this refund reference. Its status could not be confirmed; do not submit another refund." }, { status: 202, headers: noStore });
      }
      if (error instanceof PaystackError && error.status >= 400 && error.status < 500 && error.status !== 408) {
        await applyPaystackRefundState({
          refundId: reservation.id,
          state: "FAILED",
          providerStatus: "request-rejected",
          failureReason: (error.providerMessage || error.message).slice(0, 500),
        });
        return errorResponse(error.providerMessage || "Paystack rejected the refund request.", 422);
      }
      console.error("PAYSTACK_SELLER_ORDER_REFUND_CREATE_UNCERTAIN:", error);
      await markUncertain(reservation.id, "The refund request outcome could not be confirmed. Reconcile this saved provider reference before trying again.");
      return NextResponse.json({ success: true, accepted: false, reconciliationRequired: true, message: "Paystack's response could not be confirmed. The refund is reserved and must be reconciled before another refund." }, { status: 202, headers: noStore });
    }
  } catch (error) {
    console.error("ADMIN_SELLER_ORDER_REFUND_POST_ERROR:", error);
    return errorResponse("Unable to initiate the seller-order refund.", 500);
  }
}
