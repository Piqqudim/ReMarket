import { authFailure, json, jsonError, positiveInt, readJsonBody, validId } from "@/lib/api-utils";
import { prisma } from "@/lib/prisma";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const deals = await prisma.groupBuyDeal.findMany({
    where: { businessId: access.business.id },
    select: {
      id: true, groupPrice: true, minParticipants: true, windowHours: true, isActive: true, endsAt: true, createdAt: true,
      product: { select: { id: true, name: true, price: true } },
      _count: { select: { teams: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return json({ deals });
}

/** POST { productId, groupPrice, minParticipants?, windowHours?, endsAt? } */
export async function POST(request: Request) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const body = await readJsonBody(request);
  const productId = validId(body?.productId);
  const groupPrice = positiveInt(body?.groupPrice, { min: 1 });
  const minParticipants = positiveInt(body?.minParticipants ?? 2, { min: 2, max: 10 });
  const windowHours = positiveInt(body?.windowHours ?? 24, { min: 1, max: 168 });
  if (!productId || !groupPrice || !minParticipants || !windowHours) return jsonError("Choose a product, group price, team size (2–10) and window (1–168 hours).", 400);

  const product = await prisma.product.findFirst({ where: { id: productId, businessId: access.business.id, deletedAt: null, status: "ACTIVE" }, select: { id: true, price: true } });
  if (!product?.price) return jsonError("That product needs a fixed price first.", 400);
  if (groupPrice >= product.price) return jsonError("The group price must be lower than your normal price.", 400);
  const endsAt = typeof body?.endsAt === "string" && body.endsAt ? new Date(body.endsAt) : null;
  if (endsAt && (Number.isNaN(endsAt.getTime()) || endsAt <= new Date())) return jsonError("End date must be in the future.", 400);

  await prisma.groupBuyDeal.updateMany({ where: { productId: product.id, isActive: true }, data: { isActive: false } });
  const deal = await prisma.groupBuyDeal.create({
    data: { productId: product.id, businessId: access.business.id, groupPrice, minParticipants, windowHours, endsAt },
    select: { id: true },
  });
  return json({ deal }, 201);
}
