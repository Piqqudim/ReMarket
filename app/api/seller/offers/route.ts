import { authFailure, json } from "@/lib/api-utils";
import { offerSelect } from "@/lib/offers";
import { prisma } from "@/lib/prisma";
import { requireSeller } from "@/lib/seller-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const offers = await prisma.productOffer.findMany({
    where: { businessId: access.business.id },
    select: { ...offerSelect, buyer: { select: { name: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 100,
  });
  return json({ offers });
}
