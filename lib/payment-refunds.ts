import {
  NotificationPriority,
  NotificationType,
  PaymentRefundStatus,
  PaymentStatus,
  Prisma,
} from "@prisma/client";

import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export type PaystackRefundState =
  | "PENDING"
  | "PROCESSING"
  | "NEEDS_ATTENTION"
  | "FAILED"
  | "PROCESSED";

const stateByEvent: Record<string, PaystackRefundState> = {
  "refund.pending": "PENDING",
  "refund.processing": "PROCESSING",
  "refund.needs-attention": "NEEDS_ATTENTION",
  "refund.failed": "FAILED",
  "refund.processed": "PROCESSED",
};

export function getPaystackRefundState(event: string): PaystackRefundState | null {
  return stateByEvent[event] ?? null;
}

function canAdvanceRefundState(
  current: PaymentRefundStatus,
  next: PaystackRefundState,
): boolean {
  if (current === PaymentRefundStatus.PROCESSED || current === PaymentRefundStatus.FAILED) {
    return false;
  }
  if (next === "PENDING" && current !== PaymentRefundStatus.PENDING) return false;
  if (current === PaymentRefundStatus.NEEDS_ATTENTION && next === "PENDING") return false;
  return true;
}

/**
 * Applies a provider-confirmed refund state. A payment is changed to
 * PARTIALLY_REFUNDED/REFUNDED only after the provider reports PROCESSED.
 */
