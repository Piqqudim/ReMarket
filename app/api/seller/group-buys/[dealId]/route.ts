import { authFailure, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH { isActive } — stop or restart a group deal. Teams already complete keep their codes. */
export async function PATCH(request: Request, context: { params: Promise<{ dealId: string }> }) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const dealId = validId((await context.params).dealId);
  const body = await readJsonBody(request);
  if (!dealId || typeof body?.isActive !== "boolean") return jsonError("Invalid request.", 400);
  const updated = await prisma.groupBuyDeal.updateMany({ where: { id: dealId, businessId: access.business.id }, data: { isActive: body.isActive } });
  if (updated.count !== 1) return jsonError("Deal not found.", 404);
  return json({ ok: true });
}
