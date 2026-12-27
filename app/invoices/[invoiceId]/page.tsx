"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import SiteHeader from "@/components/layout/SiteHeader";
import MobileBottomNav from "@/components/layout/MobileBottomNav";

type RecordValue = Record<string, unknown>;
function record(value: unknown): RecordValue { return typeof value === "object" && value !== null && !Array.isArray(value) ? value as RecordValue : {}; }
function string(value: unknown, fallback = "-") { return typeof value === "string" && value.trim() ? value : fallback; }
function number(value: unknown) { return typeof value === "number" && Number.isFinite(value) ? value : 0; }
function money(value: unknown, currency: string) { return `${currency} ${number(value).toLocaleString("en-NG")}`; }

export default function InvoiceDetailPage() {
  const params = useParams<{ invoiceId: string }>();
  const invoiceId = params?.invoiceId ?? "";
  const [invoice, setInvoice] = useState<RecordValue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!invoiceId) return;
    const controller = new AbortController();
    fetch(`/api/invoices/${encodeURIComponent(invoiceId)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { const payload = await response.json().catch(() => null); if (!response.ok) throw new Error(payload?.error || "Unable to load invoice."); setInvoice(record(payload?.invoice)); })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Unable to load invoice."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [invoiceId]);
  const snapshot = record(invoice?.snapshot);
  const order = record(snapshot.order);
  const buyer = record(snapshot.buyer);
  const delivery = record(snapshot.delivery);
  const issuer = record(snapshot.issuer);
  const currency = string(order.currency, "NGN");
  const items = Array.isArray(snapshot.items) ? snapshot.items.map(record) : [];
  return <><SiteHeader searchMode="PRODUCTS"/><style jsx global>{`@media print { body { background: #fff !important; } .rm-storefront { background: #fff !important; } .invoice-print-surface { break-inside: avoid; } header, footer, nav { display: none !important; } }`}</style><main className="rm-storefront min-h-[65vh] pb-28 lg:pb-10"><div className="rm-container max-w-[900px] py-7 sm:py-10">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden"><Link href="/invoices" className="text-sm font-semibold text-[var(--rm-coral-dark)]">← Back to invoices</Link>{invoice && <div className="flex gap-2"><button type="button" onClick={() => window.print()} className="rm-button rm-button-secondary">Print invoice</button><a href={`/api/invoices/${invoiceId}/pdf`} className="rm-button rm-button-primary">Download PDF</a></div>}</div>
    {loading ? <p className="rounded-xl border border-[var(--rm-border)] bg-white p-5 text-sm">Loading invoice...</p> : error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p> : invoice ? <article className="invoice-print-surface rounded-2xl border border-[var(--rm-border)] bg-white p-5 shadow-sm sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none">
      <div className="flex flex-wrap justify-between gap-4 border-b border-[var(--rm-border)] pb-5"><div><p className="text-xl font-black text-[var(--rm-coral-dark)]">ReMarket</p><p className="mt-1 text-xs text-[var(--rm-muted)]">{string(issuer.legalName, "Invoice issued through ReMarket")}</p><p className="mt-1 text-xs text-[var(--rm-muted)]">{[issuer.address, issuer.email, issuer.phone].map((v)=>string(v,"")).filter(Boolean).join(" · ")}</p><p className="mt-1 text-[10px] text-[var(--rm-muted)]">{[issuer.registrationNumber, issuer.taxIdentificationNumber].map((v)=>string(v,"")).filter(Boolean).join(" · ")}</p></div><div className="text-left sm:text-right"><h1 className="text-2xl font-black text-[var(--rm-ink)]">INVOICE</h1><p className="mt-1 text-sm font-bold">{string(invoice.invoiceNumber)}</p><p className="mt-1 text-xs text-[var(--rm-muted)]">{new Date(String(invoice.issuedAt)).toLocaleDateString("en-NG", { dateStyle: "long", timeZone: "Africa/Lagos" })}</p></div></div>
      <div className="grid gap-5 py-5 sm:grid-cols-2"><div><p className="text-[10px] font-bold uppercase tracking-wider text-[var(--rm-muted)]">Bill to</p><p className="mt-1 text-sm font-bold">{string(buyer.name, "Customer")}</p><p className="text-sm text-[var(--rm-muted)]">{string(buyer.email)}</p></div><div><p className="text-[10px] font-bold uppercase tracking-wider text-[var(--rm-muted)]">Order</p><p className="mt-1 text-sm font-bold">{string(order.orderCode)}</p><p className="text-sm text-[var(--rm-muted)]">Payment status: {string(invoice.status).replaceAll("_", " ")}</p></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead><tr className="border-y border-[var(--rm-border)] text-xs text-[var(--rm-muted)]"><th className="py-3 pr-3">Product</th><th className="py-3 pr-3">Qty</th><th className="py-3 pr-3">Unit price</th><th className="py-3 pr-3">Original unit</th><th className="py-3 pr-3">Discount</th><th className="py-3 text-right">Line total</th></tr></thead><tbody>{items.map((item, index) => <tr key={`${string(item.productId)}-${index}`} className="border-b border-[var(--rm-border)]"><td className="py-3 pr-3 font-semibold">{string(item.productName)}</td><td className="py-3 pr-3">{number(item.quantity)}</td><td className="py-3 pr-3">{money(item.unitPrice, currency)}</td><td className="py-3 pr-3">{money(item.originalUnitPrice, currency)}</td><td className="py-3 pr-3">{money(item.discountTotal, currency)}</td><td className="py-3 text-right font-bold">{money(item.lineTotal, currency)}</td></tr>)}</tbody></table></div>
      <div className="ml-auto mt-5 max-w-sm space-y-2 text-sm"><div className="flex justify-between"><span className="text-[var(--rm-muted)]">Items subtotal</span><span>{money(order.itemsSubtotal, currency)}</span></div><div className="flex justify-between"><span className="text-[var(--rm-muted)]">Delivery</span><span>{money(order.deliveryFee, currency)}</span></div>{typeof order.couponDiscount === "number" && order.couponDiscount > 0 && <div className="flex justify-between text-[var(--rm-green)]"><span>Coupon{typeof order.couponCode === "string" && order.couponCode ? ` (${order.couponCode})` : ""}</span><span>-{money(order.couponDiscount, currency)}</span></div>}<div className="flex justify-between border-t border-[var(--rm-border)] pt-3 text-base font-extrabold"><span>Total</span><span className="text-[var(--rm-coral-dark)]">{money(order.totalAmount, currency)}</span></div><div className="flex justify-between"><span className="text-[var(--rm-muted)]">Amount paid</span><span>{money(order.amountPaid, currency)}</span></div></div>
      <div className="mt-6 rounded-xl bg-[var(--rm-surface-muted)] p-4"><p className="text-xs font-bold uppercase tracking-wider text-[var(--rm-muted)]">Delivery information</p><p className="mt-2 text-sm font-semibold">{string(delivery.recipient)} · {string(delivery.phone)}</p><p className="mt-1 text-sm text-[var(--rm-muted)]">{[delivery.address, delivery.area, delivery.lga, delivery.state, delivery.landmark].map((value) => string(value, "")).filter(Boolean).join(", ")}</p>{typeof delivery.notes === "string" && delivery.notes.trim() !== "" && <p className="mt-1 text-xs text-[var(--rm-muted)]">Notes: {string(delivery.notes)}</p>}</div>
      <div className="mt-5"><p className="text-xs font-bold uppercase tracking-wider text-[var(--rm-muted)]">Payment references</p>{(Array.isArray(snapshot.payments)?snapshot.payments:[]).map((raw,index)=>{const payment=record(raw);return <p key={`${string(payment.reference)}-${index}`} className="mt-1 break-all text-xs text-[var(--rm-muted)]">{string(payment.provider)} · {string(payment.method)} · {string(payment.reference)} · {money(payment.amount,currency)}</p>;})}</div>
      <p className="mt-6 text-center text-xs text-[var(--rm-muted)]">Generated from ReMarket's verified order and payment records.</p>
    </article> : null}
  </div></main><MobileBottomNav/></>;
}
