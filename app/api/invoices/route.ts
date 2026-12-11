import { NextResponse } from "next/server";
import { requireBuyer } from "@/lib/buyer-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };

export async function GET() {
  const access = await requireBuyer();
  if (!access.authorized) return access.response;
  const invoices = await prisma.invoice.findMany({
    where: { buyerId: access.user.id },
    orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
    take: 100,
    select: {
      id: true, invoiceNumber: true, status: true, currency: true,
      itemsSubtotal: true, deliveryFee: true, totalAmount: true,
      amountPaid: true, outstandingAmount: true, issuedAt: true,
      order: { select: { orderCode: true } },
    },
  });
  return NextResponse.json({ invoices }, { headers: noStore });
}
