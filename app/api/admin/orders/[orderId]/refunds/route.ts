import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { PaymentRefundStatus, PaymentStatus, Prisma } from "@prisma/client";

import { requireAdmin } from "@/lib/admin-auth";
import { writeAdminAuditLog } from "@/lib/admin-audit";
import { prisma } from "@/lib/prisma";
import { createPaystackRefund, getPaystackRefundByReference, PaystackError, type PaystackRefund } from "@/lib/paystack";
import { applyPaystackRefundState, type PaystackRefundState } from "@/lib/payment-refunds";
import { getAvailableParentRefundAmount, getParentOrderUnallocatedAmount } from "@/lib/seller-order-refunds";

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

type RouteContext = { params: Promise<{ orderId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status, headers: noStore });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function providerState(value: unknown): PaystackRefundState {
  const normalized = typeof value === "string" ? value.toLowerCase().replaceAll("_", "-") : "pending";
  if (normalized === "processing") return "PROCESSING";
  if (normalized === "needs-attention") return "NEEDS_ATTENTION";
  if (normalized === "failed") return "FAILED";
  if (normalized === "processed") return "PROCESSED";
  return "PENDING";
}

function getOriginalTransactionReference(payment: { providerReference: string | null; providerTransactionId: string | null }) {
  // The provider reference is the stable value emitted in Paystack refund webhooks.
  return payment.providerReference?.trim() || payment.providerTransactionId?.trim() || "";
}

function transactionReferenceFromRefund(refund: PaystackRefund): string | null {
  if (isRecord(refund.transaction) && typeof refund.transaction.reference === "string") {
    return refund.transaction.reference.trim() || null;
  }
  return null;
}

async function updateUncertainRefund(refundId: string, message: string) {
  await prisma.paymentRefund.update({
    where: { id: refundId },
    data: { failureReason: message.slice(0, 500) },
  });
}

