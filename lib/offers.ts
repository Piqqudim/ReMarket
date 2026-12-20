import { CouponSource, CouponType, NotificationPriority, NotificationType, OfferStatus, Prisma } from "@prisma/client";

import { generateCouponCode } from "@/lib/coupons";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

/**
 * Make-an-offer (eBay "Best Offer", Nigerian haggling). An accepted offer
 * becomes a personal, single-use, seller-funded coupon for that product, so
 * checkout, stock and payouts keep working exactly as before.
 */

export const OFFER_TTL_HOURS = 48;
export const OFFER_COUPON_TTL_HOURS = 72;
/** Offers below this share of the listed price are rejected as lowballs. */
export const MIN_OFFER_RATIO = 0.5;

export const offerSelect = {
  id: true,
  productId: true,
  amount: true,
  quantity: true,
  message: true,
  status: true,
  counterAmount: true,
  sellerNote: true,
  expiresAt: true,
  respondedAt: true,
  createdAt: true,
  coupon: { select: { code: true, endsAt: true, usedCount: true } },
  product: { select: { id: true, name: true, price: true, imageUrl: true } },
} satisfies Prisma.ProductOfferSelect;

/** Issues the checkout code for an accepted price. Runs inside a transaction. */
export async function issueOfferCoupon(
  tx: Prisma.TransactionClient,
  offer: { id: string; productId: string; businessId: string; buyerId: string; quantity: number },
  agreedUnitPrice: number,
  listPrice: number,
) {
  const perUnitDiscount = listPrice - agreedUnitPrice;
  if (perUnitDiscount <= 0) return null;
  const coupon = await tx.coupon.create({
    data: {
      code: generateCouponCode("OFFER"),
      source: CouponSource.OFFER,
      type: CouponType.FIXED,
      value: perUnitDiscount * offer.quantity,
      businessId: offer.businessId,
      productId: offer.productId,
      buyerId: offer.buyerId,
      maxQuantity: offer.quantity,
      usageLimit: 1,
      perBuyerLimit: 1,
      endsAt: new Date(Date.now() + OFFER_COUPON_TTL_HOURS * 3_600_000),
      description: `Accepted offer: ₦${agreedUnitPrice.toLocaleString("en-NG")} each`,
    },
    select: { id: true, code: true },
  });
  await tx.productOffer.update({ where: { id: offer.id }, data: { couponId: coupon.id } });
  return coupon;
}

export async function notifyOffer(userId: string, title: string, message: string, dedupeKey: string, href: string) {
  await createNotification({
    userId,
    type: NotificationType.ORDER_STATUS_UPDATED,
    title,
    message,
    priority: NotificationPriority.NORMAL,
    dedupeKey,
    data: { href } as Prisma.InputJsonValue,
  }).catch((error) => console.error("OFFER_NOTIFY_ERROR:", error));
}

/** Marks pending/countered offers past their expiry as EXPIRED. */
export async function expireStaleOffers() {
  const result = await prisma.productOffer.updateMany({
    where: { status: { in: [OfferStatus.PENDING, OfferStatus.COUNTERED] }, expiresAt: { lte: new Date() } },
    data: { status: OfferStatus.EXPIRED },
  });
  return result.count;
}
