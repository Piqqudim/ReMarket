import { prisma } from "@/lib/prisma";

/**
 * Daily per-product engagement counters (views, add-to-cart, paid orders,
 * search clicks). These are the "buyer behaviour" signals in lib/ranking.ts.
 * Writes are fire-and-forget: tracking must never break a buyer action.
 */

export type EngagementKind = "views" | "carts" | "orders" | "searchClicks";

/** Calendar day in Lagos time, stored as a DATE. */
export function lagosDay(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${parts}T00:00:00.000Z`);
}

export async function recordEngagement(productId: string, kind: EngagementKind, count = 1): Promise<void> {
  if (!productId || count <= 0) return;
  const day = lagosDay();
  try {
    await prisma.productEngagementDaily.upsert({
      where: { productId_day: { productId, day } },
      create: { productId, day, [kind]: count },
      update: { [kind]: { increment: count } },
    });
  } catch (error) {
    // Unknown product ids (FK) or a missing table before migration: ignore.
    if (process.env.NODE_ENV !== "production") console.warn("ENGAGEMENT_RECORD_SKIPPED:", kind, productId, error instanceof Error ? error.message : error);
  }
}

export function recordEngagementSafe(productId: string, kind: EngagementKind, count = 1): void {
  void recordEngagement(productId, kind, count);
}

/** Paid order: one "orders" count per product line. */
export async function recordOrderEngagement(orderId: string): Promise<void> {
  try {
    const items = await prisma.orderItem.findMany({ where: { sellerOrder: { orderId } }, select: { productId: true, quantity: true } });
    await Promise.all(
      items
        .filter((item): item is { productId: string; quantity: number } => typeof item.productId === "string")
        .map((item) => recordEngagement(item.productId, "orders", Math.max(1, item.quantity))),
    );
  } catch (error) {
    console.error("ORDER_ENGAGEMENT_ERROR:", error);
  }
}
