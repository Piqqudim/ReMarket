import { OfferStatus } from "@prisma/client";

import { authFailure, cleanText, json, jsonError, positiveInt, readJsonBody, validId } from "@/lib/api-utils";
import { issueOfferCoupon, notifyOffer, OFFER_TTL_HOURS, offerSelect } from "@/lib/offers";
import { prisma } from "@/lib/prisma";
import { productPath } from "@/lib/seo";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH { action: "ACCEPT" | "DECLINE" | "COUNTER", counterAmount?, note? } */
export async function PATCH(request: Request, context: { params: Promise<{ offerId: string }> }) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const offerId = validId((await context.params).offerId);
  if (!offerId) return jsonError("Invalid offer.", 400);
  const body = await readJsonBody(request);
  const action = body?.action;
  if (action !== "ACCEPT" && action !== "DECLINE" && action !== "COUNTER") return jsonError("Unknown action.", 400);
  const note = cleanText(body?.note, 300) || null;

  const offer = await prisma.productOffer.findFirst({
    where: { id: offerId, businessId: access.business.id },
    select: { id: true, status: true, amount: true, quantity: true, expiresAt: true, buyerId: true, productId: true, businessId: true, product: { select: { name: true, price: true } } },
  });
  if (!offer) return jsonError("Offer not found.", 404);
  if (offer.status !== OfferStatus.PENDING || offer.expiresAt <= new Date()) return jsonError("This offer is no longer open.", 409);
  const listPrice = offer.product.price ?? 0;
  const href = productPath(offer.productId, offer.product.name);

  if (action === "DECLINE") {
    const updated = await prisma.productOffer.update({ where: { id: offer.id }, data: { status: OfferStatus.DECLINED, sellerNote: note, respondedAt: new Date() }, select: offerSelect });
    await notifyOffer(offer.buyerId, "Offer declined", `The seller declined your offer on ${offer.product.name}.${note ? ` "${note}"` : ""}`, `offer:${offer.id}:declined`, href);
    return json({ offer: updated });
  }

  if (action === "COUNTER") {
    const counterAmount = positiveInt(body?.counterAmount, { min: 1 });
    if (!counterAmount || counterAmount <= offer.amount || counterAmount >= listPrice) {
      return jsonError("A counter-offer must be between the buyer's offer and your listed price.", 400);
    }
    const updated = await prisma.productOffer.update({
      where: { id: offer.id },
      data: { status: OfferStatus.COUNTERED, counterAmount, sellerNote: note, respondedAt: new Date(), expiresAt: new Date(Date.now() + OFFER_TTL_HOURS * 3_600_000) },
      select: offerSelect,
    });
    await notifyOffer(offer.buyerId, "Seller countered your offer", `The seller can do ₦${counterAmount.toLocaleString("en-NG")} each for ${offer.product.name}. Accept within ${OFFER_TTL_HOURS} hours.`, `offer:${offer.id}:countered`, href);
    return json({ offer: updated });
  }

  if (offer.amount >= listPrice) return jsonError("Listing price changed; the offer is no longer below it.", 409);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.productOffer.update({ where: { id: offer.id }, data: { status: OfferStatus.ACCEPTED, sellerNote: note, respondedAt: new Date() } });
    await issueOfferCoupon(tx, offer, offer.amount, listPrice);
    return tx.productOffer.findUniqueOrThrow({ where: { id: offer.id }, select: offerSelect });
  });
  await notifyOffer(
    offer.buyerId,
    "Offer accepted!",
    `The seller accepted ₦${offer.amount.toLocaleString("en-NG")} for ${offer.product.name}. Add it to your cart and use code ${updated.coupon?.code ?? ""} at checkout within 72 hours.`,
    `offer:${offer.id}:accepted`,
    href,
  );
  return json({ offer: updated });
}
