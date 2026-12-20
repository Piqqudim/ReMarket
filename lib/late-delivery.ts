import { CouponSource, CouponType, NotificationPriority, NotificationType, Prisma } from "@prisma/client";

import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

/**
 * Temu-style late-delivery credit. When a parcel arrives (or still hasn't
 * arrived) after the courier's own estimate plus a day of grace, the buyer
 * automatically gets a ReMarket-funded discount code. Off by default because
 * ReMarket pays for it: set LATE_DELIVERY_CREDIT_ENABLED=true to switch on.
 */

export function lateCreditConfig() {
  const amount = Number(process.env.LATE_DELIVERY_CREDIT_NAIRA);
  return {
    enabled: process.env.LATE_DELIVERY_CREDIT_ENABLED === "true",
    amount: Number.isSafeInteger(amount) && amount > 0 && amount <= 20_000 ? amount : 500,
    fallbackDays: 5,
  };
}

/**
 * Parses courier estimates such as "2-3 days", "Within 48 hours",
 * "3 working days" or "Same day" into a maximum number of days.
 */
export function estimateMaxDays(estimate: string | null | undefined, fallbackDays: number): number {
  const text = (estimate ?? "").toLowerCase();
  if (!text.trim()) return fallbackDays;
  if (/same[- ]?day|today/.test(text)) return 1;
  if (/next[- ]?day|tomorrow/.test(text)) return 2;
  const numbers = Array.from(text.matchAll(/(\d+(?:\.\d+)?)/g)).map((match) => Number(match[1])).filter(Number.isFinite);
  if (!numbers.length) return fallbackDays;
  const max = Math.max(...numbers);
  if (/hour|hr/.test(text)) return Math.max(1, Math.ceil(max / 24));
  if (/week/.test(text)) return Math.ceil(max * 7);
  const days = /working|business/.test(text) ? Math.ceil(max * 1.4) : Math.ceil(max);
  return Math.min(30, Math.max(1, days));
}

export async function issueLateDeliveryCredits(limit = 100) {
  const config = lateCreditConfig();
  if (!config.enabled) return { enabled: false, issued: 0 };
  const now = Date.now();
  const lookback = new Date(now - 21 * 86_400_000);

  const shipments = await prisma.shipment.findMany({
    where: { bookedAt: { gte: lookback }, cancelledAt: null, sellerOrder: { status: { notIn: ["CANCELLED", "REJECTED"] } } },
    select: {
      bookedAt: true,
      deliveredAt: true,
      estimatedDelivery: true,
      sellerOrder: { select: { id: true, sellerOrderCode: true, orderId: true, order: { select: { buyerId: true } } } },
    },
    take: 2000,
  });

  let issued = 0;
  for (const shipment of shipments) {
    if (issued >= limit || !shipment.bookedAt) continue;
    const dueBy = shipment.bookedAt.getTime() + (estimateMaxDays(shipment.estimatedDelivery, config.fallbackDays) + 1) * 86_400_000;
    const arrivedAt = shipment.deliveredAt?.getTime() ?? now;
    if (arrivedAt <= dueBy) continue;

    const code = `LATE-${shipment.sellerOrder.sellerOrderCode}`.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 32);
    try {
      await prisma.coupon.create({
        data: {
          code,
          source: CouponSource.LATE_DELIVERY,
          type: CouponType.FIXED,
          value: config.amount,
          buyerId: shipment.sellerOrder.order.buyerId,
          minSubtotal: config.amount * 4,
          usageLimit: 1,
          perBuyerLimit: 1,
          endsAt: new Date(now + 30 * 86_400_000),
          description: `Sorry your order ${shipment.sellerOrder.sellerOrderCode} was late`,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue; // already credited
      throw error;
    }
    issued += 1;
    await createNotification({
      userId: shipment.sellerOrder.order.buyerId,
      type: NotificationType.ORDER_STATUS_UPDATED,
      title: "Sorry it's late — here's ₦" + config.amount.toLocaleString("en-NG"),
      message: `Your order ${shipment.sellerOrder.sellerOrderCode} missed its delivery estimate. Use code ${code} on your next order within 30 days.`,
      priority: NotificationPriority.NORMAL,
      dedupeKey: `late-credit:${shipment.sellerOrder.id}`,
      data: { href: `/orders/${shipment.sellerOrder.orderId}`, code } as Prisma.InputJsonValue,
    }).catch((error) => console.error("LATE_CREDIT_NOTIFY_ERROR:", error));
  }
  return { enabled: true, issued };
}