export async function applyPaystackRefundState(input: {
  refundId: string;
  state: PaystackRefundState;
  providerStatus?: string | null;
  providerRefundId?: string | null;
  failureReason?: string | null;
}) {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.paymentRefund.findUnique({
      where: { id: input.refundId },
      select: {
        id: true,
        amount: true,
        status: true,
        orderId: true,
        paymentId: true,
        providerRefundId: true,
        order: { select: { id: true, orderCode: true, buyerId: true } },
        sellerOrder: { select: { id: true, sellerId: true, sellerOrderCode: true } },
      },
    });
    if (!existing) return { found: false as const };

    const nextStatus = input.state as PaymentRefundStatus;
    const canAdvance = canAdvanceRefundState(existing.status, input.state);
    if (canAdvance) {
      await tx.paymentRefund.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          providerStatus: input.providerStatus ?? input.state.toLowerCase().replaceAll("_", "-"),
          ...(input.providerRefundId ? { providerRefundId: input.providerRefundId } : {}),
          ...(input.failureReason !== undefined ? { failureReason: input.failureReason?.slice(0, 500) ?? null } : {}),
          ...(input.state === "PROCESSED" ? { processedAt: new Date(), failureReason: null } : {}),
          ...(input.state === "FAILED" ? { failedAt: new Date() } : {}),
        },
      });
    } else if (input.providerRefundId && !existing.providerRefundId) {
      await tx.paymentRefund.update({
        where: { id: existing.id },
        data: { providerRefundId: input.providerRefundId },
      });
    }

    const payment = await tx.payment.findUnique({
      where: { id: existing.paymentId },
      select: { id: true, amount: true, status: true },
    });
    if (!payment) return {
      found: true as const,
      changed: false,
      buyerId: existing.order.buyerId,
      sellerId: existing.sellerOrder?.sellerId ?? null,
      sellerOrderId: existing.sellerOrder?.id ?? null,
      sellerOrderCode: existing.sellerOrder?.sellerOrderCode ?? null,
      orderId: existing.orderId,
      orderCode: existing.order.orderCode,
      refundId: existing.id,
      status: existing.status,
    };

    const processed = await tx.paymentRefund.aggregate({
      where: { paymentId: existing.paymentId, status: PaymentRefundStatus.PROCESSED },
      _sum: { amount: true },
    });
    const processedAmount = processed._sum.amount ?? 0;
    if (processedAmount > payment.amount) {
      throw new Error("Processed refund total exceeds the original payment amount.");
    }
    if (processedAmount > 0 && (payment.status === PaymentStatus.SUCCESS || payment.status === PaymentStatus.PARTIALLY_REFUNDED || payment.status === PaymentStatus.REFUNDED)) {
      const paymentStatus = processedAmount >= payment.amount
        ? PaymentStatus.REFUNDED
        : PaymentStatus.PARTIALLY_REFUNDED;
      if (payment.status !== paymentStatus) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: paymentStatus },
        });
      }
    }

    const currentRefund = await tx.paymentRefund.findUnique({
      where: { id: existing.id },
      select: { status: true },
    });

    return {
      found: true as const,
      changed: canAdvance,
      buyerId: existing.order.buyerId,
      sellerId: existing.sellerOrder?.sellerId ?? null,
      sellerOrderId: existing.sellerOrder?.id ?? null,
      sellerOrderCode: existing.sellerOrder?.sellerOrderCode ?? null,
      orderId: existing.orderId,
      orderCode: existing.order.orderCode,
      refundId: existing.id,
      status: currentRefund?.status ?? existing.status,
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  if (!result.found) return result;
  if (result.changed) {
    const statusLabel = result.status.toLowerCase().replaceAll("_", " ");
    const title = result.status === PaymentRefundStatus.PROCESSED
      ? "Refund processed"
      : result.status === PaymentRefundStatus.NEEDS_ATTENTION
        ? "Refund needs attention"
        : result.status === PaymentRefundStatus.FAILED
          ? "Refund could not be processed"
          : "Refund update";
    const message = result.status === PaymentRefundStatus.PROCESSED
      ? `Your refund for order ${result.orderCode} has been processed by the payment provider. Your bank may take additional time to display the funds.`
      : result.status === PaymentRefundStatus.NEEDS_ATTENTION
        ? `Your refund for order ${result.orderCode} needs additional processing by the payment provider. ReMarket is monitoring the status.`
        : result.status === PaymentRefundStatus.FAILED
          ? `The payment provider could not process the refund for order ${result.orderCode}. ReMarket will review the payment record.`
          : `The refund for order ${result.orderCode} is ${statusLabel}.`;

    const priority = result.status === PaymentRefundStatus.PROCESSED || result.status === PaymentRefundStatus.FAILED
      ? NotificationPriority.HIGH
      : NotificationPriority.NORMAL;
    const notificationData: Prisma.InputJsonObject = {
      orderId: result.orderId,
      orderCode: result.orderCode,
      sellerOrderId: result.sellerOrderId,
      sellerOrderCode: result.sellerOrderCode,
      refundId: result.refundId,
      refundStatus: result.status,
    };
    const jobs: Array<Promise<unknown>> = [
      createNotification({
        userId: result.buyerId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title,
        message,
        priority,
        dedupeKey: `payment-refund:${result.refundId}:${result.status}:buyer`,
        data: { ...notificationData, href: `/orders/${encodeURIComponent(result.orderId)}` },
      }),
    ];

    if (result.sellerId && result.sellerOrderId) {
      const sellerTitle = result.status === PaymentRefundStatus.PROCESSED
        ? "Refund completed for your order"
        : result.status === PaymentRefundStatus.NEEDS_ATTENTION
          ? "Refund needs Admin review"
          : result.status === PaymentRefundStatus.FAILED
            ? "Refund could not be completed"
            : "Refund update for your order";
      const sellerMessage = result.status === PaymentRefundStatus.PROCESSED
        ? `A refund allocated to order ${result.sellerOrderCode} has been processed. ReMarket's settlement records will reflect the adjustment.`
        : result.status === PaymentRefundStatus.NEEDS_ATTENTION
          ? `A refund allocated to order ${result.sellerOrderCode} needs additional payment-provider processing. ReMarket is reviewing it.`
          : result.status === PaymentRefundStatus.FAILED
            ? `A refund allocated to order ${result.sellerOrderCode} could not be processed. ReMarket will review the payment record.`
            : `A refund update for order ${result.sellerOrderCode} is ${statusLabel}.`;
      jobs.push(createNotification({
        userId: result.sellerId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: sellerTitle,
        message: sellerMessage,
        priority,
        dedupeKey: `payment-refund:${result.refundId}:${result.status}:seller`,
        data: { ...notificationData, href: "/seller/orders" },
      }));
    }

    if (result.status === PaymentRefundStatus.NEEDS_ATTENTION || result.status === PaymentRefundStatus.FAILED) {
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN", accountStatus: "ACTIVE" },
        select: { id: true },
        take: 50,
      });
      jobs.push(...admins.map((admin) => createNotification({
        userId: admin.id,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: result.status === PaymentRefundStatus.NEEDS_ATTENTION ? "Refund needs attention" : "Refund failed",
        message: `Refund ${result.refundId} for order ${result.orderCode} is ${statusLabel}. Review the refund record and payment reconciliation.`,
        priority: NotificationPriority.HIGH,
        dedupeKey: `payment-refund:${result.refundId}:${result.status}:admin`,
        data: { orderId: result.orderId, refundId: result.refundId, refundStatus: result.status, href: "/admin/finance/reconciliation" } as Prisma.InputJsonValue,
      })));
    }

    const notificationResults = await Promise.allSettled(jobs);
    for (const notificationResult of notificationResults) {
      if (notificationResult.status === "rejected") {
        console.error("PAYSTACK_REFUND_NOTIFICATION_ERROR:", notificationResult.reason);
      }
    }
  }

  return result;
}

