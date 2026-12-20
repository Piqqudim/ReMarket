"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LoaderCircle, ShieldAlert } from "lucide-react";

type AdminDispute = {
  id: string;
  reason: string;
  details: string;
  status: string;
  sellerResponse: string | null;
  resolutionNote: string | null;
  createdAt: string;
  buyer: { name: string | null; email: string };
  sellerOrder: {
    id: string;
    sellerOrderCode: string;
    orderId: string;
    status: string;
    subtotal: number;
    business: { id: string; name: string };
    order: { orderCode: string; totalAmount: number };
  };
};

const FILTERS = ["ESCALATED", "OPEN", "SELLER_RESPONDED", "RESOLVED_BUYER", "RESOLVED_SELLER", "CANCELLED", ""] as const;
const naira = (value: number) => `₦${value.toLocaleString("en-NG")}`;

export default function AdminDisputesPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("ESCALATED");
  const [items, setItems] = useState<AdminDispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/disputes${filter ? `?status=${filter}` : ""}`, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { disputes?: AdminDispute[]; error?: string } | null;
      setItems(response.ok ? payload?.disputes ?? [] : []);
      if (!response.ok) setMessage(payload?.error ?? "Unable to load disputes.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve(id: string, decision: "BUYER" | "SELLER") {
    const note = (notes[id] ?? "").trim();
    if (note.length < 5) {
      setMessage("Add a resolution note first (at least 5 characters).");
      return;
    }
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/disputes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Unable to resolve.");
      setMessage(decision === "BUYER" ? "Resolved for buyer. Refund the payment in the Paystack dashboard." : "Resolved for seller. Delivered orders were confirmed and payout queued.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to resolve.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <ShieldAlert className="h-6 w-6 text-[#9F2D18]" aria-hidden="true" />
        <div>
          <h1 className="text-lg font-black text-[#17202A]">Buyer disputes</h1>
          <p className="text-xs text-[#786E65]">Open reports hold the seller payout. Resolve escalated reports first.</p>
        </div>
      </header>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button key={item || "all"} type="button" onClick={() => setFilter(item)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${filter === item ? "bg-[#17202A] text-white" : "bg-white text-[#5E554E] ring-1 ring-[#E6DDD3]"}`}>
            {item ? item.replace(/_/g, " ").toLowerCase() : "all"}
          </button>
        ))}
      </div>
      {message && <p role="status" className="rounded-lg bg-[#FFF8EA] p-3 text-xs font-semibold text-[#8A5A00]">{message}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-xs text-[#786E65]"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-sm text-[#786E65] ring-1 ring-[#E6DDD3]">No disputes in this view.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const closed = ["RESOLVED_BUYER", "RESOLVED_SELLER", "CANCELLED"].includes(item.status);
            return (
              <li key={item.id} className="rounded-2xl bg-white p-4 ring-1 ring-[#E6DDD3]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-black text-[#17202A]">
                    {item.sellerOrder.sellerOrderCode} · {item.reason.replace(/_/g, " ").toLowerCase()}
                  </p>
                  <span className="rounded-full bg-[#F2EEE9] px-2.5 py-1 text-[10px] font-bold text-[#5E554E]">{item.status.replace(/_/g, " ")}</span>
                </div>
                <p className="mt-1 text-xs text-[#786E65]">
                  Buyer {item.buyer.name ?? item.buyer.email} · Seller {item.sellerOrder.business.name} · {naira(item.sellerOrder.subtotal)} · order {item.sellerOrder.status.toLowerCase()} ·{" "}
                  <Link href={`/admin/orders/${encodeURIComponent(item.sellerOrder.orderId)}`} className="font-bold text-[#9F2D18] underline">open order</Link>
                </p>
                <p className="mt-2 whitespace-pre-line text-sm text-[#342B25]"><span className="font-bold">Buyer:</span> {item.details}</p>
                {item.sellerResponse && <p className="mt-1 whitespace-pre-line text-sm text-[#342B25]"><span className="font-bold">Seller:</span> {item.sellerResponse}</p>}
                {item.resolutionNote && <p className="mt-1 text-xs text-[#786E65]">Resolution: {item.resolutionNote}</p>}
                {!closed && (
                  <div className="mt-3 space-y-2">
                    <textarea
                      aria-label="Resolution note"
                      value={notes[item.id] ?? ""}
                      onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))}
                      rows={2}
                      placeholder="Resolution note shared with buyer and seller"
                      className="w-full rounded-lg border border-[#E6DDD3] p-2 text-sm"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy === item.id} onClick={() => void resolve(item.id, "BUYER")} className="rounded-lg bg-[#B42318] px-3 py-2 text-xs font-bold text-white disabled:opacity-60">Resolve for buyer (refund)</button>
                      <button type="button" disabled={busy === item.id} onClick={() => void resolve(item.id, "SELLER")} className="rounded-lg bg-[#287A4B] px-3 py-2 text-xs font-bold text-white disabled:opacity-60">Resolve for seller (release payout)</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
