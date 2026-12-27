import { NotificationPriority, NotificationType, Prisma } from "@prisma/client";

import { authFailure, json, jsonError, readJsonBody } from "@/lib/api-utils";
import { kycConfigured, lookupCac, nameMatchScore, normalizeCacNumber } from "@/lib/kyc";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: current verification state of the seller's business. */
export async function GET() {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const business = await prisma.business.findUnique({
    where: { id: access.business.id },
    select: { name: true, verification: true, cacNumber: true, cacVerifiedName: true, cacVerifiedAt: true, performanceLevel: true },
  });
  return json({ business, providerReady: kycConfigured() });
}

/**
 * POST { cacNumber } — checks the CAC register. A strong name match verifies
 * the store immediately; a weak match is saved for ReMarket staff to review.
 */
export async function POST(request: Request) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const body = await readJsonBody(request);
  const cacNumber = normalizeCacNumber(body?.cacNumber);
  if (!cacNumber) return jsonError("Enter your RC number (e.g. 1234567) or business name number (e.g. BN 3456789).", 400);

  const business = await prisma.business.findUnique({ where: { id: access.business.id }, select: { id: true, name: true, verification: true } });
  if (!business) return jsonError("Business not found.", 404);

  const lookup = await lookupCac(cacNumber);
  if (!lookup.ok) {
    if (lookup.reason === "NOT_CONFIGURED") {
      await prisma.business.update({ where: { id: business.id }, data: { cacNumber } });
      return json({ status: "PENDING_REVIEW", message: "Saved. ReMarket will verify your CAC number manually." });
    }
    return jsonError(lookup.message, lookup.reason === "NOT_FOUND" ? 404 : 502);
  }

  const score = nameMatchScore(lookup.companyName, business.name);
  const verified = score >= 0.6;
  await prisma.business.update({
    where: { id: business.id },
    data: {
      cacNumber,
      cacVerifiedName: lookup.companyName,
      kycProvider: "DOJAH",
      kycReference: lookup.rcNumber,
      ...(verified ? { cacVerifiedAt: new Date(), verification: "VERIFIED" } : {}),
    },
  });

  if (!verified) {
    const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, take: 10 });
    await Promise.all(
      admins.map((admin) =>
        createNotification({
          userId: admin.id,
          type: NotificationType.BUSINESS_UPDATED,
          title: "CAC name needs review",
          message: `${business.name} submitted CAC ${cacNumber} registered as "${lookup.companyName}".`,
          priority: NotificationPriority.NORMAL,
          dedupeKey: `cac-review:${business.id}:${cacNumber}`,
          data: { businessId: business.id, href: `/admin/businesses/${business.id}` } as Prisma.InputJsonValue,
        }).catch(() => undefined),
      ),
    );
  }

  return json({
    status: verified ? "VERIFIED" : "PENDING_REVIEW",
    registeredName: lookup.companyName,
    message: verified
      ? "Verified. Your store now shows the Verified badge."
      : `CAC record found as "${lookup.companyName}". Because it differs from your store name, ReMarket will review it shortly.`,
  });
}
