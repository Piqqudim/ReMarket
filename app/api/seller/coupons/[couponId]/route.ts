import { authFailure, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH { isActive } — pause or resume a store coupon. */
export async function PATCH(request: Request, context: { params: Promise<{ couponId: string }> }) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const couponId = validId((await context.params).couponId);
  if (!couponId) return jsonError("Invalid coupon.", 400);
  const body = await readJsonBody(request);
  if (typeof body?.isActive !== "boolean") return jsonError("isActive must be true or false.", 400);
  const updated = await prisma.coupon.updateMany({ where: { id: couponId, businessId: access.business.id, source: "SELLER" }, data: { isActive: body.isActive } });
  if (updated.count !== 1) return jsonError("Coupon not found.", 404);
  return json({ ok: true });
}
