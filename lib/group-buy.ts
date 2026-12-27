import { CouponSource, CouponType, GroupBuyTeamStatus, NotificationPriority, NotificationType, Prisma } from "@prisma/client";

import { generateCouponCode } from "@/lib/coupons";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { productPath } from "@/lib/seo";

/**
 * "Buy together, pay less" (Pinduoduo team purchase, adapted for WhatsApp).
 * A buyer starts a team and shares the link; when enough people join before
 * the window closes, every member gets a personal code for the group price.
 * Seller-funded: the seller set the group price.
 */

export const GROUP_COUPON_TTL_HOURS = 48;

export async function getActiveDeal(productId: string) {
  return prisma.groupBuyDeal.findFirst({
    where: { productId, isActive: true, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    select: { id: true, groupPrice: true, minParticipants: true, windowHours: true, endsAt: true, productId: true, businessId: true, product: { select: { name: true, price: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export const teamSelect = {
  id: true,
  status: true,
  expiresAt: true,
  completedAt: true,
  createdAt: true,
  dealId: true,
  leader: { select: { name: true } },
  members: { select: { userId: true, joinedAt: true, coupon: { select: { code: true, endsAt: true } } } },
  deal: { select: { groupPrice: true, minParticipants: true, productId: true, product: { select: { name: true, price: true, imageUrl: true } } } },
} satisfies Prisma.GroupBuyTeamSelect;

/** Completes a full team and issues each member a group-price code. Idempotent. */
export async function completeTeamIfFull(tx: Prisma.TransactionClient, teamId: string) {
  const team = await tx.groupBuyTeam.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      status: true,
      members: { select: { userId: true, couponId: true } },
      deal: { select: { groupPrice: true, minParticipants: true, productId: true, businessId: true, product: { select: { name: true, price: true } } } },
    },
  });
  if (!team || team.status !== GroupBuyTeamStatus.OPEN || team.members.length < team.deal.minParticipants) return null;
  const listPrice = team.deal.product.price ?? 0;
  const perUnit = listPrice - team.deal.groupPrice;
  const claimed = await tx.groupBuyTeam.updateMany({ where: { id: team.id, status: GroupBuyTeamStatus.OPEN }, data: { status: GroupBuyTeamStatus.COMPLETE, completedAt: new Date() } });
  if (claimed.count !== 1) return null;
  if (perUnit <= 0) return { teamId: team.id, members: team.members.map((member) => member.userId), codes: [] as string[] };

  const codes: string[] = [];
  for (const member of team.members) {
    if (member.couponId) continue;
    const coupon = await tx.coupon.create({
      data: {
        code: generateCouponCode("TEAM"),
        source: CouponSource.GROUP_BUY,
        type: CouponType.FIXED,
        value: perUnit,
        businessId: team.deal.businessId,
        productId: team.deal.productId,
        buyerId: member.userId,
        maxQuantity: 1,
        usageLimit: 1,
        perBuyerLimit: 1,
        endsAt: new Date(Date.now() + GROUP_COUPON_TTL_HOURS * 3_600_000),
        description: `Group price ₦${team.deal.groupPrice.toLocaleString("en-NG")}`,
      },
      select: { id: true, code: true },
    });
    await tx.groupBuyMember.update({ where: { teamId_userId: { teamId: team.id, userId: member.userId } }, data: { couponId: coupon.id } });
    codes.push(coupon.code);
  }
  return { teamId: team.id, members: team.members.map((member) => member.userId), codes, productId: team.deal.productId, productName: team.deal.product.name };
}

export async function notifyTeamComplete(result: { teamId: string; members: string[]; productId?: string; productName?: string }) {
  if (!result.productId || !result.productName) return;
  const href = productPath(result.productId, result.productName);
  await Promise.all(
    result.members.map((userId) =>
      createNotification({
        userId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: "Your team is complete!",
        message: `Group price unlocked for ${result.productName}. Your personal code is on the product page — use it within ${GROUP_COUPON_TTL_HOURS} hours.`,
        priority: NotificationPriority.HIGH,
        dedupeKey: `group-team:${result.teamId}:complete`,
        data: { href } as Prisma.InputJsonValue,
      }).catch((error) => console.error("GROUP_BUY_NOTIFY_ERROR:", error)),
    ),
  );
}

export async function expireOpenTeams() {
  const result = await prisma.groupBuyTeam.updateMany({ where: { status: GroupBuyTeamStatus.OPEN, expiresAt: { lte: new Date() } }, data: { status: GroupBuyTeamStatus.EXPIRED } });
  return result.count;
}
