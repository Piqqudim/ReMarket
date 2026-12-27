import { NotificationPriority, NotificationType, Prisma } from "@prisma/client";

import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { productPath } from "@/lib/seo";

/** Tells a store's followers about a new listing (capped, de-duplicated). */
export async function notifyFollowersOfNewProduct(input: { businessId: string; businessName: string; productId: string; productName: string }) {
  const followers = await prisma.storeFollow.findMany({ where: { businessId: input.businessId }, select: { userId: true }, take: 500 });
  const href = productPath(input.productId, input.productName);
  for (const follower of followers) {
    await createNotification({
      userId: follower.userId,
      type: NotificationType.PRODUCT_ADDED,
      title: `New from ${input.businessName}`,
      message: `${input.businessName} just listed ${input.productName}.`,
      priority: NotificationPriority.LOW,
      dedupeKey: `follow:new-product:${input.productId}`,
      data: { href, productId: input.productId } as Prisma.InputJsonValue,
    }).catch(() => undefined);
  }
  return followers.length;
}
