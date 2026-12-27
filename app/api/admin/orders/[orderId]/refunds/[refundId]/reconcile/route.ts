import { NextResponse } from "next/server";
import { PaymentRefundStatus } from "@prisma/client";

import { requireAdmin } from "@/lib/admin-auth";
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

type RouteContext = { params: Promise<{ orderId: string; refundId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status, headers: noStore });
}

function isTerminal(status: PaymentRefundStatus) {
  return status === PaymentRefundStatus.PROCESSED || status === PaymentRefundStatus.FAILED;
}

function providerState(value: string | undefined): PaystackRefundState {
  const normalized = (value ?? "pending").toLowerCase().replaceAll("_", "-");
  if (normalized === "processing") return "PROCESSING";
  if (normalized === "needs-attention") return "NEEDS_ATTENTION";
  if (normalized === "failed") return "FAILED";
  if (normalized === "processed") return "PROCESSED";
  return "PENDING";
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const access = await requireAdmin();
    if (!access.authorized) return access.response;

    const { orderId, refundId } = await context.params;
    if (!orderId || orderId.length > 128 || !refundId || refundId.length > 128) {
      return errorResponse("Invalid order or refund reference.", 400);
    }

    const refund = await prisma.paymentRefund.findFirst({
      where: { id: refundId, orderId, provider: "PAYSTACK" },
      select: { id: true, amount: true, currency: true, status: true, reason: true, customerNote: true, merchantNote: true, providerRefundReference: true, providerTransactionReference: true, providerStatus: true, payment: { select: { providerTransactionId: true } } },
    });
    if (!refund) return errorResponse("Refund record not found for this order.", 404);
    if (isTerminal(refund.status)) {
      return NextResponse.json({ success: true, unchanged: true, status: refund.status, message: "This refund is already in a final provider state." }, { status: 200, headers: noStore });
    }

    let providerRefunds: PaystackRefund[];
    try {
      providerRefunds = await getPaystackRefundByReference(refund.providerRefundReference);
    } catch (error) {
      console.error("PAYSTACK_REFUND_RECONCILE_FETCH_ERROR:", error);
      return errorResponse("Unable to retrieve the refund from Paystack. The local record remains reserved; try reconciliation again.", 503);
    }

    let providerRefund = providerRefunds.find((item) => item.reference === refund.providerRefundReference);
    if (!providerRefund) {
      // Re-submit with the exact same provider reference. Paystack documents
      // that references are single-use and duplicate submissions return 409,
      // which prevents a second refund from being created after a timeout.
      try {
        providerRefund = await createPaystackRefund({
          transactionReference: refund.providerTransactionReference,
          amountKobo: refund.amount * 100,
          reference: refund.providerRefundReference,
          currency: refund.currency,
          customerNote: refund.customerNote ?? `Refund for ReMarket order ${orderId}`,
          merchantNote: refund.merchantNote ?? `ReMarket Admin refund: ${refund.reason}`,
        });
      } catch (retryError) {
        if (retryError instanceof PaystackError && retryError.status === 409) {
          try {
            const refreshed = await getPaystackRefundByReference(refund.providerRefundReference);
            providerRefund = refreshed.find((item) => item.reference === refund.providerRefundReference);
          } catch (fetchError) {
            console.error("PAYSTACK_REFUND_RECONCILE_DUPLICATE_FETCH_ERROR:", fetchError);
          }
        } else {
          console.error("PAYSTACK_REFUND_RECONCILE_SAFE_RETRY_ERROR:", retryError);
        }
      }
    }
    if (!providerRefund) {
      return NextResponse.json({ success: true, reconciled: false, status: refund.status, message: "Paystack has not confirmed this refund reference yet. The same idempotent reference was checked; no new refund reference was generated." }, { status: 202, headers: noStore });
    }

    const providerTransaction = providerRefund.transaction;
    const returnedTransactionId = typeof providerTransaction === "number" || typeof providerTransaction === "string"
      ? String(providerTransaction)
      : providerTransaction && typeof providerTransaction === "object" && "id" in providerTransaction && providerTransaction.id !== undefined
        ? String(providerTransaction.id)
        : null;
    const expectedTransactionId = refund.payment.providerTransactionId?.trim() || null;
    const returnedTransactionReference = providerTransaction && typeof providerTransaction === "object" && "reference" in providerTransaction && typeof providerTransaction.reference === "string"
      ? providerTransaction.reference
      : null;

    if (
      providerRefund.amount !== refund.amount * 100 ||
      typeof providerRefund.currency !== "string" || providerRefund.currency.toUpperCase() !== refund.currency.toUpperCase() ||
      (returnedTransactionId !== null && expectedTransactionId !== null && returnedTransactionId !== expectedTransactionId) ||
      (returnedTransactionReference !== null && returnedTransactionReference !== refund.providerTransactionReference)
    ) {
      await applyPaystackRefundState({
        refundId: refund.id,
        state: "NEEDS_ATTENTION",
        providerStatus: typeof providerRefund.status === "string" ? providerRefund.status : "response-mismatch",
        providerRefundId: providerRefund.id === undefined || providerRefund.id === null ? null : String(providerRefund.id),
        failureReason: "The refund details retrieved from Paystack did not match the local amount or currency. Manual reconciliation is required.",
      });
      return NextResponse.json({ success: false, reconciled: false, error: "Provider refund details do not match the local ledger. Refund was flagged for manual review." }, { status: 409, headers: noStore });
    }

    const state = providerState(providerRefund.status);
    const result = await applyPaystackRefundState({
      refundId: refund.id,
      state,
      providerStatus: providerRefund.status ?? state.toLowerCase(),
      providerRefundId: providerRefund.id === undefined || providerRefund.id === null ? null : String(providerRefund.id),
    });

    return NextResponse.json({ success: true, reconciled: true, result }, { status: 200, headers: noStore });
  } catch (error) {
    console.error("ADMIN_PAYSTACK_REFUND_RECONCILE_ERROR:", error);
    return errorResponse("Unable to reconcile this refund.", 500);
  }
}
