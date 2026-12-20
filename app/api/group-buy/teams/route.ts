import type { NextRequest } from "next/server";
import { GroupBuyTeamStatus } from "@prisma/client";

import { authFailure, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { requireBuyer } from "@/lib/buyer-auth";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST { dealId } — start a new team (the buyer is its first member). */
export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "group-buy");
  if (!limit.allowed) return jsonError("Too many requests. Please wait a minute.", 429);
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const body = await readJsonBody(request);
  const dealId = validId(body?.dealId);
  if (!dealId) return jsonError("Invalid deal.", 400);

  const deal = await prisma.groupBuyDeal.findFirst({
    where: { id: dealId, isActive: true, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    select: { id: true, windowHours: true },
  });
  if (!deal) return jsonError("This group deal has ended.", 404);
  const existing = await prisma.groupBuyTeam.findFirst({
    where: { dealId: deal.id, status: GroupBuyTeamStatus.OPEN, members: { some: { userId: access.user.id } } },
    select: { id: true },
  });
  if (existing) return json({ teamId: existing.id });

  const team = await prisma.groupBuyTeam.create({
    data: {
      dealId: deal.id,
      leaderId: access.user.id,
      expiresAt: new Date(Date.now() + deal.windowHours * 3_600_000),
      members: { create: { userId: access.user.id } },
    },
    select: { id: true },
  });
  return json({ teamId: team.id }, 201);
}
