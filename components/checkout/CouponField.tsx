"use client";

import { useState } from "react";
import { LoaderCircle, TicketPercent, X } from "lucide-react";

export type AppliedCoupon = { code: string; discount: number; description: string };

/**
 * Discount code entry for checkout: store coupons, accepted-offer codes,
 * group-buy codes and late-delivery credit all use this one field.
 * The server re-checks the code when the order is created.
 */
export default function CouponField({
  applied,
  deliveryFee,
  disabled,
  onApply,
}: {
  applied: AppliedCoupon | null;
  deliveryFee: number;
  disabled?: boolean;
  onApply: (coupon: AppliedCoupon | null) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function apply(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/coupons/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, deliveryFee }),
      });
      const payload = (await response.json().catch(() => null)) as { code?: string; discount?: number; description?: string; error?: string } | null;
      if (!response.ok || !payload?.code || typeof payload.discount !== "number") throw new Error(payload?.error ?? "This code isn't valid.");
      onApply({ code: payload.code, discount: payload.discount, description: payload.description ?? "Discount" });
      setCode("");
    } catch (applyError) {
      setError(applyError instanceof Error ? applyError.message : "This code isn't valid.");
    } finally {
      setBusy(false);
    }
  }

  if (applied) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--rm-green-bg,#EAF7EF)] px-3 py-2 text-xs text-[var(--rm-green,#1F7A45)]">
        <span className="inline-flex items-center gap-1.5 font-bold">
          <TicketPercent className="h-4 w-4" aria-hidden="true" /> {applied.code} · {applied.description}
        </span>
        <button type="button" disabled={disabled} onClick={() => onApply(null)} aria-label="Remove code" className="rounded p-1 hover:bg-white/60">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={apply} className="space-y-1">
      <div className="flex gap-2">
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          placeholder="Discount or offer code"
          aria-label="Discount or offer code"
          disabled={disabled || busy}
          className="rm-input h-10 min-w-0 flex-1 text-sm uppercase"
        />
        <button type="submit" disabled={disabled || busy || code.trim().length < 3} className="rm-button rm-button-secondary min-h-10 text-xs">
          {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : "Apply"}
        </button>
      </div>
      {error && <p className="text-[11px] font-semibold text-[#B42318]">{error}</p>}
    </form>
  );
}
