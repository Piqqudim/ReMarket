"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

import SellerToolShell from "@/components/seller/SellerToolShell";

type SellerOffer = {
  id: string;
  amount: number;
  quantity: number;
  message: string | null;
  status: string;
  counterAmount: number | null;
  expiresAt: string;
  createdAt: string;
  buyer: { name: string | null };
  product: { id: string; name: string; price: number | null; imageUrl: string | null };
  coupon: { code: string; usedCount: number } | null;
};

const naira = (value: number) => `₦${value.toLocaleString("en-NG")}`;

export default function SellerOffersPage() {
  const router = useRouter();
  const [offers, setOffers] = useState<SellerOffer[]>([]);
  const [counter, setCounter] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/seller/offers", { cache: "no-store" });
      if (response.status === 401 || response.status === 403) {
        router.replace("/seller/login");
        return;
      }
      const payload = (await response.json().catch(() => null)) as { offers?: SellerOffer[] } | null;
      setOffers(payload?.offers ?? []);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function respond(offer: SellerOffer, action: "ACCEPT" | "DECLINE" | "COUNTER") {
    setBusy(offer.id);
    setMessage("");
    try {
      const response = await fetch(`/api/seller/offers/${encodeURIComponent(offer.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, counterAmount: action === "COUNTER" ? Number(counter[offer.id]) : undefined }),
      });
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(payload?.error ?? "Unable to respond.");
      setMessage(action === "ACCEPT" ? "Accepted — the buyer got a checkout code." : action === "COUNTER" ? "Counter-offer sent." : "Offer declined.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to respond.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <SellerToolShell title="Offers" subtitle="Buyers can offer a lower price. Accepting creates a one-time code for that buyer; the discount comes out of this sale. Offers expire after 48 hours.">
      {message && <p role="status" className="mb-3 rounded-lg bg-white p-3 text-xs font-semibold text-[var(--rm-coral-dark)]">{message}</p>}
      {loading ? (
        <p className="flex items-center gap-2 text-xs"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : offers.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-sm text-[var(--rm-muted)]">No offers yet.</p>
      ) : (
        <ul className="space-y-3">
          {offers.map((offer) => {
            const open = offer.status === "PENDING" && new Date(offer.expiresAt) > new Date();
            const list = offer.product.price ?? 0;
            const percent = list > 0 ? Math.round((1 - offer.amount / list) * 100) : 0;
            return (
              <li key={offer.id} className="flex gap-3 rounded-2xl bg-white p-4 shadow-sm">
                {offer.product.imageUrl && <img src={offer.product.imageUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black">{offer.product.name}</p>
                  <p className="text-xs text-[var(--rm-muted)]">
                    {offer.buyer.name ?? "A buyer"} offered <strong className="text-[var(--rm-ink)]">{naira(offer.amount)}</strong> × {offer.quantity} (list {naira(list)}, {percent}% off) · {offer.status.toLowerCase()}
                  </p>
                  {offer.message && <p className="mt-1 text-xs italic">“{offer.message}”</p>}
                  {offer.coupon && <p className="mt-1 text-[11px] text-[var(--rm-muted)]">Code {offer.coupon.code} · {offer.coupon.usedCount ? "used" : "not used yet"}</p>}
                  {open && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" disabled={busy === offer.id} onClick={() => void respond(offer, "ACCEPT")} className="rm-button rm-button-primary min-h-8 text-xs">Accept</button>
                      <input
                        aria-label="Counter price"
                        type="number"
                        inputMode="numeric"
                        placeholder="Counter ₦"
                        value={counter[offer.id] ?? ""}
                        onChange={(event) => setCounter((current) => ({ ...current, [offer.id]: event.target.value }))}
                        className="rm-input h-8 w-28 text-xs"
                      />
                      <button type="button" disabled={busy === offer.id || !counter[offer.id]} onClick={() => void respond(offer, "COUNTER")} className="rm-button rm-button-secondary min-h-8 text-xs">Counter</button>
                      <button type="button" disabled={busy === offer.id} onClick={() => void respond(offer, "DECLINE")} className="text-xs font-bold text-[var(--rm-muted)] underline">Decline</button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SellerToolShell>
  );
}