async function applyProviderRefund(refundId: string, localReference: string, expectedAmountNaira: number, expectedTransactionReference: string, providerRefund: PaystackRefund) {
  const amountMatches = typeof providerRefund.amount === "number" && providerRefund.amount === expectedAmountNaira * 100;
  const currencyMatches = typeof providerRefund.currency === "string" && providerRefund.currency.toUpperCase() === "NGN";
  const referenceMatches = providerRefund.reference === localReference;
  const transactionReference = transactionReferenceFromRefund(providerRefund);
  const transactionMatches = transactionReference === null || transactionReference === expectedTransactionReference;

  if (!amountMatches || !currencyMatches || !referenceMatches || !transactionMatches) {
    await applyPaystackRefundState({
      refundId,
      state: "NEEDS_ATTENTION",
      providerStatus: typeof providerRefund.status === "string" ? providerRefund.status : "response-mismatch",
      providerRefundId: providerRefund.id === undefined || providerRefund.id === null ? null : String(providerRefund.id),
      failureReason: "Paystack refund response did not match the local refund amount, currency, reference or transaction. Manual reconciliation is required.",
    });
    return { matched: false as const, status: PaymentRefundStatus.NEEDS_ATTENTION };
  }

  const status = providerState(providerRefund.status);
  const providerRefundId = providerRefund.id === undefined || providerRefund.id === null ? null : String(providerRefund.id);
  const result = await applyPaystackRefundState({
    refundId,
    state: status,
    providerStatus: typeof providerRefund.status === "string" ? providerRefund.status : status.toLowerCase(),
    providerRefundId,
  });
  return { matched: true as const, status: result.found && "status" in result ? result.status : status };
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const access = await requireAdmin();
    if (!access.authorized) return access.response;

    const { orderId } = await context.params;
    if (!orderId || orderId.length > 128) return errorResponse("Invalid order reference.", 400);

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        sellerOrders: { select: { subtotal: true, sellerFundedDiscount: true, platformFundedDiscount: true } },
        payments: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true, amount: true, currency: true, status: true, provider: true,
            providerReference: true, providerTransactionId: true, paidAt: true,
            refunds: {
              orderBy: { createdAt: "desc" },
              select: {
                id: true, amount: true, currency: true, reason: true, customerNote: true,
                providerRefundReference: true, providerStatus: true, status: true,
                sellerOrderId: true,
                sellerOrder: { select: { sellerOrderCode: true } },
                failureReason: true, requestedAt: true, processedAt: true, failedAt: true,
              },
            },
          },
        },
      },
    });
    if (!order) return errorResponse("Order not found.", 404);

    const payments = order.payments.map((payment) => {
      const activeRefunds = payment.refunds.filter((refund) => refund.status !== PaymentRefundStatus.FAILED);
      const reserved = activeRefunds.reduce((total, refund) => total + refund.amount, 0);
      const parentReserved = activeRefunds.filter((refund) => refund.sellerOrderId === null).reduce((total, refund) => total + refund.amount, 0);
      const hasSellerOrderRefunds = activeRefunds.some((refund) => refund.sellerOrderId !== null);
      let parentCapacity = 0;
      let parentAllocationValid = true;
      try { parentCapacity = getParentOrderUnallocatedAmount(payment.amount, order.sellerOrders); } catch { parentAllocationValid = false; parentCapacity = 0; }
      const hasParentScopeConflict = !parentAllocationValid || (hasSellerOrderRefunds && parentReserved > parentCapacity);
      const hasOpenRefund = payment.refunds.some((refund) => OPEN_REFUND_STATUSES.includes(refund.status as (typeof OPEN_REFUND_STATUSES)[number]));
      return {
        ...payment,
        providerVerified: payment.provider === "PAYSTACK" && payment.currency.toUpperCase() === "NGN" &&
          (payment.status === PaymentStatus.SUCCESS || payment.status === PaymentStatus.PARTIALLY_REFUNDED || payment.status === PaymentStatus.REFUNDED) &&
          Boolean(getOriginalTransactionReference(payment)) && payment.paidAt !== null,
        parentRefundableAmount: parentCapacity,
        reservedParentRefundAmount: parentReserved,
        availableRefundAmount: parentAllocationValid ? getAvailableParentRefundAmount({
          paymentAmount: payment.amount, totalReserved: reserved, parentReserved,
          parentCapacity, hasSellerOrderRefunds,
        }) : 0,
        hasParentScopeConflict,
        hasOpenRefund,
        hasSellerOrderRefunds,
      };
    });

    return NextResponse.json({ success: true, payments }, { status: 200, headers: noStore });
  } catch (error) {
    console.error("ADMIN_ORDER_REFUNDS_GET_ERROR:", error);
    return errorResponse("Unable to load refund records.", 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const access = await requireAdmin();
    if (!access.authorized) return access.response;

    const { orderId } = await context.params;
    if (!orderId || orderId.length > 128) return errorResponse("Invalid order reference.", 400);

    const body: unknown = await request.json().catch(() => null);
    if (!isRecord(body)) return errorResponse("A valid JSON request body is required.", 400);

    const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
    const amount = typeof body.amount === "number" ? body.amount : Number.NaN;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";

    if (!paymentId || paymentId.length > 100) return errorResponse("A valid payment ID is required.", 400);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT) return errorResponse("Refund amount must be a positive whole amount in NGN.", 400);
    if (reason.length < 10 || reason.length > 500) return errorResponse("Provide a refund reason between 10 and 500 characters.", 400);
    if (!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey)) return errorResponse("A valid refund request key is required.", 400);

    const existingByKey = await prisma.paymentRefund.findUnique({
      where: { idempotencyKey },
      select: { id: true, orderId: true, paymentId: true, sellerOrderId: true, amount: true, status: true, providerRefundReference: true },
    });
    if (existingByKey) {
      if (existingByKey.orderId !== orderId || existingByKey.paymentId !== paymentId || existingByKey.sellerOrderId !== null || existingByKey.amount !== amount) {
        return errorResponse("This request key has already been used for a different refund.", 409);
      }
      return NextResponse.json({ success: true, alreadySubmitted: true, refund: existingByKey, message: "This refund request was already recorded. Refresh or reconcile its status; it will not be submitted twice." }, { status: 200, headers: noStore });
    }

    const refundReference = `rmkt_rf_${randomUUID().replaceAll("-", "")}`;
    const customerNote = `Refund for ReMarket order ${orderId}`.slice(0, 100);
    const merchantNote = `ReMarket Admin refund: ${reason}`.slice(0, 200);

    let reservation: { id: string; orderCode: string; paymentAmount: number; transactionReference: string };
    try {
      reservation = await prisma.$transaction(async (tx) => {
        const order = await tx.order.findUnique({
          where: { id: orderId },
          select: {
            id: true, orderCode: true,
            sellerOrders: { select: { subtotal: true, sellerFundedDiscount: true, platformFundedDiscount: true } },
          },
        });
        if (!order) throw new Error("ORDER_NOT_FOUND");

        const payment = await tx.payment.findFirst({
          where: { id: paymentId, orderId },
          select: { id: true, amount: true, currency: true, status: true, provider: true, providerReference: true, providerTransactionId: true, paidAt: true },
        });
        if (!payment) throw new Error("PAYMENT_NOT_FOUND");
        if (payment.provider !== "PAYSTACK" || payment.currency.toUpperCase() !== "NGN" || !payment.paidAt || (payment.status !== PaymentStatus.SUCCESS && payment.status !== PaymentStatus.PARTIALLY_REFUNDED)) {
          throw new Error("PAYMENT_NOT_REFUNDABLE");
        }
        const transactionReference = getOriginalTransactionReference(payment);
        if (!transactionReference) throw new Error("PAYMENT_REFERENCE_MISSING");
        const refundWindowStart = new Date();
        refundWindowStart.setFullYear(refundWindowStart.getFullYear() - 1);
        if (payment.paidAt < refundWindowStart) throw new Error("REFUND_WINDOW_EXPIRED");

        const openRefund = await tx.paymentRefund.findFirst({ where: { paymentId, status: { in: [...OPEN_REFUND_STATUSES] } }, select: { id: true } });
        if (openRefund) throw new Error("REFUND_ALREADY_IN_PROGRESS");

        const totals = await tx.paymentRefund.aggregate({
          where: { paymentId, status: { not: PaymentRefundStatus.FAILED } },
          _sum: { amount: true },
        });
        const parentTotals = await tx.paymentRefund.aggregate({
          where: { paymentId, sellerOrderId: null, status: { not: PaymentRefundStatus.FAILED } },
          _sum: { amount: true },
        });
        const sellerScopedRefund = await tx.paymentRefund.findFirst({
          where: { paymentId, sellerOrderId: { not: null }, status: { not: PaymentRefundStatus.FAILED } },
          select: { id: true },
        });
        const alreadyReserved = totals._sum.amount ?? 0;
        const parentReserved = parentTotals._sum.amount ?? 0;
        let parentCapacity = 0;
        try { parentCapacity = getParentOrderUnallocatedAmount(payment.amount, order.sellerOrders); }
        catch { throw new Error("REFUND_ALLOCATION_INVALID"); }
        const available = getAvailableParentRefundAmount({
          paymentAmount: payment.amount, totalReserved: alreadyReserved, parentReserved,
          parentCapacity, hasSellerOrderRefunds: sellerScopedRefund !== null,
        });
        if (available <= 0 || amount > available) throw new Error("REFUND_AMOUNT_EXCEEDS_AVAILABLE");

        const refund = await tx.paymentRefund.create({
          data: {
            orderId,
            paymentId,
            initiatedById: access.user.id,
            amount,
            currency: "NGN",
            reason,
            customerNote,
            merchantNote,
            provider: "PAYSTACK",
            providerRefundReference: refundReference,
            providerTransactionReference: transactionReference,
            idempotencyKey,
          },
          select: { id: true },
        });

        await writeAdminAuditLog(tx, {
          adminId: access.user.id,
          action: "PAYMENT_REFUND_INITIATED",
          entityType: "PAYMENT_REFUND",
          entityId: refund.id,
          reason,
          afterData: {
            orderId,
            orderCode: order.orderCode,
            paymentId,
            amount,
            currency: "NGN",
            provider: "PAYSTACK",
            providerRefundReference: refundReference,
            status: PaymentRefundStatus.PENDING,
          } as Prisma.InputJsonValue,
        });

        return { id: refund.id, orderCode: order.orderCode, paymentAmount: payment.amount, transactionReference };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "ORDER_NOT_FOUND") return errorResponse("Order not found.", 404);
      if (message === "PAYMENT_NOT_FOUND") return errorResponse("Payment not found for this order.", 404);
      if (message === "PAYMENT_NOT_REFUNDABLE") return errorResponse("Only verified, successful NGN Paystack payments can be refunded.", 409);
      if (message === "PAYMENT_REFERENCE_MISSING") return errorResponse("The original Paystack transaction reference is missing. Manual reconciliation is required.", 409);
      if (message === "REFUND_WINDOW_EXPIRED") return errorResponse("Paystack only supports refunds for transactions within its one-year refund window, except dispute-related refunds.", 409);
      if (message === "REFUND_ALLOCATION_INVALID") return errorResponse("Seller-order allocations exceed the verified payment amount. Refund allocation requires manual review.", 409);
      if (message === "REFUND_ALREADY_IN_PROGRESS") return errorResponse("A refund for this payment is already pending or processing. Reconcile it before starting another refund.", 409);
      if (message === "REFUND_AMOUNT_EXCEEDS_AVAILABLE") return errorResponse("The requested amount exceeds the remaining refundable balance.", 409);
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2002" || error.code === "P2034")) {
        const existing = await prisma.paymentRefund.findUnique({ where: { idempotencyKey }, select: { id: true, orderId: true, paymentId: true, sellerOrderId: true, amount: true, status: true, providerRefundReference: true } });
        if (existing && existing.orderId === orderId && existing.paymentId === paymentId && existing.sellerOrderId === null && existing.amount === amount) {
          return NextResponse.json({ success: true, alreadySubmitted: true, refund: existing }, { status: 200, headers: noStore });
        }
        if (error.code === "P2034") return errorResponse("Another refund request for this payment was submitted at the same time. Refresh the payment record before trying again.", 409);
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
      const applied = await applyProviderRefund(reservation.id, refundReference, amount, reservation.transactionReference, providerRefund);
      const refund = await prisma.paymentRefund.findUnique({ where: { id: reservation.id }, select: { id: true, amount: true, currency: true, status: true, providerStatus: true, providerRefundReference: true, requestedAt: true, processedAt: true, failureReason: true } });
      return NextResponse.json({ success: true, accepted: applied.matched, refund }, { status: applied.matched ? 201 : 202, headers: noStore });
    } catch (error) {
      if (error instanceof PaystackError && error.status === 409) {
        try {
          const existingRefunds = await getPaystackRefundByReference(refundReference);
          const matching = existingRefunds.find((item) => item.reference === refundReference);
          if (matching) {
            const applied = await applyProviderRefund(reservation.id, refundReference, amount, reservation.transactionReference, matching);
            const refund = await prisma.paymentRefund.findUnique({ where: { id: reservation.id }, select: { id: true, amount: true, currency: true, status: true, providerStatus: true, providerRefundReference: true, requestedAt: true, processedAt: true, failureReason: true } });
            return NextResponse.json({ success: true, accepted: applied.matched, alreadyExistsAtProvider: true, refund }, { status: 200, headers: noStore });
          }
        } catch (reconcileError) {
          console.error("PAYSTACK_REFUND_DUPLICATE_REFERENCE_RECONCILIATION_ERROR:", reconcileError);
        }
        await updateUncertainRefund(reservation.id, "Paystack reported that this refund reference already exists, but its current status could not be retrieved. Reconciliation is required before another refund is attempted.");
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

      console.error("PAYSTACK_REFUND_CREATE_UNCERTAIN:", error);
      await updateUncertainRefund(reservation.id, "The refund request outcome could not be confirmed. The request reference is saved; reconcile it with Paystack before retrying.");
      return NextResponse.json({ success: true, accepted: false, reconciliationRequired: true, message: "Paystack's response could not be confirmed. The refund is safely reserved and must be reconciled before another attempt." }, { status: 202, headers: noStore });
    }
  } catch (error) {
    console.error("ADMIN_ORDER_REFUND_POST_ERROR:", error);
    return errorResponse("Unable to initiate the refund.", 500);
  }
}
