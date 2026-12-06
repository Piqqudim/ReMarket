"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, MessageCircle, Pencil, Phone, Plus, Save, ShieldCheck, Trash2, X } from "lucide-react";

type Contact = {
  id: string;
  label: string;
  phone: string;
  whatsappEnabled: boolean;
  isActive: boolean;
  sortOrder: number;
};

const ENDPOINT = "/api/admin/public-contacts";
const inputClass = "mt-1.5 w-full min-w-0 rounded-xl border border-[#E5DDD5] bg-white px-3 py-2.5 text-sm text-[#17202A] outline-none focus:border-[#FF8B6C] focus:ring-4 focus:ring-[#FF5A36]/10 disabled:bg-[#F4F0EB]";

function whatsappHref(phone: string) {
  return `https://wa.me/${phone.replace(/\D/g, "")}`;
}

export default function AdminPublicContactsManager() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [label, setLabel] = useState("Main ReMarket contact");
  const [phone, setPhone] = useState("");
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadContacts = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(ENDPOINT, { cache: "no-store" });
      const data = await response.json() as { contacts?: Contact[]; error?: string };
      if (!response.ok) throw new Error(data.error || "Unable to load global public contacts.");
      setContacts(Array.isArray(data.contacts) ? data.contacts : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load global public contacts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadContacts(); }, [loadContacts]);

  function resetEditor() {
    setEditingId(null);
    setLabel("Main ReMarket contact");
    setPhone("");
    setWhatsappEnabled(false);
  }

  function startEdit(contact: Contact) {
    setEditingId(contact.id);
    setLabel(contact.label);
    setPhone(contact.phone);
    setWhatsappEnabled(contact.whatsappEnabled);
    setError("");
    setNotice("");
  }

  async function saveContact() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(ENDPOINT, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingId ? { id: editingId } : {}),
          label,
          phone,
          whatsappEnabled,
          ...(!editingId ? { sortOrder: contacts.length } : {}),
        }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Unable to save contact.");
      await loadContacts();
      setNotice(editingId ? "Global contact updated. The change applies to every business." : "Global contact added. It now applies to every business.");
      resetEditor();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save contact.");
    } finally {
      setSaving(false);
    }
  }

  async function setActive(contact: Contact, isActive: boolean) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = isActive
        ? await fetch(ENDPOINT, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: contact.id, isActive: true }) })
        : await fetch(`${ENDPOINT}?contactId=${encodeURIComponent(contact.id)}`, { method: "DELETE" });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Unable to update contact visibility.");
      await loadContacts();
      setNotice(isActive ? "This number is visible on every business page." : "This number has been hidden from every business page.");
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Unable to update contact visibility.");
    } finally {
      setSaving(false);
    }
  }

  const activeContacts = contacts.filter((contact) => contact.isActive);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#B05A43]">Marketplace configuration</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-[#17202A] sm:text-3xl">Global public contact numbers</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#786E65]">Manage ReMarket's public contact numbers in one place. Every active business storefront and product detail page displays the same active numbers. Sellers cannot change them.</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-[#EAF6EF] px-3 py-2 text-xs font-bold text-[#287A4B]"><ShieldCheck className="h-4 w-4" /> Admin controlled</span>
      </div>

      <div className="mb-5 rounded-2xl border border-[#FFD7C9] bg-[#FFF4EF] p-4 text-sm leading-6 text-[#754332]">
        <strong className="text-[#9F2D18]">One shared contact list.</strong> Adding, editing or deactivating a number here updates the contact section across all businesses. It does not change seller account, order fulfilment or delivery contact information.
      </div>

      {error && <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-800">{notice}</p>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="rounded-3xl border border-[#E6DDD3] bg-white p-4 shadow-[0_12px_40px_rgba(44,35,27,0.04)] sm:p-6">
          <h2 className="text-base font-extrabold text-[#342B25]">{editingId ? "Edit global number" : "Add a global number"}</h2>
          <p className="mt-1 text-xs leading-5 text-[#887D73]">This number will be shown on every active public business page and relevant product detail.</p>
          <div className="mt-4 space-y-4">
            <label className="block text-xs font-semibold text-[#51483F]">Display label<input className={inputClass} value={label} maxLength={80} onChange={(event) => setLabel(event.target.value)} placeholder="e.g. ReMarket support" disabled={saving} /></label>
            <label className="block text-xs font-semibold text-[#51483F]">Phone number<input className={inputClass} value={phone} maxLength={50} onChange={(event) => setPhone(event.target.value)} placeholder="08012345678 or +2348012345678" type="tel" autoComplete="tel" disabled={saving} /></label>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E8DFD5] bg-[#FFFEFC] p-3 text-xs text-[#51483F]">
              <input className="mt-0.5 h-4 w-4 accent-[#FF5A36]" type="checkbox" checked={whatsappEnabled} onChange={(event) => setWhatsappEnabled(event.target.checked)} disabled={saving} />
              <span><strong className="block text-[#342B25]">Enable WhatsApp for this number</strong><span className="mt-0.5 block leading-5 text-[#887D73]">Allows buyers to contact this administrator-approved ReMarket number through WhatsApp.</span></span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void saveContact()} disabled={saving || !label.trim() || !phone.trim()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#FF5A36] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#E94F2D] disabled:cursor-not-allowed disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editingId ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{saving ? "Saving…" : editingId ? "Save changes" : "Add number to all businesses"}</button>
              {editingId && <button type="button" onClick={resetEditor} disabled={saving} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E5DDD5] bg-white px-4 py-2.5 text-xs font-bold text-[#655B52]"><X className="h-4 w-4" />Cancel</button>}
            </div>
          </div>
        </section>

        <section className="rounded-3xl border border-[#E6DDD3] bg-white p-4 shadow-[0_12px_40px_rgba(44,35,27,0.04)] sm:p-6">
          <div className="flex items-center justify-between gap-2"><div><h2 className="text-base font-extrabold text-[#342B25]">Buyer-facing preview</h2><p className="mt-1 text-xs text-[#887D73]">Shared across every business storefront and product page.</p></div><span className="rounded-full bg-[#EAF6EF] px-3 py-1.5 text-[10px] font-bold text-[#287A4B]">{activeContacts.length} active</span></div>
          {activeContacts.length ? <div className="mt-4 space-y-2">{activeContacts.map((contact) => <div key={contact.id} className="rounded-xl border border-[#E8DFD5] bg-[#FFFEFC] p-3"><p className="text-xs font-bold text-[#342B25]">{contact.label}</p><p className="mt-1 text-sm font-semibold text-[#17202A]">{contact.phone}</p><div className="mt-2 flex flex-wrap gap-2"><a href={`tel:${contact.phone}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#FFF0E8] px-3 text-[11px] font-bold text-[#9F2D18]"><Phone className="h-3.5 w-3.5" />Call</a>{contact.whatsappEnabled && <a href={whatsappHref(contact.phone)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#EAF6EF] px-3 text-[11px] font-bold text-[#287A4B]"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>}</div></div>)}</div> : <p className="mt-4 rounded-xl border border-dashed border-[#DED5CB] bg-[#FCFAF7] px-3 py-8 text-center text-xs text-[#887D73]">No active public numbers. Buyers will not see seller-submitted contacts.</p>}
        </section>
      </div>

      <section className="mt-5 rounded-3xl border border-[#E6DDD3] bg-white p-4 shadow-[0_12px_40px_rgba(44,35,27,0.04)] sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3"><div><h2 className="text-sm font-extrabold text-[#342B25]">Managed contact records</h2><p className="mt-1 text-xs text-[#887D73]">Deactivated numbers remain saved for future reactivation.</p></div><button type="button" onClick={() => void loadContacts()} disabled={loading || saving} className="min-h-9 rounded-lg px-3 text-xs font-bold text-[#9F2D18] hover:bg-[#FFF0E8] disabled:opacity-50">Refresh</button></div>
        {loading ? <div className="flex items-center gap-2 py-6 text-xs text-[#887D73]"><Loader2 className="h-4 w-4 animate-spin" />Loading contact numbers…</div> : contacts.length ? <div className="space-y-2">{contacts.map((contact) => <div key={contact.id} className="flex flex-col gap-3 rounded-xl border border-[#E8DFD5] bg-[#FFFEFC] p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-extrabold text-[#342B25]">{contact.label}</p><span className={`rounded-full px-2 py-1 text-[9px] font-bold ${contact.isActive ? "bg-[#EAF6EF] text-[#287A4B]" : "bg-[#F2EEE9] text-[#82776D]"}`}>{contact.isActive ? "Visible on all businesses" : "Inactive everywhere"}</span>{contact.whatsappEnabled && <span className="rounded-full bg-[#EAF6EF] px-2 py-1 text-[9px] font-bold text-[#287A4B]">WhatsApp enabled</span>}</div><p className="mt-1 text-xs text-[#62584F]">{contact.phone}</p></div><div className="flex shrink-0 flex-wrap gap-2"><button type="button" onClick={() => startEdit(contact)} disabled={saving} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E5DDD5] px-3 text-[11px] font-bold text-[#655B52] disabled:opacity-50"><Pencil className="h-3.5 w-3.5" />Edit</button>{contact.isActive ? <button type="button" onClick={() => void setActive(contact, false)} disabled={saving} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#F0C4BA] bg-[#FFF4F1] px-3 text-[11px] font-bold text-[#9F2D18] disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />Deactivate all</button> : <button type="button" onClick={() => void setActive(contact, true)} disabled={saving} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#CBE6D4] bg-[#F0FAF3] px-3 text-[11px] font-bold text-[#287A4B] disabled:opacity-50"><Check className="h-3.5 w-3.5" />Activate all</button>}</div></div>)}</div> : <p className="rounded-xl border border-dashed border-[#DED5CB] bg-[#FCFAF7] px-3 py-7 text-center text-xs text-[#887D73]">No global contact numbers have been configured yet.</p>}
      </section>
    </div>
  );
}
