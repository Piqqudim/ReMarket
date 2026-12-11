"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileText, RefreshCw, Search } from "lucide-react";

type InvoiceRow = {
  id: string; invoiceNumber: string; status: string; currency: string; totalAmount: number;
  amountPaid: number; outstandingAmount: number; issuedAt: string;
  order: { id: string; orderCode: string; sellerOrders: Array<{ seller: { name: string | null; email: string }; business: { name: string } }> };
  buyer: { id: string; name: string | null; email: string };
  emailDeliveries: Array<{ status: string; recipient: string; sentAt: string | null; lastError: string | null }>;
};
function money(amount: number, currency: string) { try { return new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount); } catch { return `${currency} ${amount.toLocaleString("en-NG")}`; } }

export default function AdminInvoicesPage() {
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("ALL");
  const [paymentStatus, setPaymentStatus] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const params = new URLSearchParams({ q: query, limit: "100", status, paymentStatus }); if (dateFrom) params.set("dateFrom", dateFrom); if (dateTo) params.set("dateTo", dateTo); const response = await fetch(`/api/admin/invoices?${params.toString()}`, { cache: "no-store" }); const payload = await response.json().catch(() => null); if (!response.ok) throw new Error(payload?.error || "Unable to load invoices."); setRows(Array.isArray(payload?.invoices) ? payload.invoices : []); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load invoices."); }
    finally { setLoading(false); }
  }, [query, status, paymentStatus, dateFrom, dateTo]);
  useEffect(() => { void load(); }, [load]);
  return <div className="mx-auto max-w-7xl p-4 sm:p-6"><div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-[#9F2D18]">Finance</p><h1 className="mt-1 text-2xl font-extrabold text-[#2E241F]">Invoice Management</h1><p className="mt-1 text-sm text-[#756B61]">Search and review buyer invoices and invoice email delivery.</p></div><button type="button" onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#EAE6DF] bg-white px-3 text-sm font-semibold"><RefreshCw className="h-4 w-4"/>Refresh</button></div>
    <form onSubmit={(event) => { event.preventDefault(); void load(); }} className="mb-4 grid gap-3 rounded-xl border border-[#EAE6DF] bg-white p-3 sm:grid-cols-2 lg:grid-cols-5"><div className="relative min-w-0 lg:col-span-2"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B8178]"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Invoice, order, buyer or seller" className="min-h-11 w-full rounded-lg border border-[#EAE6DF] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#FF5A36]"/></div><select value={status} onChange={(event)=>setStatus(event.target.value)} className="min-h-11 rounded-lg border border-[#EAE6DF] bg-white px-3 text-sm"><option value="ALL">All invoice statuses</option>{["DRAFT","ISSUED","PAID","PARTIALLY_PAID","CANCELLED","REFUNDED"].map((value)=><option key={value} value={value}>{value.replaceAll("_"," ")}</option>)}</select><select value={paymentStatus} onChange={(event)=>setPaymentStatus(event.target.value)} className="min-h-11 rounded-lg border border-[#EAE6DF] bg-white px-3 text-sm"><option value="ALL">All payment statuses</option><option value="PAID">Paid</option><option value="PARTIALLY_PAID">Partially paid</option><option value="UNPAID">Unpaid</option></select><div className="grid grid-cols-2 gap-2 lg:col-span-5"><label className="text-[10px] font-bold text-[#756B61]">From (Lagos)<input type="date" value={dateFrom} onChange={(event)=>setDateFrom(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-[#EAE6DF] bg-white px-2 text-xs"/></label><label className="text-[10px] font-bold text-[#756B61]">To (Lagos)<input type="date" value={dateTo} onChange={(event)=>setDateTo(event.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-[#EAE6DF] bg-white px-2 text-xs"/></label></div><button className="min-h-11 rounded-lg bg-[#FF5A36] px-4 text-sm font-bold text-white lg:col-span-5">Apply filters</button></form>
    {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="overflow-x-auto rounded-xl border border-[#EAE6DF] bg-white"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-[#FCFAF6] text-xs text-[#756B61]"><tr><th className="p-3">Invoice</th><th className="p-3">Buyer</th><th className="p-3">Order / sellers</th><th className="p-3">Total</th><th className="p-3">Status</th><th className="p-3">Email</th><th className="p-3">Actions</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-t border-[#EAE6DF]"><td className="p-3 font-bold">{row.invoiceNumber}<p className="mt-1 text-xs font-normal text-[#8B8178]">{new Date(row.issuedAt).toLocaleDateString("en-NG")}</p></td><td className="p-3">{row.buyer.name || "Buyer"}<p className="text-xs text-[#8B8178]">{row.buyer.email}</p></td><td className="p-3">{row.order.orderCode}<p className="mt-1 max-w-56 text-xs text-[#8B8178]">{row.order.sellerOrders.map((seller)=>seller.business.name).join(", ") || "—"}</p></td><td className="p-3 font-bold">{money(row.totalAmount, row.currency)}</td><td className="p-3">{row.status.replaceAll("_", " ")}</td><td className="p-3">{row.emailDeliveries[0]?.status || "Not attempted"}{row.emailDeliveries[0]?.lastError && <p className="max-w-48 text-xs text-red-600">{row.emailDeliveries[0].lastError}</p>}</td><td className="p-3"><a href={`/api/invoices/${row.id}/pdf`} target="_blank" rel="noreferrer" className="font-bold text-[#9F2D18]">Download PDF</a></td></tr>)}{!loading && rows.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-[#8B8178]">No invoices found.</td></tr>}</tbody></table>{loading && <p className="p-4 text-sm text-[#756B61]">Loading invoices...</p>}</div>
    <p className="mt-3 flex items-center gap-2 text-xs text-[#8B8178]"><FileText className="h-4 w-4"/>Invoice records are read-only here. Issued invoice snapshots are not edited from this screen.</p><div className="mt-5"><Link href="/admin" className="text-sm font-semibold text-[#9F2D18]">Back to Admin overview</Link></div>
  </div>;
}
