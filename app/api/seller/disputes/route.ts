import { requireSeller } from "@/lib/seller-auth";
import { authFailure, json } from "@/lib/api-utils";
import { disputeSelect } from "@/lib/disputes";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET: problem reports on this seller's orders, open ones first. */
export async function GET() {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const disputes = await prisma.orderDispute.findMany({
    where: { sellerOrder: { sellerId: access.user.id } },
    select: {
      ...disputeSelect,
      sellerOrder: { select: { id: true, sellerOrderCode: true, orderId: true, status: true, subtotal: true } },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 100,
  });
  return json({ disputes });
}
