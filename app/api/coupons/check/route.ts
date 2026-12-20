import type { NextRequest } from "next/server";

import { authFailure, json, jsonError, readJsonBody } from "@/lib/api-utils";
import { requireBuyer } from "@/lib/buyer-auth";
import { cartLinesForBuyer, evaluateCoupon, normalizeCouponCode } from "@/lib/coupons";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST { code, deliveryFee? } — preview a discount against the buyer's cart. */
export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "coupon-check");
  if (!limit.allowed) return jsonError("Too many attempts. Please wait a minute.", 429);
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const body = await readJsonBody(request);
  const code = normalizeCouponCode(body?.code);
  if (!code) return jsonError("Enter a valid code.", 400);
  const deliveryFee = typeof body?.deliveryFee === "number" && Number.isSafeInteger(body.deliveryFee) && body.deliveryFee >= 0 ? body.deliveryFee : 0;

  const lines = await cartLinesForBuyer(access.user.id);
  if (!lines.length) return jsonError("Your cart is empty.", 400);
  const result = await evaluateCoupon(prisma, { code, buyerId: access.user.id, lines, deliveryFee });
  if (!result.ok) return jsonError(result.message, 409);
  return json({ code, discount: result.discount, description: result.description, fundedBy: result.fundedBy });
}
