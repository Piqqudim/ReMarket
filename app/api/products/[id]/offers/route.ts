import type { NextRequest } from "next/server";
import { OfferStatus } from "@prisma/client";

import { authFailure, cleanText, json, jsonError, positiveInt, readJsonBody } from "@/lib/api-utils";
import { requireBuyer } from "@/lib/buyer-auth";
import { MIN_OFFER_RATIO, notifyOffer, OFFER_TTL_HOURS, offerSelect } from "@/lib/offers";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { idFromSlugParam } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

/** GET: the signed-in buyer's offers on this product. */
export async function GET(_request: Request, context: Context) {
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const productId = idFromSlugParam((await context.params).id);
  const offers = await prisma.productOffer.findMany({
    where: { productId, buyerId: access.user.id },
    select: offerSelect,
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  return json({ offers });
}

/** POST { amount, quantity?, message? } — offer a unit price below the listing. */
export async function POST(request: NextRequest, context: Context) {
  const limit = checkPublicRateLimit(request, "offer-write");
  if (!limit.allowed) return jsonError("Too many offers. Please wait a minute.", 429);
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const productId = idFromSlugParam((await context.params).id);
  const body = await readJsonBody(request);
  const amount = positiveInt(body?.amount, { min: 1, max: 100_000_000 });
  const quantity = positiveInt(body?.quantity ?? 1, { min: 1, max: 20 }) ?? 1;
  if (!amount) return jsonError("Enter your offer in naira.", 400);

  const product = await prisma.product.findFirst({
    where: { id: productId, status: "ACTIVE", deletedAt: null, availability: "AVAILABLE", business: { is: { status: "ACTIVE", deletedAt: null } } },
    select: { id: true, name: true, price: true, stockQuantity: true, businessId: true, business: { select: { ownerId: true } } },
  });
  if (!product || !product.price) return jsonError("This product can't take offers right now.", 404);
  if (!product.business.ownerId) return jsonError("This seller can't receive offers yet.", 409);
  if (product.stockQuantity !== null && product.stockQuantity < quantity) return jsonError("Not enough stock for that quantity.", 409);
  if (amount >= product.price) return jsonError("Your offer is already at or above the price — just add it to your cart.", 400);
  if (amount < Math.ceil(product.price * MIN_OFFER_RATIO)) {
    return jsonError(`Offers must be at least ₦${Math.ceil(product.price * MIN_OFFER_RATIO).toLocaleString("en-NG")}.`, 400);
  }

  const open = await prisma.productOffer.count({ where: { productId, buyerId: access.user.id, status: { in: [OfferStatus.PENDING, OfferStatus.COUNTERED] }, expiresAt: { gt: new Date() } } });
  if (open > 0) return jsonError("You already have an open offer on this item.", 409);
  const recent = await prisma.productOffer.count({ where: { productId, buyerId: access.user.id, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
  if (recent >= 3) return jsonError("You can make up to 3 offers per item per day.", 429);

  const offer = await prisma.productOffer.create({
    data: {
      productId,
      businessId: product.businessId,
      buyerId: access.user.id,
      amount,
      quantity,
      message: cleanText(body?.message, 300) || null,
      expiresAt: new Date(Date.now() + OFFER_TTL_HOURS * 3_600_000),
    },
    select: offerSelect,
  });
  await notifyOffer(
    product.business.ownerId,
    "New offer",
    `A buyer offered ₦${amount.toLocaleString("en-NG")} for ${quantity} × ${product.name} (listed ₦${product.price.toLocaleString("en-NG")}). Reply within ${OFFER_TTL_HOURS} hours.`,
    `offer:${offer.id}:created`,
    "/seller/offers",
  );
  return json({ offer }, 201);
}
