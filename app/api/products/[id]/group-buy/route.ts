import { GroupBuyTeamStatus } from "@prisma/client";
import { getServerSession } from "next-auth";

import { json } from "@/lib/api-utils";
import { authOptions } from "@/lib/auth";
import { getActiveDeal, teamSelect } from "@/lib/group-buy";
import { prisma } from "@/lib/prisma";
import { idFromSlugParam } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: the active group deal for a product, open teams to join, and the viewer's own team. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const productId = idFromSlugParam((await context.params).id);
  const deal = await getActiveDeal(productId);
  if (!deal) return json({ deal: null, openTeams: [], myTeam: null });

  const session = await getServerSession(authOptions);
  const userId = typeof session?.user?.id === "string" ? session.user.id : null;

  const [openTeams, myTeam] = await Promise.all([
    prisma.groupBuyTeam.findMany({
      where: { dealId: deal.id, status: GroupBuyTeamStatus.OPEN, expiresAt: { gt: new Date() } },
      select: { id: true, expiresAt: true, leader: { select: { name: true } }, _count: { select: { members: true } } },
      orderBy: { expiresAt: "asc" },
      take: 5,
    }),
    userId
      ? prisma.groupBuyTeam.findFirst({
          where: { dealId: deal.id, members: { some: { userId } }, status: { in: [GroupBuyTeamStatus.OPEN, GroupBuyTeamStatus.COMPLETE] } },
          select: teamSelect,
          orderBy: { createdAt: "desc" },
        })
      : null,
  ]);

  return json({
    deal: { id: deal.id, groupPrice: deal.groupPrice, minParticipants: deal.minParticipants, windowHours: deal.windowHours, listPrice: deal.product.price },
    openTeams: openTeams.map((team) => ({
      id: team.id,
      expiresAt: team.expiresAt,
      leaderFirstName: (team.leader.name ?? "A buyer").split(" ")[0],
      members: team._count.members,
    })),
    myTeam: myTeam
      ? {
          id: myTeam.id,
          status: myTeam.status,
          expiresAt: myTeam.expiresAt,
          members: myTeam.members.length,
          myCode: myTeam.members.find((member) => member.userId === userId)?.coupon?.code ?? null,
        }
      : null,
  });
}
