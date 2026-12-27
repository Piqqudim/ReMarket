"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, LoaderCircle } from "lucide-react";

import SellerToolShell from "@/components/seller/SellerToolShell";

type State = {
  business: { name: string; verification: string; cacNumber: string | null; cacVerifiedName: string | null; cacVerifiedAt: string | null; performanceLevel: string } | null;
  providerReady: boolean;
};

const LEVEL_COPY: Record<string, string> = {
  NEW: "New seller — complete a few orders to earn a level.",
  BELOW_STANDARD: "Below standard — late dispatches, cancellations or disputes are hurting your ranking.",
  STANDARD: "Standard — good. Dispatch on time to reach Trusted.",
  TRUSTED: "Trusted — your listings get a ranking boost.",
  TOP_RATED: "Top Rated — the best sellers on ReMarket. Maximum ranking boost and badge.",
};

export default function SellerVerificationPage() {
  const [state, setState] = useState<State | null>(null);
  const [cac, setCac] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/api/seller/verification", { cache: "no-store" });
    if (response.ok) setState((await response.json()) as State);
  }

  useEffect(() => {
    void load();
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/seller/verification", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cacNumber: cac }) });
      const payload = (await response.json().catch(() => null)) as { message?: string; error?: string } | null;
      setMessage(payload?.message ?? payload?.error ?? "Done.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  const business = state?.business;
  const verified = business?.verification === "VERIFIED";

  return (
    <SellerToolShell title="Verification & seller level" subtitle="Verified stores with a good seller level rank higher in search and earn buyers' trust.">
      {!state ? (
        <p className="flex items-center gap-2 text-xs"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading…</p>
      ) : (
        <div className="space-y-4">
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-sm font-black">Seller level</h2>
            <p className="mt-1 text-lg font-black text-[var(--rm-coral-dark)]">{(business?.performanceLevel ?? "NEW").replace(/_/g, " ").toLowerCase()}</p>
            <p className="mt-1 text-xs text-[var(--rm-muted)]">{LEVEL_COPY[business?.performanceLevel ?? "NEW"]}</p>
          </section>
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-black">
              <BadgeCheck className={`h-5 w-5 ${verified ? "text-[#3566B8]" : "text-[var(--rm-muted)]"}`} aria-hidden="true" />
              {verified ? "Verified business" : "Verify with CAC"}
            </h2>
            {business?.cacVerifiedName && <p className="mt-1 text-xs text-[var(--rm-muted)]">Registered name: {business.cacVerifiedName}</p>}
            {!verified && (
              <form onSubmit={submit} className="mt-3 flex flex-wrap gap-2">
                <input
                  value={cac}
                  onChange={(event) => setCac(event.target.value)}
                  placeholder="RC 1234567 or BN 3456789"
                  aria-label="CAC registration number"
                  className="rm-input min-w-0 flex-1 text-sm"
                  required
                />
                <button type="submit" disabled={busy} className="rm-button rm-button-primary">
                  {busy && <LoaderCircle className="h-4 w-4 animate-spin" />} Verify
                </button>
              </form>
            )}
            {!state.providerReady && !verified && <p className="mt-2 text-[11px] text-[var(--rm-muted)]">Instant checks are coming soon; for now ReMarket reviews CAC numbers manually.</p>}
            {message && <p role="status" className="mt-2 text-xs font-semibold text-[var(--rm-coral-dark)]">{message}</p>}
          </section>
        </div>
      )}
    </SellerToolShell>
  );
}