/**
 * Correlates signed Paystack refund webhooks with the local refund ledger.
 * Older/refund-pending webhook payloads may omit refund_reference, so a
 * transaction-reference + exact-amount match is allowed only when unique.
 */
export async function handlePaystackRefundWebhook(input: {
  event: string;
  data: Record<string, unknown>;
}) {
  const state = getPaystackRefundState(input.event);
  if (!state) return { handled: false as const, reason: "UNSUPPORTED_EVENT" };

  const refundReference = typeof input.data.refund_reference === "string"
    ? input.data.refund_reference.trim()
    : typeof input.data.reference === "string"
      ? input.data.reference.trim()
      : "";
  const transactionReference = typeof input.data.transaction_reference === "string"
    ? input.data.transaction_reference.trim()
    : "";
  const amountRaw = input.data.amount;
  const amountKobo = typeof amountRaw === "number"
    ? amountRaw
    : typeof amountRaw === "string" && /^\d+$/.test(amountRaw)
      ? Number(amountRaw)
      : null;
  const currency = typeof input.data.currency === "string" ? input.data.currency.toUpperCase() : "";

  if (!transactionReference || !Number.isSafeInteger(amountKobo) || amountKobo === null || amountKobo <= 0 || currency !== "NGN" || amountKobo % 100 !== 0) {
    return { handled: false as const, reason: "INVALID_EVENT_DATA" };
  }

  let refund = refundReference
    ? await prisma.paymentRefund.findUnique({
        where: { providerRefundReference: refundReference },
        select: { id: true, amount: true, providerTransactionReference: true },
      })
    : null;

  if (!refund) {
    const candidates = await prisma.paymentRefund.findMany({
      where: {
        providerTransactionReference: transactionReference,
        amount: amountKobo / 100,
        status: { in: [PaymentRefundStatus.PENDING, PaymentRefundStatus.PROCESSING, PaymentRefundStatus.NEEDS_ATTENTION] },
      },
      select: { id: true, amount: true, providerTransactionReference: true },
      take: 2,
    });
    if (candidates.length === 1) refund = candidates[0];
  }

  if (!refund) return { handled: false as const, reason: "NO_UNAMBIGUOUS_LOCAL_REFUND" };
  if (refund.providerTransactionReference !== transactionReference || refund.amount * 100 !== amountKobo) {
    return { handled: false as const, reason: "PROVIDER_DATA_MISMATCH" };
  }

  const providerRefundId = typeof input.data.id === "number" || typeof input.data.id === "string"
    ? String(input.data.id)
    : null;
  const result = await applyPaystackRefundState({
    refundId: refund.id,
    state,
    providerStatus: typeof input.data.status === "string" ? input.data.status : state.toLowerCase().replaceAll("_", "-"),
    providerRefundId,
  });
  return { handled: true as const, result };
}
