import { NotificationPriority, NotificationType, Prisma, SellerOrderStatus } from "@prisma/client";

import { afterDeliveryConfirmed, confirmSellerOrderDelivery, OPEN_DISPUTE_STATUSES } from "@/lib/delivery-confirmation";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

/**
 * Buyers have this many days after Shipbubble marks an order delivered to
 * confirm it or report a problem. After that the order completes on its own,
 * so sellers are never stuck waiting for a buyer who forgot to tap confirm.
 */
export function autoConfirmDays(): number {
  const raw = Number(process.env.AUTO_CONFIRM_DELIVERY_DAYS);
  return Number.isFinite(raw) && raw >= 1 && raw <= 30 ? Math.floor(raw) : 3;
}

export async function autoConfirmDeliveredOrders(limit = 25) {
  const cutoff = new Date(Date.now() - autoConfirmDays() * 86_400_000);
  const candidates = await prisma.sellerOrder.findMany({
    where: {
      status: SellerOrderStatus.DELIVERED,
      deliveredAt: { lte: cutoff },
      OR: [{ dispute: { is: null } }, { dispute: { is: { status: { notIn: Array.from(OPEN_DISPUTE_STATUSES) } } } }],
    },
    select: { id: true, orderId: true, sellerOrderCode: true, order: { select: { buyerId: true, orderCode: true } } },
    orderBy: { deliveredAt: "asc" },
    take: limit,
  });

  const outcome = { checked: candidates.length, confirmed: 0, skipped: 0, failed: 0 };
  for (const candidate of candidates) {
    try {
      const result = await confirmSellerOrderDelivery({ orderId: candidate.orderId, sellerOrderId: candidate.id, automatic: true });
      if (result.kind !== "SUCCESS") {
        outcome.skipped += 1;
        continue;
      }
      outcome.confirmed += 1;
      await afterDeliveryConfirmed(result, { automatic: true });
      await createNotification({
        userId: candidate.order.buyerId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: "Order completed",
        message: `Order ${candidate.sellerOrderCode} was marked complete ${autoConfirmDays()} days after delivery. Something wrong? Contact support.`,
        priority: NotificationPriority.NORMAL,
        dedupeKey: `seller-order:${candidate.id}:auto-confirmed`,
        data: { orderId: candidate.orderId, orderCode: candidate.order.orderCode, sellerOrderId: candidate.id, href: `/orders/${candidate.orderId}` } as Prisma.InputJsonValue,
      }).catch((error) => console.error("AUTO_CONFIRM_BUYER_NOTIFY_ERROR:", error));
    } catch (error) {
      outcome.failed += 1;
      console.error("AUTO_CONFIRM_DELIVERY_ERROR:", candidate.id, error);
    }
  }
  return outcome;
}
