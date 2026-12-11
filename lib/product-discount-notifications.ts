import { NotificationPriority, NotificationType, Role, UserAccountStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";

const RECIPIENT_BATCH_SIZE = 25;

type ProductDiscountChange = {
  productId: string;
  productName: string;
  businessName: string;
  previousPrice: number | null;
  previousOriginalPrice: number | null;
  currentPrice: number | null;
  currentOriginalPrice: number | null;
  updatedAt: Date;
};

function isValidDiscount(price: number | null, originalPrice: number | null): price is number {
  return typeof price === "number" && Number.isSafeInteger(price) && price > 0 &&
    typeof originalPrice === "number" && Number.isSafeInteger(originalPrice) &&
    originalPrice > price;
}

/**
 * Notify buyers who saved a product when its real selling price is reduced
 * or it becomes discounted. Delivery remains governed by each buyer's
 * notification preferences and the existing notification worker.
 */
export async function notifySavedBuyersOfProductDiscount(input: ProductDiscountChange) {
  const currentPrice = input.currentPrice;
  const currentOriginalPrice = input.currentOriginalPrice;
  const currentIsDiscounted =
    currentPrice !== null &&
    currentOriginalPrice !== null &&
    isValidDiscount(currentPrice, currentOriginalPrice);
  const previousWasDiscounted = isValidDiscount(input.previousPrice, input.previousOriginalPrice);
  const sellingPriceReduced =
    input.previousPrice !== null && currentPrice !== null &&
    currentPrice < input.previousPrice;

  if (!currentIsDiscounted || currentPrice === null || currentOriginalPrice === null || (previousWasDiscounted && !sellingPriceReduced)) {
    return { notified: 0, skipped: true };
  }

  let cursor: string | undefined;
  let notified = 0;
  const eventKey = `saved-product-discount:${input.productId}:${input.updatedAt.getTime()}`;

  while (true) {
    const savedBy = await prisma.savedListing.findMany({
      where: {
        productId: input.productId,
        user: {
          is: {
            role: Role.BUYER,
            accountStatus: UserAccountStatus.ACTIVE,
          },
        },
      },
      orderBy: { id: "asc" },
      take: RECIPIENT_BATCH_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, userId: true },
    });

    if (savedBy.length === 0) break;

    const amount = (value: number) => `₦${value.toLocaleString("en-NG")}`;
    const title = "A saved product is now discounted";
    const message = sellingPriceReduced && input.previousPrice !== null
      ? `The price of "${input.productName}" at ${input.businessName} has dropped from ${amount(input.previousPrice)} to ${amount(currentPrice)}.`
      : `"${input.productName}" at ${input.businessName} is now discounted: ${amount(currentPrice)} instead of ${amount(currentOriginalPrice)}.`;

    const results = await Promise.allSettled(savedBy.map((entry) =>
      createNotification({
        userId: entry.userId,
        type: NotificationType.PRODUCT_UPDATED,
        title,
        message,
        priority: NotificationPriority.NORMAL,
        dedupeKey: eventKey,
        data: {
          productId: input.productId,
          href: `/product/${encodeURIComponent(input.productId)}`,
        },
      }),
    ));

    for (const result of results) {
      if (result.status === "fulfilled" && result.value.created) notified += 1;
      if (result.status === "rejected") {
        console.error("SAVED_PRODUCT_DISCOUNT_NOTIFICATION_ERROR:", {
          productId: input.productId,
          error: result.reason,
        });
      }
    }

    cursor = savedBy[savedBy.length - 1]?.id;
    if (savedBy.length < RECIPIENT_BATCH_SIZE) break;
  }

  return { notified, skipped: false };
}
