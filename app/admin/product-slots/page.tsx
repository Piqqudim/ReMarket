"use client";

import { useCallback, useEffect, useState } from "react";
import { Layers3, Loader2, Plus, RefreshCw, ToggleLeft, ToggleRight } from "lucide-react";

type SlotPackage = { id: string; name: string; description: string | null; slotCount: number; price: number; currency: string; isActive: boolean; sortOrder: number; _count?: { purchases: number } };
type Purchase = { id: string; packageName: string; slotCount: number; amount: number; currency: string; status: string; providerReference: string; createdAt: string; paidAt: string | null; seller: { id: string; name: string | null; email: string | null } };
type Payload = { packages: SlotPackage[]; purchases: Purchase[] };
const panel = "rounded-2xl border border-[#EAE6DF] bg-white p-4 sm:p-5";
const field = "mt-1 h-11 w-full rounded-xl border border-[#EAE6DF] bg-white px-3 text-sm outline-none focus:border-[#FF5A36] focus:ring-2 focus:ring-[#FF5A36]/15";
const formatMoney = (value: number, currency = "NGN") => `${currency === "NGN" ? "₦" : `${currency} `}${value.toLocaleString("en-NG")}`;
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }

export default function AdminProductSlotsPage() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string; description: string; slotCount: string; price: string; sortOrder: string } | null>(null);
  const [form, setForm] = useState({ name: "", description: "", slotCount: "50", price: "5000", sortOrder: "0" });
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/product-slot-packages", { cache: "no-store" });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || !record(data) || !Array.isArray(data.packages) || !Array.isArray(data.purchases)) throw new Error(record(data) && typeof data.error === "string" ? data.error : "Unable to load slot packages.");
      setPayload(data as unknown as Payload);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load slot packages."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function createPackage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/product-slot-packages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, isActive: true }) });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(record(data) && typeof data.error === "string" ? data.error : "Unable to create package.");
      setForm({ name: "", description: "", slotCount: "50", price: "5000", sortOrder: "0" }); setNotice("Product slot package created."); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to create package."); }
    finally { setSaving(false); }
  }
  async function savePackage() {
    if (!editing) return;
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/product-slot-packages/${encodeURIComponent(editing.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: editing.name, description: editing.description, slotCount: editing.slotCount, price: editing.price, sortOrder: editing.sortOrder }) });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(record(data) && typeof data.error === "string" ? data.error : "Unable to update package.");
      setEditing(null); setNotice("Product slot package updated."); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update package."); }
  }
  async function togglePackage(item: SlotPackage) {
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/product-slot-packages/${encodeURIComponent(item.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: !item.isActive }) });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(record(data) && typeof data.error === "string" ? data.error : "Unable to update package.");
      setNotice(`${item.name} ${item.isActive ? "deactivated" : "activated"}.`); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update package."); }
  }
  return <main className="mx-auto max-w-7xl p-4 sm:p-6">
    <header className={`${panel} flex flex-wrap items-start justify-between gap-3`}><div><p className="text-xs font-bold uppercase tracking-[0.12em] text-[#FF5A36]">Finance and seller tools</p><h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#2E241F]"><Layers3 className="h-6 w-6 text-[#9F2D18]"/>Product slot packages</h1><p className="mt-1 max-w-2xl text-sm text-[#756B61]">Configure paid publishing packages and review verified seller purchases. Existing free and referral slots remain separate.</p></div><button type="button" onClick={() => void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#EAE6DF] px-3 text-xs font-bold"><RefreshCw className="h-4 w-4"/>Refresh</button></header>
    {error && <p role="alert" className="mt-4 rounded-xl bg-[#FFF0ED] p-3 text-sm text-[#9F2D18]">{error}</p>}{notice && <p role="status" className="mt-4 rounded-xl bg-[#EEF9F2] p-3 text-sm text-[#287A4B]">{notice}</p>}
    <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <section className={panel}><h2 className="text-base font-extrabold">Create a package</h2><form onSubmit={createPackage} className="mt-4 space-y-3">
        <label className="block text-xs font-bold text-[#514840]">Package name<input required maxLength={100} value={form.name} onChange={(e)=>setForm((v)=>({...v,name:e.target.value}))} className={field} placeholder="e.g. 50 extra slots"/></label>
        <label className="block text-xs font-bold text-[#514840]">Description<textarea value={form.description} onChange={(e)=>setForm((v)=>({...v,description:e.target.value}))} className="mt-1 min-h-20 w-full rounded-xl border border-[#EAE6DF] p-3 text-sm outline-none focus:border-[#FF5A36]" placeholder="Optional package details"/></label>
        <div className="grid grid-cols-2 gap-3"><label className="block text-xs font-bold text-[#514840]">Number of slots<input required type="number" min="1" max="10000" step="1" value={form.slotCount} onChange={(e)=>setForm((v)=>({...v,slotCount:e.target.value}))} className={field}/></label><label className="block text-xs font-bold text-[#514840]">Price (₦)<input required type="number" min="1" step="1" value={form.price} onChange={(e)=>setForm((v)=>({...v,price:e.target.value}))} className={field}/></label></div>
        <label className="block text-xs font-bold text-[#514840]">Display order<input type="number" min="0" step="1" value={form.sortOrder} onChange={(e)=>setForm((v)=>({...v,sortOrder:e.target.value}))} className={field}/></label>
        <button disabled={saving} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#FF5A36] px-4 text-sm font-bold text-white disabled:opacity-60"><Plus className="h-4 w-4"/>{saving ? "Creating…" : "Create package"}</button>
      </form></section>
      <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-base font-extrabold text-[#2E241F]">Packages</h2><span className="text-xs text-[#756B61]">{payload?.packages.length ?? 0} total</span></div>
        {loading ? <div className={`${panel} flex min-h-28 items-center justify-center gap-2 text-sm text-[#756B61]`}><Loader2 className="h-4 w-4 animate-spin"/>Loading packages…</div> : !payload?.packages.length ? <div className={`${panel} text-sm text-[#756B61]`}>No product slot packages have been created.</div> : payload.packages.map((item)=><article key={item.id} className={panel}><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-extrabold text-[#2E241F]">{item.name}</h3><p className="mt-1 text-xs text-[#756B61]">{item.description || "No description"}</p><p className="mt-2 text-sm font-bold text-[#9F2D18]">{formatMoney(item.price,item.currency)} · {item.slotCount.toLocaleString()} slots</p><p className="mt-1 text-[11px] text-[#756B61]">{item._count?.purchases ?? 0} purchase records · Display order {item.sortOrder}</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setEditing({id:item.id,name:item.name,description:item.description??"",slotCount:String(item.slotCount),price:String(item.price),sortOrder:String(item.sortOrder)})} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#EAE6DF] px-3 text-xs font-bold">Edit</button><button type="button" onClick={()=>void togglePackage(item)} className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-bold ${item.isActive?"bg-[#EEF9F2] text-[#287A4B]":"bg-[#F3EFE9] text-[#756B61]"}`}>{item.isActive?<ToggleRight className="h-4 w-4"/>:<ToggleLeft className="h-4 w-4"/>}{item.isActive?"Active":"Inactive"}</button></div></div>{editing?.id===item.id&&<div className="mt-4 grid gap-3 border-t border-[#EAE6DF] pt-4 sm:grid-cols-2"><label className="text-xs font-bold">Package name<input className={field} value={editing.name} onChange={(e)=>setEditing((v)=>v?({...v,name:e.target.value}):v)}/></label><label className="text-xs font-bold">Description<input className={field} value={editing.description} onChange={(e)=>setEditing((v)=>v?({...v,description:e.target.value}):v)}/></label><label className="text-xs font-bold">Slots<input type="number" min="1" max="10000" className={field} value={editing.slotCount} onChange={(e)=>setEditing((v)=>v?({...v,slotCount:e.target.value}):v)}/></label><label className="text-xs font-bold">Price (₦)<input type="number" min="1" className={field} value={editing.price} onChange={(e)=>setEditing((v)=>v?({...v,price:e.target.value}):v)}/></label><label className="text-xs font-bold">Display order<input type="number" min="0" className={field} value={editing.sortOrder} onChange={(e)=>setEditing((v)=>v?({...v,sortOrder:e.target.value}):v)}/></label><div className="flex items-end gap-2"><button type="button" onClick={()=>void savePackage()} className="min-h-11 rounded-xl bg-[#FF5A36] px-4 text-xs font-bold text-white">Save changes</button><button type="button" onClick={()=>setEditing(null)} className="min-h-11 rounded-xl border border-[#EAE6DF] px-4 text-xs font-bold">Cancel</button></div></div>}</article>)}
      </section>
    </div>
    <section className={`${panel} mt-5`}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-extrabold">Recent slot purchases</h2><span className="text-xs text-[#756B61]">Latest 100 records</span></div>{loading ? <p className="mt-4 text-sm text-[#756B61]">Loading…</p> : !payload?.purchases.length ? <p className="mt-4 text-sm text-[#756B61]">No purchases recorded yet.</p> : <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead><tr className="border-b border-[#EAE6DF] text-[#756B61]"><th className="py-3 pr-3">Seller</th><th className="py-3 pr-3">Package</th><th className="py-3 pr-3">Amount</th><th className="py-3 pr-3">Status</th><th className="py-3 pr-3">Reference</th><th className="py-3">Created</th></tr></thead><tbody>{payload.purchases.map((item)=><tr key={item.id} className="border-b border-[#F1ECE7]"><td className="py-3 pr-3"><strong>{item.seller.name || "Seller"}</strong><br/><span className="text-[#8A8178]">{item.seller.email || item.seller.id}</span></td><td className="py-3 pr-3">{item.packageName}<br/><span className="text-[#8A8178]">{item.slotCount} slots</span></td><td className="py-3 pr-3 font-bold">{formatMoney(item.amount,item.currency)}</td><td className="py-3 pr-3">{item.status}</td><td className="py-3 pr-3 font-mono">{item.providerReference}</td><td className="py-3">{new Date(item.createdAt).toLocaleString("en-NG")}</td></tr>)}</tbody></table></div>}</section>
  </main>;
}
