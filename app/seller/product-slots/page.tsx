"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import SiteHeader from "@/components/layout/SiteHeader";
import { CheckCircle2, Loader2, PackagePlus, RefreshCw, Wallet } from "lucide-react";

type SlotPackage = { id: string; name: string; description: string | null; slotCount: number; price: number; currency: string };
type Purchase = { id: string; packageName: string; slotCount: number; amount: number; currency: string; status: string; providerReference: string; paidAt: string | null; createdAt: string };
type Capacity = { baseMaxActiveProducts: number; referralBonusSlots: number; purchasedSlots: number; activeCount: number; maxActiveProducts: number; remainingSlots: number };
type Payload = { packages: SlotPackage[]; capacity: Capacity; purchases: Purchase[] };
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function formatMoney(value: number, currency = "NGN") { return `${currency === "NGN" ? "₦" : `${currency} `}${value.toLocaleString("en-NG")}`; }

export default function SellerProductSlotsPage() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [verifying, setVerifying] = useState(false);
  const verificationStarted = useRef(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/seller/product-slots", { cache: "no-store" });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || !isRecord(data) || !Array.isArray(data.packages) || !isRecord(data.capacity) || !Array.isArray(data.purchases)) throw new Error(isRecord(data) && typeof data.error === "string" ? data.error : "Unable to load product slot information.");
      setPayload(data as unknown as Payload);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load product slot information."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get("reference")?.trim();
    if (!reference || verificationStarted.current) return;
    verificationStarted.current = true;
    setVerifying(true); setError(""); setNotice("");
    fetch(`/api/seller/product-slots/verify?reference=${encodeURIComponent(reference)}`, { cache: "no-store" })
      .then(async (response) => {
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(isRecord(data) && typeof data.error === "string" ? data.error : "Unable to verify product slot payment.");
        if (isRecord(data) && data.success === true) setNotice("Payment verified. Your additional product slots have been added.");
        else if (isRecord(data) && typeof data.message === "string") setNotice(data.message);
        else if (isRecord(data) && typeof data.error === "string") setError(data.error);
        await load();
      })
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Unable to verify product slot payment."))
      .finally(() => setVerifying(false));
  }, [load]);
  async function buy(slotPackage: SlotPackage) {
    setBuying(slotPackage.id); setError(""); setNotice("");
    try {
      const key = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const response = await fetch("/api/seller/product-slots", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": key }, body: JSON.stringify({ packageId: slotPackage.id }) });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || !isRecord(data) || typeof data.authorizationUrl !== "string") throw new Error(isRecord(data) && typeof data.error === "string" ? data.error : "Unable to start payment.");
      window.location.assign(data.authorizationUrl);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to start payment."); setBuying(""); }
  }
  const capacity = payload?.capacity;
  return <><SiteHeader searchMode="PRODUCTS"/><main className="rm-storefront min-h-[65vh] pb-20"><div className="rm-container max-w-[1100px] py-8">
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-[var(--rm-coral-dark)]">Seller tools</p><h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold"><PackagePlus className="h-6 w-6 text-[var(--rm-coral)]"/>Product slots</h1><p className="mt-2 max-w-2xl text-sm text-[var(--rm-muted)]">Purchase additional publishing capacity when you need more active product listings. Your free and referral-earned slots remain separate.</p></div><Link href="/seller" className="rounded-xl border border-[var(--rm-border)] bg-white px-3 py-2 text-xs font-bold">Seller dashboard</Link></div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice && <p role="status" className="mb-4 rounded-xl bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    {loading ? <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-[var(--rm-muted)]"><Loader2 className="h-5 w-5 animate-spin"/>Loading your slot balance…</div> : capacity && <section className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[{label:"Free allowance",value:capacity.baseMaxActiveProducts},{label:"Referral slots",value:capacity.referralBonusSlots},{label:"Purchased slots",value:capacity.purchasedSlots},{label:"Remaining slots",value:capacity.remainingSlots}].map((item)=><div key={item.label} className="rounded-2xl border border-[var(--rm-border)] bg-white p-4"><p className="text-xs font-semibold text-[var(--rm-muted)]">{item.label}</p><p className="mt-1 text-2xl font-black text-[var(--rm-coral-dark)]">{item.value.toLocaleString()}</p></div>)}<div className="sm:col-span-2 lg:col-span-4 rounded-2xl border border-[var(--rm-border)] bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-bold text-[var(--rm-ink)]">Active products: {capacity.activeCount.toLocaleString()} / {capacity.maxActiveProducts.toLocaleString()}</span><span className="text-[var(--rm-muted)]">Total publishing capacity</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-[#F1ECE7]"><div className="h-full rounded-full bg-[var(--rm-coral)]" style={{width:`${capacity.maxActiveProducts ? Math.min(100,capacity.activeCount/capacity.maxActiveProducts*100) : 0}%`}}/></div></div></section>}
    <section><div className="mb-3 flex items-center justify-between gap-2"><div><h2 className="text-lg font-extrabold">Available packages</h2><p className="text-xs text-[var(--rm-muted)]">Payments are securely verified before slots are added.</p></div><button type="button" onClick={()=>void load()} className="inline-flex h-9 items-center gap-2 rounded-xl border border-[var(--rm-border)] bg-white px-3 text-xs font-bold"><RefreshCw className="h-4 w-4"/>Refresh</button></div>
      {loading ? <p className="rounded-xl border border-[var(--rm-border)] bg-white p-4 text-sm">Loading packages…</p> : !payload?.packages.length ? <div className="rounded-2xl border border-dashed border-[var(--rm-border)] bg-white p-8 text-center text-sm text-[var(--rm-muted)]">There are no active slot packages available right now.</div> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{payload.packages.map((item)=><article key={item.id} className="rounded-2xl border border-[var(--rm-border)] bg-white p-5"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--rm-coral-soft)] text-[var(--rm-coral-dark)]"><Wallet className="h-5 w-5"/></div><h3 className="mt-3 text-base font-extrabold">{item.name}</h3><p className="mt-1 min-h-10 text-xs text-[var(--rm-muted)]">{item.description || "Additional active product publishing slots."}</p><p className="mt-3 text-2xl font-black text-[var(--rm-coral-dark)]">{formatMoney(item.price,item.currency)}</p><p className="mt-1 text-xs font-semibold text-[var(--rm-muted)]">{item.slotCount.toLocaleString()} additional slots</p><button type="button" onClick={()=>void buy(item)} disabled={Boolean(buying)||verifying} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[var(--rm-coral)] px-4 text-sm font-bold text-white disabled:opacity-60">{buying===item.id?"Starting payment…":"Purchase package"}</button></article>)}</div>}
    </section>
    <section className="mt-8"><h2 className="mb-3 text-lg font-extrabold">Purchase history</h2>{!payload?.purchases.length?<div className="rounded-xl border border-[var(--rm-border)] bg-white p-4 text-sm text-[var(--rm-muted)]">No product slot purchases yet.</div>:<div className="overflow-x-auto rounded-xl border border-[var(--rm-border)] bg-white"><table className="w-full min-w-[620px] text-left text-xs"><thead><tr className="border-b border-[var(--rm-border)] text-[var(--rm-muted)]"><th className="p-3">Package</th><th className="p-3">Slots</th><th className="p-3">Amount</th><th className="p-3">Status</th><th className="p-3">Date</th></tr></thead><tbody>{payload.purchases.map((item)=><tr key={item.id} className="border-b border-[#F3EEE9]"><td className="p-3"><span className="font-bold">{item.packageName}</span><br/><span className="font-mono text-[10px] text-[var(--rm-muted)]">{item.providerReference}</span></td><td className="p-3">{item.slotCount}</td><td className="p-3 font-bold">{formatMoney(item.amount,item.currency)}</td><td className="p-3"><span className="inline-flex items-center gap-1">{item.status==="SUCCESS"&&<CheckCircle2 className="h-3.5 w-3.5 text-green-600"/>}{item.status}</span></td><td className="p-3">{new Date(item.createdAt).toLocaleDateString("en-NG")}</td></tr>)}</tbody></table></div>}</section>
  </div></main></>;
}
