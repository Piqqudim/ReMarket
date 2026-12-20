import type { DisputeStatus } from "@prisma/client";

import { requireAdmin } from "@/lib/admin-auth";
import { authFailure, json } from "@/lib/api-utils";
import { disputeSelect } from "@/lib/disputes";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STATUSES = new Set(["OPEN", "SELLER_RESPONDED", "ESCALATED", "RESOLVED_BUYER", "RESOLVED_SELLER", "CANCELLED"]);

/** GET ?status=ESCALATED — buyer problem reports for ReMarket staff. */
export async function GET(request: Request) {
  const access = await requireAdmin();
  if (!access.authorized) return authFailure(access.response);
  const status = new URL(request.url).searchParams.get("status");
  const disputes = await prisma.orderDispute.findMany({
    where: status && STATUSES.has(status) ? { status: status as DisputeStatus } : {},
    select: {
      ...disputeSelect,
      buyer: { select: { id: true, name: true, email: true } },
      sellerOrder: {
        select: {
          id: true,
          sellerOrderCode: true,
          orderId: true,
          status: true,
          subtotal: true,
          deliveredAt: true,
          business: { select: { id: true, name: true } },
          order: { select: { orderCode: true, totalAmount: true } },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
    take: 200,
  });
  return json({ disputes });
}
