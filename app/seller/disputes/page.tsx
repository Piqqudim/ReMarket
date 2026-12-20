"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

import SellerToolShell from "@/components/seller/SellerToolShell";

type SellerDispute = {
  id: string;
  reason: string;
  details: string;
  status: string;
  sellerResponse: string | null;
  resolutionNote: string | null;
  createdAt: string;
  sellerOrder: { sellerOrderCode: string; status: string; subtotal: number };
};

const REASON: Record<string, string> = {
  NOT_RECEIVED: "Buyer didn't receive it",
  NOT_AS_DESCRIBED: "Not as described",
  DAMAGED: "Arrived damaged",
  WRONG_ITEM: "Wrong item",
  MISSING_PARTS: "Missing parts or items",
  OTHER: "Other problem",
};

export default function SellerDisputesPage() {
  const router = useRouter();
  const [items, setItems] = useState<SellerDispute[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/seller/disputes", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        router.replace("/seller/login");
        return;
      }
      const payload = (await response.json().catch(() => null)) as { disputes?: SellerDispute[] } | null;
      setItems(payload?.disputes ?? []);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function respond(id: string) {
    setBusy(id);
    setMessage("");
    try {
      const response = await fetch(`/api/seller/disputes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response: drafts[id] ?? "" }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Unable to send.");
      setMessage("Response sent to the buyer.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to send.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <SellerToolShell title="Problem reports" subtitle="When a buyer reports a problem, the order and your payout are held until it is resolved. Reply quickly and offer a fix — fast, fair replies protect your seller level.">
      {message && <p role="status" className="mb-3 rounded-lg bg-white p-3 text-xs font-semibold text-[var(--rm-coral-dark)]">{message}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-xs"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-sm text-[var(--rm-muted)]">No problem reports. Keep it up.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const open = item.status === "OPEN" || item.status === "SELLER_RESPONDED" || item.status === "ESCALATED";
            return (
              <li key={item.id} className="rounded-2xl bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-black">{item.sellerOrder.sellerOrderCode} · {REASON[item.reason] ?? item.reason}</p>
                  <span className="rounded-full bg-[var(--rm-coral-soft,#FFF1ED)] px-2.5 py-1 text-[10px] font-bold text-[var(--rm-coral-dark,#9F2D18)]">{item.status.replace(/_/g, " ").toLowerCase()}</span>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm">{item.details}</p>
                {item.resolutionNote && <p className="mt-2 text-xs text-[var(--rm-muted)]">ReMarket: {item.resolutionNote}</p>}
                {open && (
                  <div className="mt-3 space-y-2">
                    <textarea
                      aria-label="Your response"
                      value={drafts[item.id] ?? item.sellerResponse ?? ""}
                      onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))}
                      rows={3}
                      maxLength={2000}
                      placeholder="Explain what happened and how you'll fix it (replacement, refund, pickup…)"
                      className="rm-textarea w-full text-sm"
                    />
                    <button type="button" disabled={busy === item.id} onClick={() => void respond(item.id)} className="rm-button rm-button-primary min-h-9 text-xs">
                      {busy === item.id && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />} Send response
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SellerToolShell>
  );
}
