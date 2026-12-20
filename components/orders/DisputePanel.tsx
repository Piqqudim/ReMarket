"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, LoaderCircle, ShieldCheck } from "lucide-react";

type Dispute = {
  id: string;
  reason: string;
  details: string;
  status: "OPEN" | "SELLER_RESPONDED" | "ESCALATED" | "RESOLVED_BUYER" | "RESOLVED_SELLER" | "CANCELLED";
  sellerResponse: string | null;
  resolutionNote: string | null;
  createdAt: string;
};

const REASONS: Array<{ value: string; label: string }> = [
  { value: "NOT_RECEIVED", label: "I didn't receive it" },
  { value: "NOT_AS_DESCRIBED", label: "Not as described" },
  { value: "DAMAGED", label: "Arrived damaged" },
  { value: "WRONG_ITEM", label: "Wrong item" },
  { value: "MISSING_PARTS", label: "Missing parts or items" },
  { value: "OTHER", label: "Something else" },
];

const STATUS_COPY: Record<Dispute["status"], string> = {
  OPEN: "Waiting for the seller to respond. Your payment is on hold.",
  SELLER_RESPONDED: "The seller replied. Accept it, or ask ReMarket to step in.",
  ESCALATED: "ReMarket is reviewing this order. We'll update you soon.",
  RESOLVED_BUYER: "Resolved in your favour. ReMarket will process your refund.",
  RESOLVED_SELLER: "Resolved in the seller's favour.",
  CANCELLED: "You withdrew this report.",
};

/**
 * "Report a problem" for one seller order (buyer protection). Shown while the
 * order is dispatched or delivered; once filed, it shows the report's status.
 */
export default function DisputePanel({ orderId, sellerOrderId, status }: { orderId: string; sellerOrderId: string; status: string }) {
  const base = `/api/orders/${encodeURIComponent(orderId)}/seller-orders/${encodeURIComponent(sellerOrderId)}/dispute`;
  const [dispute, setDispute] = useState<Dispute | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("NOT_RECEIVED");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canReport = status === "DISPATCHED" || status === "DELIVERED";

  const load = useCallback(async () => {
    try {
      const response = await fetch(base, { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as { dispute?: Dispute | null } | null;
      if (response.ok) setDispute(payload?.dispute ?? null);
    } finally {
      setLoaded(true);
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason, details }) });
      const payload = (await response.json().catch(() => null)) as { dispute?: Dispute; error?: string } | null;
      if (!response.ok || !payload?.dispute) throw new Error(payload?.error ?? "Unable to submit your report.");
      setDispute(payload.dispute);
      setOpen(false);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to submit your report.");
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "CANCEL" | "ESCALATE") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(base, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const payload = (await response.json().catch(() => null)) as { dispute?: Dispute; error?: string } | null;
      if (!response.ok || !payload?.dispute) throw new Error(payload?.error ?? "Unable to update your report.");
      setDispute(payload.dispute);
    } catch (actError) {
      setError(actError instanceof Error ? actError.message : "Unable to update your report.");
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return null;

  if (dispute) {
    const active = dispute.status === "OPEN" || dispute.status === "SELLER_RESPONDED";
    return (
      <div className="rounded-lg border border-[#F5C26B] bg-[#FFF8EA] p-4" role="status">
        <p className="flex items-center gap-2 text-sm font-bold text-[#8A5A00]">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Problem reported
        </p>
        <p className="mt-1 text-xs leading-5 text-[#8A5A00]">{STATUS_COPY[dispute.status]}</p>
        {dispute.sellerResponse && (
          <p className="mt-2 rounded-md bg-white p-2 text-xs leading-5 text-[var(--rm-ink)]">
            <span className="font-bold">Seller:</span> {dispute.sellerResponse}
          </p>
        )}
        {dispute.resolutionNote && <p className="mt-2 text-xs text-[var(--rm-muted)]">ReMarket: {dispute.resolutionNote}</p>}
        {active && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void act("ESCALATE")} className="rm-button rm-button-primary min-h-9 text-xs">Ask ReMarket to step in</button>
            <button type="button" disabled={busy} onClick={() => void act("CANCEL")} className="rm-button rm-button-secondary min-h-9 text-xs">Problem solved — withdraw</button>
          </div>
        )}
        {error && <p className="mt-2 text-xs font-semibold text-[#B42318]">{error}</p>}
      </div>
    );
  }

  if (!canReport) return null;

  return (
    <div className="rounded-lg border border-[var(--rm-border)] bg-white p-4">
      <p className="flex items-center gap-2 text-xs font-bold text-[var(--rm-ink)]">
        <ShieldCheck className="h-4 w-4 text-[var(--rm-green)]" aria-hidden="true" /> ReMarket Buyer Protection
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--rm-muted)]">
        Something wrong with this order? Report it before you confirm delivery and the seller won&apos;t be paid until it&apos;s sorted.
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-2 text-xs font-extrabold text-[var(--rm-coral-dark)] underline underline-offset-2">
          Report a problem
        </button>
      ) : (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <label className="block text-[11px] font-bold text-[var(--rm-muted)]" htmlFor={`reason-${sellerOrderId}`}>What went wrong?</label>
          <select id={`reason-${sellerOrderId}`} value={reason} onChange={(event) => setReason(event.target.value)} className="rm-input w-full text-sm">
            {REASONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <textarea
            aria-label="Describe the problem"
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            rows={3}
            maxLength={2000}
            minLength={15}
            required
            placeholder="Tell us what happened (at least 15 characters)"
            className="rm-textarea w-full text-sm"
          />
          {error && <p className="text-xs font-semibold text-[#B42318]">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rm-button rm-button-primary min-h-9 text-xs">
              {busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />} Submit report
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rm-button rm-button-secondary min-h-9 text-xs">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
