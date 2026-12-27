import { SellerLevel, SellerOrderStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/**
 * eBay-style seller levels, recomputed by the scheduled maintenance job
 * from the last 90 days:
 *   on-time dispatch (within DISPATCH_SLA_HOURS of acceptance), seller
 *   cancellations/rejections, and buyer problem reports.
 * The score feeds search ranking; the level is shown to sellers and buyers.
 */

export const DISPATCH_SLA_HOURS = 48;
const WINDOW_DAYS = 90;

export type SellerMetrics = {
  completed: number;
  totalDecided: number;
  onTimeRate: number | null;
  cancellationRate: number | null;
  disputeRate: number | null;
  score: number | null;
  level: SellerLevel;
};

export function levelFor(metrics: Omit<SellerMetrics, "level">, verified: boolean): SellerLevel {
  if (metrics.completed < 3 || metrics.score === null) return SellerLevel.NEW;
  if ((metrics.disputeRate ?? 0) > 0.05 || (metrics.cancellationRate ?? 0) > 0.1 || (metrics.onTimeRate ?? 1) < 0.7) return SellerLevel.BELOW_STANDARD;
  if (metrics.completed >= 50 && metrics.score >= 0.95 && verified) return SellerLevel.TOP_RATED;
  if (metrics.completed >= 10 && metrics.score >= 0.88) return SellerLevel.TRUSTED;
  return SellerLevel.STANDARD;
}

export async function computeSellerMetrics(businessId: string, verified: boolean): Promise<SellerMetrics> {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  const orders = await prisma.sellerOrder.findMany({
    where: { businessId, createdAt: { gte: since }, order: { paidAt: { not: null } } },
    select: { status: true, acceptedAt: true, dispatchedAt: true, createdAt: true, dispute: { select: { status: true } } },
  });

  let completed = 0;
  let cancelled = 0;
  let dispatched = 0;
  let onTime = 0;
  let disputes = 0;
  for (const order of orders) {
    if (order.status === SellerOrderStatus.COMPLETED) completed += 1;
    if (order.status === SellerOrderStatus.REJECTED || order.status === SellerOrderStatus.CANCELLED) cancelled += 1;
    if (order.dispatchedAt) {
      dispatched += 1;
      const start = order.acceptedAt ?? order.createdAt;
      if (order.dispatchedAt.getTime() - start.getTime() <= DISPATCH_SLA_HOURS * 3_600_000) onTime += 1;
    }
    // A dispute the buyer withdrew or ReMarket resolved for the seller doesn't count against them.
    if (order.dispute && order.dispute.status !== "CANCELLED" && order.dispute.status !== "RESOLVED_SELLER") disputes += 1;
  }

  const decided = completed + cancelled;
  const onTimeRate = dispatched ? onTime / dispatched : null;
  const cancellationRate = decided ? cancelled / decided : null;
  const disputeRate = orders.length ? disputes / orders.length : null;
  const score = decided ? 0.4 * (onTimeRate ?? 1) + 0.3 * (1 - (cancellationRate ?? 0)) + 0.3 * (1 - (disputeRate ?? 0)) : null;
  const base = { completed, totalDecided: decided, onTimeRate, cancellationRate, disputeRate, score };
  return { ...base, level: levelFor(base, verified) };
}

export async function recomputeSellerPerformance(limit = 500) {
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000);
  const businesses = await prisma.business.findMany({
    where: { status: "ACTIVE", deletedAt: null, sellerOrders: { some: { createdAt: { gte: since } } } },
    select: { id: true, verification: true },
    orderBy: { performanceUpdatedAt: { sort: "asc", nulls: "first" } },
    take: limit,
  });
  let updated = 0;
  for (const business of businesses) {
    const metrics = await computeSellerMetrics(business.id, business.verification === "VERIFIED");
    await prisma.business.update({
      where: { id: business.id },
      data: {
        performanceLevel: metrics.level,
        performanceScore: metrics.score,
        onTimeDispatchRate: metrics.onTimeRate,
        cancellationRate: metrics.cancellationRate,
        disputeRate: metrics.disputeRate,
        completedOrders90d: metrics.completed,
        performanceUpdatedAt: new Date(),
      },
    });
    updated += 1;
  }
  return { updated };
}

export const SELLER_LEVEL_LABEL: Record<SellerLevel, string> = {
  NEW: "New seller",
  BELOW_STANDARD: "Below standard",
  STANDARD: "Standard",
  TRUSTED: "Trusted seller",
  TOP_RATED: "Top Rated",
};
