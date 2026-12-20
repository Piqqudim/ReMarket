import type { NextRequest } from "next/server";
import { getServerSession } from "next-auth";

import { authFailure, json, jsonError, validId } from "@/lib/api-utils";
import { authOptions } from "@/lib/auth";
import { requireBuyer } from "@/lib/buyer-auth";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ businessId: string }> };

/** GET: follower count and whether the viewer follows this store. */
export async function GET(_request: Request, context: Context) {
  const businessId = validId((await context.params).businessId);
  if (!businessId) return jsonError("Invalid store.", 400);
  const session = await getServerSession(authOptions);
  const userId = typeof session?.user?.id === "string" ? session.user.id : null;
  const [followers, mine] = await Promise.all([
    prisma.storeFollow.count({ where: { businessId } }),
    userId ? prisma.storeFollow.findUnique({ where: { userId_businessId: { userId, businessId } }, select: { userId: true } }) : null,
  ]);
  return json({ followers, following: Boolean(mine) });
}

/** POST: follow — you'll be notified when this store lists something new. */
export async function POST(request: NextRequest, context: Context) {
  const limit = checkPublicRateLimit(request, "store-follow");
  if (!limit.allowed) return jsonError("Too many requests.", 429);
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const businessId = validId((await context.params).businessId);
  if (!businessId) return jsonError("Invalid store.", 400);
  const business = await prisma.business.findFirst({ where: { id: businessId, status: "ACTIVE", deletedAt: null }, select: { id: true } });
  if (!business) return jsonError("Store not found.", 404);
  await prisma.storeFollow.upsert({
    where: { userId_businessId: { userId: access.user.id, businessId } },
    create: { userId: access.user.id, businessId },
    update: {},
  });
  const followers = await prisma.storeFollow.count({ where: { businessId } });
  return json({ following: true, followers });
}

export async function DELETE(request: NextRequest, context: Context) {
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const businessId = validId((await context.params).businessId);
  if (!businessId) return jsonError("Invalid store.", 400);
  await prisma.storeFollow.deleteMany({ where: { userId: access.user.id, businessId } });
  const followers = await prisma.storeFollow.count({ where: { businessId } });
  return json({ following: false, followers });
}
