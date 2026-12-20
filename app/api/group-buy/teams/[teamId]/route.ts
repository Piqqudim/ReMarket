import type { NextRequest } from "next/server";
import { GroupBuyTeamStatus, Prisma } from "@prisma/client";

import { authFailure, json, jsonError, validId } from "@/lib/api-utils";
import { requireBuyer } from "@/lib/buyer-auth";
import { completeTeamIfFull, notifyTeamComplete } from "@/lib/group-buy";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ teamId: string }> };

/** GET: public team summary for a shared link. */
export async function GET(_request: Request, context: Context) {
  const teamId = validId((await context.params).teamId);
  if (!teamId) return jsonError("Invalid team.", 400);
  const team = await prisma.groupBuyTeam.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      leader: { select: { name: true } },
      _count: { select: { members: true } },
      deal: { select: { groupPrice: true, minParticipants: true, product: { select: { id: true, name: true, price: true, imageUrl: true } } } },
    },
  });
  if (!team) return jsonError("Team not found.", 404);
  return json({
    team: {
      id: team.id,
      status: team.status,
      expiresAt: team.expiresAt,
      leaderFirstName: (team.leader.name ?? "A buyer").split(" ")[0],
      members: team._count.members,
      groupPrice: team.deal.groupPrice,
      minParticipants: team.deal.minParticipants,
      product: team.deal.product,
    },
  });
}

/** POST: join this team. Completing it issues everyone's group-price code. */
export async function POST(request: NextRequest, context: Context) {
  const limit = checkPublicRateLimit(request, "group-buy");
  if (!limit.allowed) return jsonError("Too many requests. Please wait a minute.", 429);
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const teamId = validId((await context.params).teamId);
  if (!teamId) return jsonError("Invalid team.", 400);

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const team = await tx.groupBuyTeam.findUnique({
          where: { id: teamId },
          select: { id: true, status: true, expiresAt: true, dealId: true, _count: { select: { members: true } }, deal: { select: { minParticipants: true } } },
        });
        if (!team) return { kind: "NOT_FOUND" as const };
        if (team.status !== GroupBuyTeamStatus.OPEN || team.expiresAt <= new Date()) return { kind: "CLOSED" as const };
        const otherTeam = await tx.groupBuyMember.findFirst({
          where: { userId: access.user.id, team: { dealId: team.dealId, status: GroupBuyTeamStatus.OPEN, id: { not: team.id } } },
          select: { teamId: true },
        });
        if (otherTeam) return { kind: "IN_OTHER_TEAM" as const };
        await tx.groupBuyMember.upsert({
          where: { teamId_userId: { teamId: team.id, userId: access.user.id } },
          create: { teamId: team.id, userId: access.user.id },
          update: {},
        });
        const completed = await completeTeamIfFull(tx, team.id);
        return { kind: "JOINED" as const, completed };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (result.kind === "NOT_FOUND") return jsonError("Team not found.", 404);
    if (result.kind === "CLOSED") return jsonError("This team is closed. Start a new one.", 409);
    if (result.kind === "IN_OTHER_TEAM") return jsonError("You're already in another team for this deal.", 409);
    if (result.completed) await notifyTeamComplete(result.completed);
    return json({ joined: true, complete: Boolean(result.completed) });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return jsonError("Lots of people joining at once — try again.", 409);
    console.error("GROUP_BUY_JOIN_ERROR:", error);
    return jsonError("Unable to join this team.", 500);
  }
}
