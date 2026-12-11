"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import SiteHeader from "@/components/layout/SiteHeader";
import MobileBottomNav from "@/components/layout/MobileBottomNav";
import { FileText, LoaderCircle } from "lucide-react";

type InvoiceRow = {
  id: string; invoiceNumber: string; status: string; currency: string;
  itemsSubtotal: number; deliveryFee: number; totalAmount: number;
  amountPaid: number; outstandingAmount: number; issuedAt: string;
  order: { orderCode: string };
};

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount); }
  catch { return `${currency} ${amount.toLocaleString("en-NG")}`; }
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/invoices", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.error || "Unable to load invoices.");
        setInvoices(Array.isArray(payload?.invoices) ? payload.invoices : []);
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load invoices."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  return <><SiteHeader searchMode="PRODUCTS" /><main className="rm-storefront min-h-[65vh] pb-28 lg:pb-10"><div className="rm-container max-w-[1080px] py-7 sm:py-10">
    <div className="mb-6"><p className="text-xs font-bold uppercase tracking-wider text-[var(--rm-coral-dark)]">Account records</p><h1 className="mt-1 text-2xl font-extrabold text-[var(--rm-ink)] sm:text-3xl">My invoices</h1><p className="mt-2 text-sm text-[var(--rm-muted)]">Invoices are created after ReMarket verifies payment for your order.</p></div>
    {loading ? <div className="flex items-center gap-2 rounded-xl border border-[var(--rm-border)] bg-white p-6 text-sm text-[var(--rm-muted)]"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading invoices...</div> : error ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div> : invoices.length === 0 ? <div className="rounded-2xl border border-dashed border-[var(--rm-border)] bg-white p-10 text-center"><FileText className="mx-auto h-9 w-9 text-[var(--rm-muted)]" /><h2 className="mt-3 text-base font-bold text-[var(--rm-ink)]">No invoices yet</h2><p className="mt-1 text-sm text-[var(--rm-muted)]">A paid order invoice will appear here automatically.</p><Link href="/orders" className="rm-button rm-button-primary mt-5">View my orders</Link></div> : <div className="grid gap-3">{invoices.map((invoice) => <article key={invoice.id} className="flex flex-col gap-3 rounded-2xl border border-[var(--rm-border)] bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><p className="text-sm font-extrabold text-[var(--rm-ink)]">{invoice.invoiceNumber}</p><p className="mt-1 text-xs text-[var(--rm-muted)]">Order {invoice.order.orderCode} · {new Date(invoice.issuedAt).toLocaleDateString("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" })}</p><p className="mt-2 text-sm font-bold text-[var(--rm-coral-dark)]">{money(invoice.totalAmount, invoice.currency)}</p></div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[var(--rm-green-bg)] px-3 py-1.5 text-xs font-bold text-[var(--rm-green)]">{invoice.status.replaceAll("_", " ")}</span><Link href={`/invoices/${invoice.id}`} className="rm-button rm-button-secondary min-h-10">View</Link><a href={`/api/invoices/${invoice.id}/pdf`} className="rm-button rm-button-primary min-h-10" target="_blank" rel="noreferrer">Download PDF</a></div></article>)}</div>}
  </div></main><MobileBottomNav /></>;
}
