import { InvoiceStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };

export async function GET(request: Request) {
  const access = await requireAdmin();
  if (!access.authorized) return access.response;
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const takeRaw = Number(url.searchParams.get("limit") ?? 50);
  const take = Math.min(100, Math.max(1, Number.isSafeInteger(takeRaw) ? takeRaw : 50));
  const statusRaw = (url.searchParams.get("status") ?? "ALL").toUpperCase();
  const paymentStatus = (url.searchParams.get("paymentStatus") ?? "ALL").toUpperCase();
  const dateFromRaw = url.searchParams.get("dateFrom");
  const dateToRaw = url.searchParams.get("dateTo");
  if (statusRaw !== "ALL" && !Object.values(InvoiceStatus).includes(statusRaw as InvoiceStatus)) return NextResponse.json({ error: "Invalid invoice status filter." }, { status: 400, headers: noStore });
  if (!["ALL", "PAID", "PARTIALLY_PAID", "UNPAID"].includes(paymentStatus)) return NextResponse.json({ error: "Invalid payment status filter." }, { status: 400, headers: noStore });
  const toLagosUtc = (value: string, endOfDay: boolean) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const [, year, month, day] = match;
    // Africa/Lagos is UTC+1. Translate calendar-day boundaries to UTC.
    return endOfDay
      ? new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 22, 59, 59, 999))
      : new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), -1, 0, 0, 0));
  };
  const dateFrom = dateFromRaw ? toLagosUtc(dateFromRaw, false) : null;
  const dateTo = dateToRaw ? toLagosUtc(dateToRaw, true) : null;
  if ((dateFromRaw && !Number.isFinite(dateFrom?.getTime())) || (dateToRaw && !Number.isFinite(dateTo?.getTime()))) return NextResponse.json({ error: "Invalid invoice date filter." }, { status: 400, headers: noStore });
  if (dateFrom && dateTo && dateTo < dateFrom) return NextResponse.json({ error: "End date must not be earlier than start date." }, { status: 400, headers: noStore });
  const where = {
    ...(statusRaw === "ALL" ? {} : { status: statusRaw as InvoiceStatus }),
    ...(paymentStatus === "PAID" ? { outstandingAmount: 0 } : paymentStatus === "PARTIALLY_PAID" ? { outstandingAmount: { gt: 0 }, amountPaid: { gt: 0 } } : paymentStatus === "UNPAID" ? { amountPaid: 0 } : {}),
    ...(dateFrom || dateTo ? { issuedAt: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } } : {}),
    ...(query ? {
      OR: [
        { invoiceNumber: { contains: query, mode: "insensitive" as const } },
        { order: { orderCode: { contains: query, mode: "insensitive" as const } } },
        { buyer: { email: { contains: query, mode: "insensitive" as const } } },
        { buyer: { name: { contains: query, mode: "insensitive" as const } } },
        { order: { sellerOrders: { some: { seller: { email: { contains: query, mode: "insensitive" as const } } } } } },
        { order: { sellerOrders: { some: { business: { name: { contains: query, mode: "insensitive" as const } } } } } },
      ],
    } : {}),
  };
  try {
    const invoices = await prisma.invoice.findMany({
      where,
      orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true, invoiceNumber: true, status: true, currency: true,
        itemsSubtotal: true, deliveryFee: true, totalAmount: true, amountPaid: true,
        outstandingAmount: true, issuedAt: true,
        order: { select: { id: true, orderCode: true, sellerOrders: { select: { seller: { select: { name: true, email: true } }, business: { select: { name: true } } } } } },
        buyer: { select: { id: true, name: true, email: true } },
        emailDeliveries: { select: { status: true, recipient: true, sentAt: true, lastError: true } },
      },
    });
    return NextResponse.json({ invoices }, { headers: noStore });
  } catch (error) {
    console.error("ADMIN_INVOICES_GET_ERROR:", error);
    return NextResponse.json({ error: "Unable to load invoices." }, { status: 500, headers: noStore });
  }
}
