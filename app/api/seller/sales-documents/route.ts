import { NextResponse } from "next/server";
import { requireSellerAccount } from "@/lib/seller-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const access = await requireSellerAccount();
  if (!access.authorized) return access.response;
  const documents = await prisma.sellerSalesDocument.findMany({
    where: { sellerId: access.user.id },
    orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
    take: 100,
    select: {
      id: true, documentNumber: true, currency: true, grossSalesAmount: true,
      commissionAmount: true, netPayoutAmount: true, snapshot: true, issuedAt: true,
      sellerOrder: { select: { sellerOrderCode: true, order: { select: { orderCode: true } } } },
      business: { select: { name: true } },
    },
  });
  return NextResponse.json({ documents }, { headers: { "Cache-Control": "private, no-store" } });
}
