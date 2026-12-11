import { NextResponse } from "next/server";
import { requireBuyer } from "@/lib/buyer-auth";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { generateInvoicePdf } from "@/lib/invoice-pdf";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  if (!invoiceId || invoiceId.length > 100) return NextResponse.json({ error: "Invalid invoice ID." }, { status: 400 });
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, invoiceNumber: true, buyerId: true, snapshot: true } });
  if (!invoice) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });

  const buyerAccess = await requireBuyer();
  const buyerOwnsInvoice = buyerAccess.authorized && buyerAccess.user.id === invoice.buyerId;
  if (!buyerOwnsInvoice) {
    const adminAccess = await requireAdmin();
    if (!adminAccess.authorized) return NextResponse.json({ error: "You are not allowed to access this invoice." }, { status: 403 });
  }

  const pdf = generateInvoicePdf(invoice.snapshot, invoice.invoiceNumber);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}
