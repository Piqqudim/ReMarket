import { randomBytes } from "node:crypto";
import { CouponSource, CouponType, Prisma, type Coupon } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * Coupons, offers, group-buy prices and late-delivery credit all become a
 * Coupon applied at checkout. Who pays is explicit:
 *   - coupon.businessId set  -> seller-funded, only that seller's items,
 *     deducted from that seller's payout (see lib/seller-settlement.ts)
 *   - coupon.businessId null -> platform-funded, ReMarket absorbs it.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type CheckoutLine = {
  productId: string;
  businessId: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
};

export type CouponEvaluation =
  | {
      ok: true;
      coupon: Pick<Coupon, "id" | "code" | "source" | "type" | "value" | "businessId" | "productId">;
      discount: number;
      fundedBy: "SELLER" | "PLATFORM";
      /** Discount per businessId, split into seller- and platform-funded parts. */
      perBusiness: Map<string, { seller: number; platform: number }>;
      description: string;
    }
  | { ok: false; message: string };

/** Paystack needs a real charge; never discount an order below this. */
export const MIN_ORDER_TOTAL_AFTER_DISCOUNT = 100;

export function normalizeCouponCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9-]{3,32}$/.test(code) ? code : null;
}

export function generateCouponCode(prefix = "RM"): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  let body = "";
  for (const byte of bytes) body += alphabet[byte % alphabet.length];
  return `${prefix}-${body}`.slice(0, 32);
}

export function describeCoupon(coupon: Pick<Coupon, "type" | "value" | "source">): string {
  if (coupon.source === CouponSource.OFFER) return "Your accepted offer price";
  if (coupon.source === CouponSource.GROUP_BUY) return "Group-buy price";
  if (coupon.source === CouponSource.LATE_DELIVERY) return "Late-delivery credit";
  return coupon.type === CouponType.PERCENT ? `${coupon.value}% off` : `₦${coupon.value.toLocaleString("en-NG")} off`;
}

export async function evaluateCoupon(
  db: Db,
  input: { code: string; buyerId: string; lines: CheckoutLine[]; deliveryFee?: number; now?: Date },
): Promise<CouponEvaluation> {
  const now = input.now ?? new Date();
  const coupon = await db.coupon.findUnique({ where: { code: input.code } });
  if (!coupon || !coupon.isActive) return { ok: false, message: "This code isn't valid." };
  if (coupon.startsAt > now) return { ok: false, message: "This code isn't active yet." };
  if (coupon.endsAt && coupon.endsAt <= now) return { ok: false, message: "This code has expired." };
  if (coupon.buyerId && coupon.buyerId !== input.buyerId) return { ok: false, message: "This code belongs to another account." };
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) return { ok: false, message: "This code has been fully used." };

  const used = await db.couponRedemption.count({ where: { couponId: coupon.id, buyerId: input.buyerId, status: { not: "RELEASED" } } });
  if (used >= coupon.perBuyerLimit) return { ok: false, message: "You've already used this code." };

  // Eligible units: optionally limited to one seller and/or one product.
  let remainingUnits = coupon.maxQuantity ?? Number.MAX_SAFE_INTEGER;
  const eligible: CheckoutLine[] = [];
  for (const line of input.lines) {
    if (coupon.businessId && line.businessId !== coupon.businessId) continue;
    if (coupon.productId && line.productId !== coupon.productId) continue;
    if (remainingUnits <= 0) break;
    const units = Math.min(line.quantity, remainingUnits);
    remainingUnits -= units;
    eligible.push({ ...line, quantity: units, lineTotal: line.unitPrice * units });
  }
  const eligibleSubtotal = eligible.reduce((sum, line) => sum + line.lineTotal, 0);
  if (eligibleSubtotal <= 0) {
    return { ok: false, message: coupon.productId ? "Add the product this code is for to your cart." : "No items in your cart qualify for this code." };
  }
  if (coupon.minSubtotal !== null && eligibleSubtotal < coupon.minSubtotal) {
    return { ok: false, message: `Spend at least ₦${coupon.minSubtotal.toLocaleString("en-NG")} on qualifying items to use this code.` };
  }

  let discount = coupon.type === CouponType.PERCENT ? Math.floor((eligibleSubtotal * Math.min(90, Math.max(1, coupon.value))) / 100) : coupon.value;
  // Per-unit deals (accepted offers, group buys): a fixed discount agreed for
  // N units only applies in full when N units are bought.
  if (coupon.type === CouponType.FIXED && coupon.productId && coupon.maxQuantity) {
    const eligibleUnits = eligible.reduce((sum, line) => sum + line.quantity, 0);
    discount = Math.floor((coupon.value * Math.min(eligibleUnits, coupon.maxQuantity)) / coupon.maxQuantity);
  }
  if (coupon.maxDiscount !== null) discount = Math.min(discount, coupon.maxDiscount);
  // Never make qualifying items free, and keep a payable order total.
  discount = Math.min(discount, eligibleSubtotal - eligible.length);
  const fullTotal = input.lines.reduce((sum, line) => sum + line.lineTotal, 0) + (input.deliveryFee ?? 0);
  discount = Math.min(discount, fullTotal - MIN_ORDER_TOTAL_AFTER_DISCOUNT);
  if (!Number.isSafeInteger(discount) || discount <= 0) return { ok: false, message: "This code can't be applied to this order." };

  const fundedBy = coupon.businessId ? "SELLER" : "PLATFORM";
  const perBusiness = new Map<string, { seller: number; platform: number }>();
  const byBusiness = new Map<string, number>();
  for (const line of eligible) byBusiness.set(line.businessId, (byBusiness.get(line.businessId) ?? 0) + line.lineTotal);
  // Proportional split with the remainder on the largest share, so parts add up exactly.
  const entries = Array.from(byBusiness.entries()).sort((a, b) => b[1] - a[1]);
  let allocated = 0;
  entries.forEach(([businessId, subtotal], index) => {
    const share = index === entries.length - 1 ? discount - allocated : Math.floor((discount * subtotal) / eligibleSubtotal);
    allocated += share;
    perBusiness.set(businessId, fundedBy === "SELLER" ? { seller: share, platform: 0 } : { seller: 0, platform: share });
  });

  return {
    ok: true,
    coupon: { id: coupon.id, code: coupon.code, source: coupon.source, type: coupon.type, value: coupon.value, businessId: coupon.businessId, productId: coupon.productId },
    discount,
    fundedBy,
    perBusiness,
    description: describeCoupon(coupon),
  };
}

