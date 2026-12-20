"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Search, TicketPercent, Users } from "lucide-react";

import SellerToolShell from "@/components/seller/SellerToolShell";

type Coupon = { id: string; code: string; type: "PERCENT" | "FIXED"; value: number; minSubtotal: number | null; endsAt: string | null; usageLimit: number | null; usedCount: number; isActive: boolean };
type Deal = { id: string; groupPrice: number; minParticipants: number; windowHours: number; isActive: boolean; product: { id: string; name: string; price: number | null }; _count: { teams: number } };
type ProductOption = { id: string; name: string; price: number | null };
type Unmet = { term: string; searches: number; locations: string[] };

const naira = (value: number) => `₦${value.toLocaleString("en-NG")}`;

async function send(url: string, body: unknown, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) throw new Error(payload?.error ?? "Something went wrong.");
}

export default function SellerPromotionsPage() {
  const router = useRouter();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [unmet, setUnmet] = useState<Unmet[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [couponForm, setCouponForm] = useState({ code: "", type: "PERCENT", value: "10", minSubtotal: "", usageLimit: "", endsAt: "" });
  const [dealForm, setDealForm] = useState({ productId: "", groupPrice: "", minParticipants: "2", windowHours: "24" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, d, p, u] = await Promise.all([
        fetch("/api/seller/coupons", { cache: "no-store" }),
        fetch("/api/seller/group-buys", { cache: "no-store" }),
        fetch("/api/seller/products", { cache: "no-store" }),
        fetch("/api/insights/unmet-searches", { cache: "no-store" }),
      ]);
      if (c.status === 401 || c.status === 403) {
        router.replace("/seller/login");
        return;
      }
      setCoupons(((await c.json().catch(() => null)) as { coupons?: Coupon[] } | null)?.coupons ?? []);
      setDeals(((await d.json().catch(() => null)) as { deals?: Deal[] } | null)?.deals ?? []);
      const productPayload = (await p.json().catch(() => null)) as { products?: ProductOption[] } | null;
      setProducts((productPayload?.products ?? []).filter((item) => typeof item.price === "number" && item.price > 0));
      setUnmet(((await u.json().catch(() => null)) as { unmet?: Unmet[] } | null)?.unmet ?? []);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>, success: string) {
    setMessage("");
    try {
      await action();
      setMessage(success);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Something went wrong.");
    }
  }

  const selectedProduct = products.find((product) => product.id === dealForm.productId);

  return (
    <SellerToolShell title="Promotions" subtitle="Discount codes and group deals are paid for by you: the discount is taken from that sale before your payout. ReMarket's 5% fee is charged on the discounted amount.">
      {message && <p role="status" className="mb-3 rounded-lg bg-white p-3 text-xs font-semibold text-[var(--rm-coral-dark)]">{message}</p>}
      {loading && <p className="mb-3 flex items-center gap-2 text-xs"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading…</p>}

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-black"><TicketPercent className="h-4 w-4" aria-hidden="true" /> Store discount codes</h2>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                send("/api/seller/coupons", {
                  code: couponForm.code || undefined,
                  type: couponForm.type,
                  value: Number(couponForm.value),
                  minSubtotal: couponForm.minSubtotal ? Number(couponForm.minSubtotal) : undefined,
                  usageLimit: couponForm.usageLimit ? Number(couponForm.usageLimit) : undefined,
                  endsAt: couponForm.endsAt ? new Date(`${couponForm.endsAt}T23:59:00+01:00`).toISOString() : undefined,
                }),
              "Code created. Share it on WhatsApp, Instagram or your receipts.",
            );
          }}
        >
          <input aria-label="Code" placeholder="Code (optional, e.g. SALLAH10)" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value })} className="rm-input h-10 text-sm" />
          <select aria-label="Discount type" value={couponForm.type} onChange={(e) => setCouponForm({ ...couponForm, type: e.target.value })} className="rm-input h-10 text-sm">
            <option value="PERCENT">% off</option>
            <option value="FIXED">₦ off</option>
          </select>
          <input aria-label="Discount value" type="number" min={1} required value={couponForm.value} onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value })} className="rm-input h-10 text-sm" />
          <input aria-label="Minimum spend" type="number" min={1} placeholder="Min. spend ₦ (optional)" value={couponForm.minSubtotal} onChange={(e) => setCouponForm({ ...couponForm, minSubtotal: e.target.value })} className="rm-input h-10 text-sm" />
          <input aria-label="Total uses" type="number" min={1} placeholder="Total uses (optional)" value={couponForm.usageLimit} onChange={(e) => setCouponForm({ ...couponForm, usageLimit: e.target.value })} className="rm-input h-10 text-sm" />
          <input aria-label="Ends on" type="date" value={couponForm.endsAt} onChange={(e) => setCouponForm({ ...couponForm, endsAt: e.target.value })} className="rm-input h-10 text-sm" />
          <button type="submit" className="rm-button rm-button-primary sm:col-span-3">Create code</button>
        </form>
        <ul className="mt-3 divide-y divide-[var(--rm-border)]">
          {coupons.map((coupon) => (
            <li key={coupon.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
              <span>
                <strong className="font-mono">{coupon.code}</strong> · {coupon.type === "PERCENT" ? `${coupon.value}% off` : `${naira(coupon.value)} off`}
                {coupon.minSubtotal ? ` · min ${naira(coupon.minSubtotal)}` : ""} · used {coupon.usedCount}{coupon.usageLimit ? `/${coupon.usageLimit}` : ""}
                {coupon.endsAt ? ` · ends ${new Date(coupon.endsAt).toLocaleDateString("en-NG")}` : ""}
              </span>
              <button type="button" onClick={() => void run(() => send(`/api/seller/coupons/${coupon.id}`, { isActive: !coupon.isActive }, "PATCH"), coupon.isActive ? "Code paused." : "Code resumed.")} className="font-bold text-[var(--rm-coral-dark)] underline">
                {coupon.isActive ? "Pause" : "Resume"}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-black"><Users className="h-4 w-4" aria-hidden="true" /> Group deals — “buy together, pay less”</h2>
        <p className="mt-1 text-xs text-[var(--rm-muted)]">Buyers start a team and share it on WhatsApp. When the team fills up in time, everyone can buy at your group price.</p>
        <form
          className="mt-3 grid gap-2 sm:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () => send("/api/seller/group-buys", { productId: dealForm.productId, groupPrice: Number(dealForm.groupPrice), minParticipants: Number(dealForm.minParticipants), windowHours: Number(dealForm.windowHours) }),
              "Group deal is live on the product page.",
            );
          }}
        >
          <select aria-label="Product" required value={dealForm.productId} onChange={(e) => setDealForm({ ...dealForm, productId: e.target.value })} className="rm-input h-10 text-sm sm:col-span-2">
            <option value="">Choose a product</option>
            {products.map((product) => <option key={product.id} value={product.id}>{product.name} — {naira(product.price ?? 0)}</option>)}
          </select>
          <input aria-label="Group price" type="number" min={1} required placeholder={selectedProduct?.price ? `Group price (< ${naira(selectedProduct.price)})` : "Group price ₦"} value={dealForm.groupPrice} onChange={(e) => setDealForm({ ...dealForm, groupPrice: e.target.value })} className="rm-input h-10 text-sm" />
          <select aria-label="Team size" value={dealForm.minParticipants} onChange={(e) => setDealForm({ ...dealForm, minParticipants: e.target.value })} className="rm-input h-10 text-sm">
            {[2, 3, 4, 5].map((size) => <option key={size} value={size}>{size} people</option>)}
          </select>
          <button type="submit" className="rm-button rm-button-primary sm:col-span-4">Start group deal</button>
        </form>
        <ul className="mt-3 divide-y divide-[var(--rm-border)]">
          {deals.map((deal) => (
            <li key={deal.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
              <span>
                {deal.product.name}: {naira(deal.groupPrice)} for teams of {deal.minParticipants} · {deal._count.teams} teams · {deal.isActive ? "live" : "stopped"}
              </span>
              <button type="button" onClick={() => void run(() => send(`/api/seller/group-buys/${deal.id}`, { isActive: !deal.isActive }, "PATCH"), deal.isActive ? "Deal stopped." : "Deal restarted.")} className="font-bold text-[var(--rm-coral-dark)] underline">
                {deal.isActive ? "Stop" : "Restart"}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-sm font-black"><Search className="h-4 w-4" aria-hidden="true" /> What buyers can&apos;t find</h2>
        <p className="mt-1 text-xs text-[var(--rm-muted)]">Searches on ReMarket in the last 30 days that returned nothing. If you sell these, list them — you&apos;ll have no competition.</p>
        {unmet.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--rm-muted)]">Nothing yet.</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {unmet.map((item) => (
              <li key={item.term} className="rounded-full bg-[var(--rm-coral-soft)] px-3 py-1 text-[11px] font-semibold text-[var(--rm-coral-dark)]" title={item.locations.join(", ")}>
                {item.term} · {item.searches}
              </li>
            ))}
          </ul>
        )}
      </section>
    </SellerToolShell>
  );
}
