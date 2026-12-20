import { CouponSource, CouponType, Prisma } from "@prisma/client";

import { authFailure, cleanText, json, jsonError, positiveInt, readJsonBody } from "@/lib/api-utils";
import { generateCouponCode, normalizeCouponCode } from "@/lib/coupons";
import { prisma } from "@/lib/prisma";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const couponSelect = {
  id: true,
  code: true,
  type: true,
  value: true,
  productId: true,
  minSubtotal: true,
  maxDiscount: true,
  startsAt: true,
  endsAt: true,
  usageLimit: true,
  perBuyerLimit: true,
  usedCount: true,
  isActive: true,
  description: true,
  createdAt: true,
} satisfies Prisma.CouponSelect;

/** GET: the seller's store coupons (not personal offer/group-buy codes). */
export async function GET() {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const coupons = await prisma.coupon.findMany({
    where: { businessId: access.business.id, source: CouponSource.SELLER },
    select: couponSelect,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return json({ coupons });
}

/**
 * POST { code?, type: "PERCENT"|"FIXED", value, minSubtotal?, maxDiscount?,
 *        endsAt?, usageLimit?, perBuyerLimit?, productId?, description? }
 * Seller-funded: the discount is deducted from this seller's payout.
 */
export async function POST(request: Request) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const body = await readJsonBody(request);
  if (!body) return jsonError("Invalid request.", 400);

  const type = body.type === "PERCENT" || body.type === "FIXED" ? (body.type as CouponType) : null;
  if (!type) return jsonError("Choose a percentage or a fixed naira discount.", 400);
  const value = positiveInt(body.value, { min: 1, max: type === "PERCENT" ? 90 : 10_000_000 });
  if (!value) return jsonError(type === "PERCENT" ? "Percentage must be between 1 and 90." : "Enter a naira amount.", 400);

  const code = body.code ? normalizeCouponCode(body.code) : generateCouponCode(access.business.name.replace(/[^A-Za-z]/g, "").slice(0, 6).toUpperCase() || "RM");
  if (!code) return jsonError("Codes use 3–32 letters, numbers or dashes.", 400);

  const endsAt = typeof body.endsAt === "string" && body.endsAt ? new Date(body.endsAt) : null;
  if (endsAt && (Number.isNaN(endsAt.getTime()) || endsAt <= new Date())) return jsonError("End date must be in the future.", 400);

  let productId: string | null = null;
  if (typeof body.productId === "string" && body.productId.trim()) {
    const product = await prisma.product.findFirst({ where: { id: body.productId.trim(), businessId: access.business.id, deletedAt: null }, select: { id: true } });
    if (!product) return jsonError("That product isn't in your store.", 400);
    productId = product.id;
  }

  try {
    const coupon = await prisma.coupon.create({
      data: {
        code,
        source: CouponSource.SELLER,
        type,
        value,
        businessId: access.business.id,
        productId,
        minSubtotal: positiveInt(body.minSubtotal, { min: 1 }) ?? null,
        maxDiscount: type === "PERCENT" ? positiveInt(body.maxDiscount, { min: 1 }) ?? null : null,
        endsAt,
        usageLimit: positiveInt(body.usageLimit, { min: 1, max: 1_000_000 }) ?? null,
        perBuyerLimit: positiveInt(body.perBuyerLimit, { min: 1, max: 100 }) ?? 1,
        description: cleanText(body.description, 200) || null,
      },
      select: couponSelect,
    });
    return json({ coupon }, 201);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return jsonError("That code is already taken. Try another.", 409);
    console.error("SELLER_COUPON_CREATE_ERROR:", error);
    return jsonError("Unable to create the coupon.", 500);
  }
}
