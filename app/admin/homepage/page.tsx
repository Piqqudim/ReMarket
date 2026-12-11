"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { CalendarClock, Eye, EyeOff, Loader2, Megaphone, Plus, RefreshCw, Rows3 } from "lucide-react";

type ProductOption = { id: string; name: string; price: number | null; business: { name: string } };
type CategoryOption = { id: string; name: string };
type BusinessOption = { id: string; name: string };
type CampaignOption = { id: string; name: string; status: string };
type Campaign = { id: string; name: string; description: string | null; bannerImageUrl: string | null; status: string; isPublished: boolean; startsAt: string; endsAt: string; products?: { productId: string }[]; _count?: { products: number; homepageSections: number } };
type Section = { id: string; title: string; description: string | null; type: string; isActive: boolean; sortOrder: number; productLimit: number; minPrice: number | null; maxPrice: number | null; startsAt: string | null; endsAt: string | null; category: CategoryOption | null; business: BusinessOption | null; campaign: CampaignOption | null; products?: { productId: string }[]; _count?: { products: number } };
type Data = { campaigns: Campaign[]; products: ProductOption[]; sections: Section[]; categories: CategoryOption[]; businesses: BusinessOption[] };
const panel = "rounded-2xl border border-[#EAE6DF] bg-white p-4 sm:p-5";
const input = "mt-1 h-11 w-full rounded-xl border border-[#EAE6DF] bg-white px-3 text-sm outline-none focus:border-[#FF5A36] focus:ring-2 focus:ring-[#FF5A36]/15";
const sectionTypes = ["RECENT_PRODUCTS","PRICE_BELOW","PRICE_RANGE","DISCOUNTED","CATEGORY","POPULAR","FEATURED","SELLER","CAMPAIGN","CUSTOM"];
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function selectedIds(event: ChangeEvent<HTMLSelectElement>) { return Array.from(event.target.selectedOptions).map((option) => option.value).filter(Boolean); }
function lagosDateTime(daysFromNow: number) {
  const d = new Date(Date.now() + daysFromNow * 86400000);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}`;
}
function lagosDateTimeToIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Enter a valid Lagos date and time.");
  const [, year, month, day, hour, minute] = match;
  // Lagos uses UTC+1; persist a UTC instant so server scheduling is timezone-safe.
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour) - 1, Number(minute))).toISOString();
}
function displayLagosTime(value: string) { return new Date(value).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }); }
function toLagosInputDateTime(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
}

export default function AdminHomepageManagementPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [savingSection, setSavingSection] = useState(false);
  const [campaignEditingId, setCampaignEditingId] = useState<string | null>(null);
  const [sectionEditingId, setSectionEditingId] = useState<string | null>(null);
  const [sectionEditingActive, setSectionEditingActive] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [campaignForm, setCampaignForm] = useState({ name: "", description: "", bannerImageUrl: "", startsAt: lagosDateTime(0), endsAt: lagosDateTime(7), productIds: [] as string[], isPublished: false });
  const [sectionForm, setSectionForm] = useState({ title: "", description: "", type: "RECENT_PRODUCTS", minPrice: "", maxPrice: "", productLimit: "12", sortOrder: "0", startsAt: "", endsAt: "", categoryId: "", businessId: "", campaignId: "", productIds: [] as string[] });
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [campaignResponse, sectionResponse] = await Promise.all([fetch("/api/admin/homepage/campaigns",{cache:"no-store"}),fetch("/api/admin/homepage/sections",{cache:"no-store"})]);
      const [campaignData, sectionData] = await Promise.all([campaignResponse.json().catch(()=>null),sectionResponse.json().catch(()=>null)]);
      if (!campaignResponse.ok || !record(campaignData) || !Array.isArray(campaignData.campaigns) || !Array.isArray(campaignData.products)) throw new Error(record(campaignData)&&typeof campaignData.error==="string"?campaignData.error:"Unable to load campaigns.");
      if (!sectionResponse.ok || !record(sectionData) || !Array.isArray(sectionData.sections)) throw new Error(record(sectionData)&&typeof sectionData.error==="string"?sectionData.error:"Unable to load homepage sections.");
      setData({ campaigns: campaignData.campaigns as Campaign[], products: campaignData.products as ProductOption[], sections: sectionData.sections as Section[], categories: (sectionData.categories as CategoryOption[])??[], businesses: (sectionData.businesses as BusinessOption[])??[] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load homepage settings."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function createCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSavingCampaign(true); setError(""); setNotice("");
    try {
      const editingId = campaignEditingId;
      const editing = editingId !== null;
      const response = await fetch(editing ? `/api/admin/homepage/campaigns/${encodeURIComponent(editingId ?? "")}` : "/api/admin/homepage/campaigns",{method:editing?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...campaignForm,startsAt:lagosDateTimeToIso(campaignForm.startsAt),endsAt:lagosDateTimeToIso(campaignForm.endsAt),isPublished:editing?campaignForm.isPublished:false})});
      const result: unknown = await response.json().catch(()=>null);
      if (!response.ok) throw new Error(record(result)&&typeof result.error==="string"?result.error:"Unable to save campaign.");
      setCampaignEditingId(null); setCampaignForm({name:"",description:"",bannerImageUrl:"",startsAt:lagosDateTime(0),endsAt:lagosDateTime(7),productIds:[],isPublished:false}); setNotice(editing?"Campaign updated.":"Campaign saved as a draft. Publish it when it is ready."); await load();
    } catch (cause) { setError(cause instanceof Error?cause.message:"Unable to create campaign."); }
    finally { setSavingCampaign(false); }
  }

  async function createSection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSavingSection(true); setError(""); setNotice("");
    try {
      const editingId = sectionEditingId;
      const editing = editingId !== null;
      const response = await fetch(editing ? `/api/admin/homepage/sections/${encodeURIComponent(editingId ?? "")}` : "/api/admin/homepage/sections",{method:editing?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...sectionForm,startsAt:sectionForm.startsAt?lagosDateTimeToIso(sectionForm.startsAt):null,endsAt:sectionForm.endsAt?lagosDateTimeToIso(sectionForm.endsAt):null,isActive:editing?sectionEditingActive:true})});
      const result: unknown = await response.json().catch(()=>null);
      if (!response.ok) throw new Error(record(result)&&typeof result.error==="string"?result.error:"Unable to save homepage section.");
      setSectionEditingId(null); setSectionForm({title:"",description:"",type:"RECENT_PRODUCTS",minPrice:"",maxPrice:"",productLimit:"12",sortOrder:"0",startsAt:"",endsAt:"",categoryId:"",businessId:"",campaignId:"",productIds:[]}); setNotice(editing?"Homepage section updated.":"Homepage section created."); await load();
    } catch (cause) { setError(cause instanceof Error?cause.message:"Unable to create homepage section."); }
    finally { setSavingSection(false); }
  }

  async function updateCampaign(item: Campaign, changes: Record<string, unknown>) {
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/homepage/campaigns/${encodeURIComponent(item.id)}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(changes)});
      const result: unknown = await response.json().catch(()=>null);
      if (!response.ok) throw new Error(record(result)&&typeof result.error==="string"?result.error:"Unable to update campaign.");
      setNotice("Campaign updated."); await load();
    } catch (cause) { setError(cause instanceof Error?cause.message:"Unable to update campaign."); }
  }
  async function updateSection(item: Section, changes: Record<string, unknown>) {
    setError(""); setNotice("");
    try {
      const response = await fetch(`/api/admin/homepage/sections/${encodeURIComponent(item.id)}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(changes)});
      const result: unknown = await response.json().catch(()=>null);
      if (!response.ok) throw new Error(record(result)&&typeof result.error==="string"?result.error:"Unable to update homepage section.");
      setNotice("Homepage section updated."); await load();
    } catch (cause) { setError(cause instanceof Error?cause.message:"Unable to update homepage section."); }
  }
  function editCampaign(item: Campaign) {
    setCampaignEditingId(item.id);
    setCampaignForm({ name:item.name, description:item.description??"", bannerImageUrl:item.bannerImageUrl??"", startsAt:toLagosInputDateTime(item.startsAt), endsAt:toLagosInputDateTime(item.endsAt), productIds:item.products?.map((product)=>product.productId)??[], isPublished:item.isPublished && item.status !== "DISABLED" });
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function editSection(item: Section) {
    setSectionEditingId(item.id);
    setSectionEditingActive(item.isActive);
    setSectionForm({ title:item.title, description:item.description??"", type:item.type, minPrice:item.minPrice===null?"":String(item.minPrice), maxPrice:item.maxPrice===null?"":String(item.maxPrice), productLimit:String(item.productLimit), sortOrder:String(item.sortOrder), startsAt:item.startsAt?toLagosInputDateTime(item.startsAt):"", endsAt:item.endsAt?toLagosInputDateTime(item.endsAt):"", categoryId:item.category?.id??"", businessId:item.business?.id??"", campaignId:item.campaign?.id??"", productIds:item.products?.map((product)=>product.productId)??[] });
    window.scrollTo({top:0,behavior:"smooth"});
  }

  return <main className="mx-auto max-w-7xl p-4 sm:p-6">
    <header className={`${panel} flex flex-wrap items-start justify-between gap-3`}><div><p className="text-xs font-bold uppercase tracking-[0.12em] text-[#FF5A36]">Merchandising</p><h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-[#2E241F]"><Megaphone className="h-6 w-6 text-[#9F2D18]"/>Homepage and Campaign Management</h1><p className="mt-1 max-w-3xl text-sm text-[#756B61]">Schedule campaigns and configure product sections. Campaigns do not silently change seller prices; discounts remain based on seller-authorized product prices.</p></div><div className="flex flex-wrap gap-2"><a href="/" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#EAE6DF] px-3 text-xs font-bold">View live homepage</a><button type="button" onClick={()=>void load()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#EAE6DF] px-3 text-xs font-bold"><RefreshCw className="h-4 w-4"/>Refresh</button></div></header>
    {error&&<p role="alert" className="mt-4 rounded-xl bg-[#FFF0ED] p-3 text-sm text-[#9F2D18]">{error}</p>}{notice&&<p role="status" className="mt-4 rounded-xl bg-[#EEF9F2] p-3 text-sm text-[#287A4B]">{notice}</p>}
    <section className="mt-5 grid gap-5 lg:grid-cols-2">
      <div className={panel}><h2 className="flex items-center gap-2 text-base font-extrabold"><CalendarClock className="h-5 w-5 text-[#9F2D18]"/>{campaignEditingId?"Edit campaign":"Create a campaign"}</h2><form onSubmit={createCampaign} className="mt-4 space-y-3">
        <label className="block text-xs font-bold text-[#514840]">Campaign name<input required maxLength={120} className={input} value={campaignForm.name} onChange={(e)=>setCampaignForm((v)=>({...v,name:e.target.value}))} placeholder="e.g. December Sales"/></label>
        <label className="block text-xs font-bold text-[#514840]">Description<textarea className="mt-1 min-h-16 w-full rounded-xl border border-[#EAE6DF] p-3 text-sm" value={campaignForm.description} onChange={(e)=>setCampaignForm((v)=>({...v,description:e.target.value}))}/></label>
        <label className="block text-xs font-bold text-[#514840]">Banner image URL (HTTPS)<input className={input} value={campaignForm.bannerImageUrl} onChange={(e)=>setCampaignForm((v)=>({...v,bannerImageUrl:e.target.value}))} placeholder="https://…"/></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-bold text-[#514840]">Starts at (Lagos local time)<input required type="datetime-local" className={input} value={campaignForm.startsAt} onChange={(e)=>setCampaignForm((v)=>({...v,startsAt:e.target.value}))}/></label><label className="block text-xs font-bold text-[#514840]">Ends at (Lagos local time)<input required type="datetime-local" className={input} value={campaignForm.endsAt} onChange={(e)=>setCampaignForm((v)=>({...v,endsAt:e.target.value}))}/></label></div>
        <label className="block text-xs font-bold text-[#514840]">Select products <span className="font-normal text-[#8A8178]">(hold Ctrl/Cmd to select multiple)</span><select multiple size={5} className="mt-1 w-full rounded-xl border border-[#EAE6DF] bg-white p-2 text-xs" value={campaignForm.productIds} onChange={(e)=>setCampaignForm((v)=>({...v,productIds:selectedIds(e)}))}>{data?.products.map((p)=><option key={p.id} value={p.id}>{p.name} · {p.business.name}</option>)}</select></label>
        {campaignEditingId && <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={campaignForm.isPublished} onChange={(e)=>setCampaignForm((v)=>({...v,isPublished:e.target.checked}))}/> Publish this campaign when its schedule is active</label>}
        <button disabled={savingCampaign||loading} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#FF5A36] px-4 text-sm font-bold text-white disabled:opacity-60"><Plus className="h-4 w-4"/>{savingCampaign?(campaignEditingId?"Updating…":"Saving…"):(campaignEditingId?"Save campaign changes":"Save campaign draft")}</button>
        {campaignEditingId && <button type="button" onClick={()=>{setCampaignEditingId(null);setCampaignForm({name:"",description:"",bannerImageUrl:"",startsAt:lagosDateTime(0),endsAt:lagosDateTime(7),productIds:[],isPublished:false});}} className="min-h-10 w-full rounded-xl border border-[#EAE6DF] px-4 text-xs font-bold">Cancel editing</button>}
      </form></div>
      <div className={panel}><h2 className="flex items-center gap-2 text-base font-extrabold"><Rows3 className="h-5 w-5 text-[#9F2D18]"/>{sectionEditingId?"Edit homepage section":"Create homepage section"}</h2><form onSubmit={createSection} className="mt-4 space-y-3">
        <label className="block text-xs font-bold text-[#514840]">Section title<input required maxLength={120} className={input} value={sectionForm.title} onChange={(e)=>setSectionForm((v)=>({...v,title:e.target.value}))} placeholder="e.g. Shoes below ₦20,000"/></label>
        <label className="block text-xs font-bold text-[#514840]">Description<input className={input} value={sectionForm.description} onChange={(e)=>setSectionForm((v)=>({...v,description:e.target.value}))}/></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-bold text-[#514840]">Section type<select className={input} value={sectionForm.type} onChange={(e)=>setSectionForm((v)=>({...v,type:e.target.value}))}>{sectionTypes.map((t)=><option key={t} value={t}>{t.replaceAll("_"," ")}</option>)}</select></label><label className="block text-xs font-bold text-[#514840]">Products to show<input type="number" min="1" max="48" className={input} value={sectionForm.productLimit} onChange={(e)=>setSectionForm((v)=>({...v,productLimit:e.target.value}))}/></label></div>
        <div className="grid gap-3 sm:grid-cols-3"><label className="block text-xs font-bold text-[#514840]">Minimum price (₦)<input type="number" min="0" className={input} value={sectionForm.minPrice} onChange={(e)=>setSectionForm((v)=>({...v,minPrice:e.target.value}))}/></label><label className="block text-xs font-bold text-[#514840]">Maximum price (₦)<input type="number" min="0" className={input} value={sectionForm.maxPrice} onChange={(e)=>setSectionForm((v)=>({...v,maxPrice:e.target.value}))}/></label><label className="block text-xs font-bold text-[#514840]">Display order<input type="number" min="0" step="1" className={input} value={sectionForm.sortOrder} onChange={(e)=>setSectionForm((v)=>({...v,sortOrder:e.target.value}))}/></label></div>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-bold text-[#514840]">Category<select className={input} value={sectionForm.categoryId} onChange={(e)=>setSectionForm((v)=>({...v,categoryId:e.target.value}))}><option value="">Any category</option>{data?.categories.map((c)=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className="block text-xs font-bold text-[#514840]">Seller/business<select className={input} value={sectionForm.businessId} onChange={(e)=>setSectionForm((v)=>({...v,businessId:e.target.value}))}><option value="">Any business</option>{data?.businesses.map((b)=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>
        <label className="block text-xs font-bold text-[#514840]">Campaign association<select className={input} value={sectionForm.campaignId} onChange={(e)=>setSectionForm((v)=>({...v,campaignId:e.target.value}))}><option value="">No campaign</option>{data?.campaigns.map((c)=><option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}</select></label>
        <label className="block text-xs font-bold text-[#514840]">Manually selected products <span className="font-normal text-[#8A8178]">(for Featured / Custom / Campaign sections)</span><select multiple size={4} className="mt-1 w-full rounded-xl border border-[#EAE6DF] bg-white p-2 text-xs" value={sectionForm.productIds} onChange={(e)=>setSectionForm((v)=>({...v,productIds:selectedIds(e)}))}>{data?.products.map((p)=><option key={p.id} value={p.id}>{p.name} · {p.business.name}</option>)}</select></label>
        <div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-bold text-[#514840]">Starts at (optional)<input type="datetime-local" className={input} value={sectionForm.startsAt} onChange={(e)=>setSectionForm((v)=>({...v,startsAt:e.target.value}))}/></label><label className="block text-xs font-bold text-[#514840]">Ends at (optional)<input type="datetime-local" className={input} value={sectionForm.endsAt} onChange={(e)=>setSectionForm((v)=>({...v,endsAt:e.target.value}))}/></label></div>
        <button disabled={savingSection||loading} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#FF5A36] px-4 text-sm font-bold text-white disabled:opacity-60"><Plus className="h-4 w-4"/>{savingSection?(sectionEditingId?"Updating…":"Saving…"):(sectionEditingId?"Save section changes":"Create homepage section")}</button>
        {sectionEditingId && <button type="button" onClick={()=>{setSectionEditingId(null);setSectionEditingActive(true);setSectionForm({title:"",description:"",type:"RECENT_PRODUCTS",minPrice:"",maxPrice:"",productLimit:"12",sortOrder:"0",startsAt:"",endsAt:"",categoryId:"",businessId:"",campaignId:"",productIds:[]});}} className="min-h-10 w-full rounded-xl border border-[#EAE6DF] px-4 text-xs font-bold">Cancel editing</button>}
      </form></div>
    </section>
    <section className="mt-7"><h2 className="mb-3 text-lg font-extrabold">Campaigns</h2>{loading?<div className={`${panel} flex items-center gap-2 text-sm text-[#756B61]`}><Loader2 className="h-4 w-4 animate-spin"/>Loading…</div>:!data?.campaigns.length?<div className={panel}>No campaigns have been created.</div>:<div className="grid gap-3 md:grid-cols-2">{data.campaigns.map((item)=><article key={item.id} className={panel}><div className="flex items-start justify-between gap-3"><div><h3 className="font-extrabold">{item.name}</h3><p className="mt-1 text-xs text-[#756B61]">{displayLagosTime(item.startsAt)} – {displayLagosTime(item.endsAt)}</p><p className="mt-1 text-xs text-[#756B61]">{item._count?.products??0} products · {item._count?.homepageSections??0} homepage sections</p></div><span className="rounded-full bg-[#F3EFE9] px-3 py-1 text-[10px] font-extrabold">{item.status}</span></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>editCampaign(item)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#EAE6DF] px-3 text-xs font-bold">Edit</button><button type="button" onClick={()=>void updateCampaign(item,{isPublished:!item.isPublished})} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#EAE6DF] px-3 text-xs font-bold">{item.isPublished?<EyeOff className="h-3.5 w-3.5"/>:<Eye className="h-3.5 w-3.5"/>}{item.isPublished?"Unpublish":"Publish"}</button><button type="button" onClick={()=>void updateCampaign(item,item.status==="DISABLED"?{isPublished:true}:{status:"DISABLED"})} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#EAE6DF] px-3 text-xs font-bold">{item.status==="DISABLED"?"Enable":"Disable"}</button></div></article>)}</div>}</section>
    <section className="mt-7"><h2 className="mb-3 text-lg font-extrabold">Homepage sections</h2>{loading?<div className={panel}>Loading…</div>:!data?.sections.length?<div className={panel}>No homepage sections have been configured.</div>:<div className="grid gap-3 md:grid-cols-2">{data.sections.map((item)=><article key={item.id} className={panel}><div className="flex items-start justify-between gap-3"><div><h3 className="font-extrabold">{item.title}</h3><p className="mt-1 text-xs text-[#756B61]">{item.type.replaceAll("_"," ")} · {item._count?.products??0} manually selected products</p><p className="mt-1 text-xs text-[#756B61]">{item.category?.name??"Any category"} · {item.business?.name??"Any seller"}{item.campaign?` · ${item.campaign.name}`:""}</p></div><span className="rounded-full bg-[#F3EFE9] px-3 py-1 text-[10px] font-extrabold">{item.isActive?"ACTIVE":"DISABLED"}</span></div><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>editSection(item)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#EAE6DF] px-3 text-xs font-bold">Edit</button><button type="button" onClick={()=>void updateSection(item,{isActive:!item.isActive})} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#EAE6DF] px-3 text-xs font-bold">{item.isActive?<EyeOff className="h-3.5 w-3.5"/>:<Eye className="h-3.5 w-3.5"/>}{item.isActive?"Disable section":"Enable section"}</button></div></article>)}</div>}</section>
    <p className="mt-5 text-xs leading-5 text-[#756B61]">Scheduling uses Africa/Lagos local time and stores timestamps in UTC. Popular product sections currently use recent-product ordering because this codebase does not yet expose product-level popularity metrics. Campaign inclusion does not change any seller's price.</p>
  </main>;
}
