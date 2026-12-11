import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const BASE_PRODUCT_SLOT_ALLOWANCE = 100;

export async function getPurchasedProductSlotCount(userId: string, tx?: Prisma.TransactionClient): Promise<number> {
  const client = tx ?? prisma;
  const result = await client.productSlotPurchase.aggregate({
    where: { sellerId: userId, status: "SUCCESS" },
    _sum: { slotCount: true },
  });
  return Math.max(0, result._sum.slotCount ?? 0);
}

export function calculateSellerProductCapacity(input: {
  referralBonusSlots: number;
  purchasedSlots: number;
}) {
  const referralBonusSlots = Math.max(0, input.referralBonusSlots);
  const purchasedSlots = Math.max(0, input.purchasedSlots);
  return {
    baseMaxActiveProducts: BASE_PRODUCT_SLOT_ALLOWANCE,
    referralBonusSlots,
    purchasedSlots,
    maxActiveProducts: BASE_PRODUCT_SLOT_ALLOWANCE + referralBonusSlots + purchasedSlots,
  };
}
