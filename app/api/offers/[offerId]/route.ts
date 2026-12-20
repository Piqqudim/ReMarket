import { OfferStatus } from "@prisma/client";

import { authFailure, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { requireBuyer } from "@/lib/buyer-auth";
import { issueOfferCoupon, notifyOffer, offerSelect } from "@/lib/offers";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH { action: "ACCEPT_COUNTER" | "WITHDRAW" } — buyer side of an offer. */
export async function PATCH(request: Request, context: { params: Promise<{ offerId: string }> }) {
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const offerId = validId((await context.params).offerId);
  if (!offerId) return jsonError("Invalid offer.", 400);
  const body = await readJsonBody(request);
  const action = body?.action;
  if (action !== "ACCEPT_COUNTER" && action !== "WITHDRAW") return jsonError("Unknown action.", 400);

  const offer = await prisma.productOffer.findFirst({
    where: { id: offerId, buyerId: access.user.id },
    select: {
      id: true, status: true, quantity: true, counterAmount: true, expiresAt: true, buyerId: true, productId: true, businessId: true,
      product: { select: { name: true, price: true } },
      business: { select: { ownerId: true } },
    },
  });
  if (!offer) return jsonError("Offer not found.", 404);
  if (offer.expiresAt <= new Date()) return jsonError("This offer has expired.", 409);

  if (action === "WITHDRAW") {
    if (offer.status !== OfferStatus.PENDING && offer.status !== OfferStatus.COUNTERED) return jsonError("This offer is already closed.", 409);
    const updated = await prisma.productOffer.update({ where: { id: offer.id }, data: { status: OfferStatus.WITHDRAWN }, select: offerSelect });
    return json({ offer: updated });
  }

  if (offer.status !== OfferStatus.COUNTERED || !offer.counterAmount) return jsonError("There is no counter-offer to accept.", 409);
  const listPrice = offer.product.price ?? 0;
  if (offer.counterAmount >= listPrice) return jsonError("The listing price changed. Add it to your cart instead.", 409);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.productOffer.update({ where: { id: offer.id }, data: { status: OfferStatus.ACCEPTED } });
    await issueOfferCoupon(tx, offer, offer.counterAmount as number, listPrice);
    return tx.productOffer.findUniqueOrThrow({ where: { id: offer.id }, select: offerSelect });
  });
  if (offer.business.ownerId) {
    await notifyOffer(offer.business.ownerId, "Counter-offer accepted", `The buyer accepted ₦${offer.counterAmount.toLocaleString("en-NG")} for ${offer.product.name}.`, `offer:${offer.id}:counter-accepted`, "/seller/offers");
  }
  return json({ offer: updated });
}