export class CouponReservationError extends Error {}

/** Inside the checkout transaction: count the use and link it to the order. */
export async function reserveCoupon(tx: Prisma.TransactionClient, input: { couponId: string; buyerId: string; orderId: string; discount: number }) {
  const bumped = await tx.$executeRaw`
    UPDATE "Coupon" SET "usedCount" = "usedCount" + 1, "updatedAt" = NOW()
    WHERE "id" = ${input.couponId} AND "isActive" = true AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
  if (bumped !== 1) throw new CouponReservationError("This code was just used up. Remove it and try again.");
  await tx.couponRedemption.create({
    data: { couponId: input.couponId, buyerId: input.buyerId, orderId: input.orderId, discount: input.discount, status: "RESERVED" },
  });
}

/** Unpaid / expired order: give the coupon use back. */
export async function releaseCouponRedemptions(db: Db, orderId: string) {
  const reserved = await db.couponRedemption.findMany({ where: { orderId, status: "RESERVED" }, select: { id: true, couponId: true } });
  for (const redemption of reserved) {
    const released = await db.couponRedemption.updateMany({ where: { id: redemption.id, status: "RESERVED" }, data: { status: "RELEASED" } });
    if (released.count === 1) {
      await db.$executeRaw`UPDATE "Coupon" SET "usedCount" = GREATEST(0, "usedCount" - 1), "updatedAt" = NOW() WHERE "id" = ${redemption.couponId}`;
    }
  }
}

/** Paid order: the coupon use is final. */
export async function confirmCouponRedemptions(orderId: string) {
  await prisma.couponRedemption.updateMany({ where: { orderId, status: "RESERVED" }, data: { status: "CONFIRMED" } });
}

/** Current cart as checkout lines (for previewing a code before paying). */
export async function cartLinesForBuyer(buyerId: string): Promise<CheckoutLine[]> {
  const cart = await prisma.cart.findUnique({
    where: { buyerId },
    select: { items: { select: { quantity: true, product: { select: { id: true, price: true, businessId: true } } } } },
  });
  return (cart?.items ?? [])
    .filter((item) => typeof item.product.price === "number" && item.product.price > 0)
    .map((item) => ({
      productId: item.product.id,
      businessId: item.product.businessId,
      unitPrice: item.product.price as number,
      quantity: item.quantity,
      lineTotal: (item.product.price as number) * item.quantity,
    }));
}
