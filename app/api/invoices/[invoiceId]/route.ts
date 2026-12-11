import { NextResponse } from "next/server";
import { requireBuyer } from "@/lib/buyer-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ invoiceId: string }> }) {
  const access = await requireBuyer();
  if (!access.authorized) return access.response;
  const { invoiceId } = await params;
  if (!invoiceId || invoiceId.length > 100) return NextResponse.json({ error: "Invalid invoice ID." }, { status: 400 });
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, buyerId: access.user.id },
    select: {
      id: true, invoiceNumber: true, status: true, currency: true,
      itemsSubtotal: true, deliveryFee: true, totalAmount: true,
      amountPaid: true, outstandingAmount: true, snapshot: true, issuedAt: true,
      order: { select: { orderCode: true } },
    },
  });
  if (!invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  return NextResponse.json({ invoice }, { headers: { "Cache-Control": "private, no-store" } });
}
