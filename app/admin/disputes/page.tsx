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
  resolutionKind: "BUYER_REFUND" | "BUYER_NON_REFUND" | "SELLER_FAVOUR" | null;
  resolutionRefundId: string | null;
  evidenceUrls: string[];
  createdAt: string;
  buyer: { name: string | null; email: string };
  sellerOrder: {
    id: string;
    sellerOrderCode: string;
    orderId: string;
    status: string;
    subtotal: number;
    rejectedAt: string | null;
    deliveredAt: string | null;
    items: Array<{
      id: string;
      productName: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;
    business: { id: string; name: string };
    shipments: Array<{
      id: string;
      provider: string;
      courierName: string | null;
      trackingCode: string | null;
      trackingUrl: string | null;
      status: string;
      estimatedDelivery: string | null;
      deliveredAt: string | null;
      failureReason: string | null;
      createdAt: string;
    }>;
    refunds: Array<{
      id: string;
      amount: number;
      currency: string;
      reason: string;
      status: string;
      providerRefundReference: string;
      providerStatus: string | null;
      failureReason: string | null;
      requestedAt: string;
      processedAt: string | null;
      failedAt: string | null;
    }>;
    order: { orderCode: string; totalAmount: number };
  };
};

const FILTERS = [
  "ESCALATED",
  "OPEN",
  "SELLER_RESPONDED",
  "RESOLVED_BUYER",
  "RESOLVED_SELLER",
  "CANCELLED",
  "",
] as const;

const naira = (value: number) => `₦${value.toLocaleString("en-NG")}`;

export default function AdminDisputesPage() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("ESCALATED");
  const [items, setItems] = useState<AdminDispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [resolutionKinds, setResolutionKinds] = useState<
    Record<string, "BUYER_REFUND" | "BUYER_NON_REFUND">
  >({});
  const [refundIds, setRefundIds] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);

    try {
      const response = await fetch(
        `/api/admin/disputes${filter ? `?status=${encodeURIComponent(filter)}` : ""}`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => null)) as
        | { disputes?: AdminDispute[]; error?: string }
        | null;

      if (!response.ok) {
        setItems([]);
        setMessage(payload?.error ?? "Unable to load disputes.");
        return;
      }

      setItems(Array.isArray(payload?.disputes) ? payload.disputes : []);
    } catch (error) {
      setItems([]);
      setMessage(error instanceof Error ? error.message : "Unable to load disputes.");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve(id: string, decision: "BUYER" | "SELLER") {
    const note = (notes[id] ?? "").trim();
    const resolutionKind =
      decision === "SELLER" ? "SELLER_FAVOUR" : resolutionKinds[id] ?? "BUYER_REFUND";
    const refundId = refundIds[id] ?? "";

    if (note.length < 5) {
      setMessage("Add a resolution note first (at least 5 characters).");
      return;
    }

    if (decision === "BUYER" && resolutionKind === "BUYER_REFUND" && !refundId) {
      setMessage("Select a processed seller-order refund, or choose a non-refund buyer outcome.");
      return;
    }

    setBusy(id);
    setMessage("");

    try {
      const response = await fetch(`/api/admin/disputes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          resolutionKind,
          ...(refundId && decision === "BUYER" && resolutionKind === "BUYER_REFUND"
            ? { refundId }
            : {}),
          note,
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | { error?: string; linkedRefund?: { providerRefundReference: string } | null }
        | null;

      if (!response.ok) {
        throw new Error(payload?.error ?? "Unable to resolve.");
      }

      setMessage(
        decision === "BUYER"
          ? resolutionKind === "BUYER_REFUND"
            ? `Resolved for buyer and linked to processed refund ${payload?.linkedRefund?.providerRefundReference ?? ""}.`
            : "Resolved for buyer with a recorded non-refund remedy."
          : "Resolved for seller. Delivered orders were confirmed and payout queued.",
      );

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
          <p className="text-xs text-[#786E65]">
            Open reports hold the seller payout. Resolve escalated reports first.
          </p>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item || "all"}
            type="button"
            onClick={() => setFilter(item)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold ${
              filter === item
                ? "bg-[#17202A] text-white"
                : "bg-white text-[#5E554E] ring-1 ring-[#E6DDD3]"
            }`}
          >
            {item ? item.replace(/_/g, " ").toLowerCase() : "all"}
          </button>
        ))}
      </div>

      {message && (
        <p role="status" className="rounded-lg bg-[#FFF8EA] p-3 text-xs font-semibold text-[#8A5A00]">
          {message}
        </p>
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-xs text-[#786E65]">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-center text-sm text-[#786E65] ring-1 ring-[#E6DDD3]">
          No disputes in this view.
        </p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const closed = ["RESOLVED_BUYER", "RESOLVED_SELLER", "CANCELLED"].includes(item.status);
            const buyerResolution = resolutionKinds[item.id] ?? "BUYER_REFUND";
            const processedRefunds = item.sellerOrder.refunds.filter(
              (refund) => refund.status === "PROCESSED",
            );

            return (
              <li key={item.id} className="rounded-2xl bg-white p-4 ring-1 ring-[#E6DDD3]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-black text-[#17202A]">
                    {item.sellerOrder.sellerOrderCode} · {item.reason.replace(/_/g, " ").toLowerCase()}
                  </p>
                  <span className="rounded-full bg-[#F2EEE9] px-2.5 py-1 text-[10px] font-bold text-[#5E554E]">
                    {item.status.replace(/_/g, " ")}
                  </span>
                </div>

                <p className="mt-1 text-xs text-[#786E65]">
                  Buyer {item.buyer.name ?? item.buyer.email} · Seller {item.sellerOrder.business.name} ·{" "}
                  {naira(item.sellerOrder.subtotal)} · order {item.sellerOrder.status.toLowerCase()} ·{" "}
                  <Link
                    href={`/admin/orders/${encodeURIComponent(item.sellerOrder.orderId)}`}
                    className="font-bold text-[#9F2D18] underline"
                  >
                    open order
                  </Link>
                </p>

                <p className="mt-2 whitespace-pre-line text-sm text-[#342B25]">
                  <span className="font-bold">Buyer:</span> {item.details}
                </p>

                {item.evidenceUrls.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {item.evidenceUrls.map((url, index) => (
                      <a
                        key={`${item.id}-evidence-${index}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-[#E6DDD3] bg-[#FFFCF8] px-3 py-2 text-[11px] font-semibold text-[#9F2D18] underline"
                      >
                        Evidence {index + 1}
                      </a>
                    ))}
                  </div>
                )}

                {item.sellerResponse && (
                  <p className="mt-1 whitespace-pre-line text-sm text-[#342B25]">
                    <span className="font-bold">Seller:</span> {item.sellerResponse}
                  </p>
                )}

                <div className="mt-3 grid gap-2 rounded-xl bg-[#FFFCF8] p-3 sm:grid-cols-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#8B8178]">
                      Delivery evidence
                    </p>
                    <p className="mt-1 text-xs text-[#5E554E]">
                      Seller order: {item.sellerOrder.status.replace(/_/g, " ").toLowerCase()}
                      {item.sellerOrder.rejectedAt
                        ? ` · rejected ${new Date(item.sellerOrder.rejectedAt).toLocaleDateString("en-NG")}`
                        : ""}
                      {item.sellerOrder.deliveredAt
                        ? ` · delivered ${new Date(item.sellerOrder.deliveredAt).toLocaleDateString("en-NG")}`
                        : ""}
                    </p>

                    {item.sellerOrder.items.length > 0 && (
                      <ul className="mt-2 space-y-1">
                        {item.sellerOrder.items.map((orderItem) => (
                          <li key={orderItem.id} className="text-[11px] text-[#5E554E]">
                            {orderItem.quantity} × {orderItem.productName} · {naira(orderItem.lineTotal)}
                          </li>
                        ))}
                      </ul>
                    )}

                    {item.sellerOrder.shipments.length === 0 ? (
                      <p className="mt-1 text-[11px] text-[#8B8178]">No courier shipment recorded.</p>
                    ) : (
                      item.sellerOrder.shipments.map((shipment) => (
                        <p key={shipment.id} className="mt-1 break-words text-[11px] text-[#5E554E]">
                          {shipment.provider}
                          {shipment.courierName ? ` · ${shipment.courierName}` : ""} ·{" "}
                          {shipment.status.replace(/_/g, " ").toLowerCase()}
                          {shipment.trackingCode ? ` · ${shipment.trackingCode}` : ""}
                          {shipment.trackingUrl && /^https:\/\//i.test(shipment.trackingUrl) ? (
                            <>
                              {" "}·{" "}
                              <a
                                href={shipment.trackingUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="font-semibold text-[#9F2D18] underline"
                              >
                                tracking
                              </a>
                            </>
                          ) : null}
                        </p>
                      ))
                    )}

                    {item.sellerOrder.shipments.some((shipment) => shipment.failureReason) && (
                      <p className="mt-2 text-[11px] text-[#B42318]">
                        Shipment issue: {item.sellerOrder.shipments.find((shipment) => shipment.failureReason)?.failureReason}
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[#8B8178]">
                      Refund records
                    </p>
                    {item.sellerOrder.refunds.length === 0 ? (
                      <p className="mt-1 text-[11px] text-[#8B8178]">No seller-order refund recorded.</p>
                    ) : (
                      item.sellerOrder.refunds.map((refund) => (
                        <p key={refund.id} className="mt-1 break-words text-[11px] text-[#5E554E]">
                          {naira(refund.amount)} · {refund.status.toLowerCase().replace(/_/g, " ")} ·{" "}
                          <span className="font-mono">{refund.providerRefundReference}</span>
                        </p>
                      ))
                    )}
                    <p className="mt-2 text-[11px] text-[#8B8178]">
                      A refund-based buyer decision requires a processed refund linked to this seller order.
                    </p>
                  </div>
                </div>

                {item.resolutionNote && (
                  <p className="mt-2 text-xs text-[#786E65]">Resolution: {item.resolutionNote}</p>
                )}
                {item.resolutionKind === "BUYER_REFUND" && item.resolutionRefundId && (
                  <p className="mt-1 text-xs font-semibold text-[#287A4B]">
                    Resolved with processed refund{" "}
                    {item.sellerOrder.refunds.find((refund) => refund.id === item.resolutionRefundId)
                      ?.providerRefundReference ?? item.resolutionRefundId}.
                  </p>
                )}

                {!closed && (
                  <div className="mt-3 space-y-2">
                    <textarea
                      aria-label="Resolution note"
                      value={notes[item.id] ?? ""}
                      onChange={(event) =>
                        setNotes((current) => ({ ...current, [item.id]: event.target.value }))
                      }
                      rows={2}
                      placeholder="Resolution note shared with buyer and seller"
                      className="w-full rounded-lg border border-[#E6DDD3] p-2 text-sm"
                    />

                    <label className="block text-xs font-semibold text-[#4B4038]">
                      Buyer-favour resolution outcome
                      <select
                        value={buyerResolution}
                        onChange={(event) =>
                          setResolutionKinds((current) => ({
                            ...current,
                            [item.id]: event.target.value as "BUYER_REFUND" | "BUYER_NON_REFUND",
                          }))
                        }
                        className="mt-1 min-h-10 w-full rounded-lg border border-[#E6DDD3] bg-white px-3 text-sm"
                      >
                        <option value="BUYER_REFUND">Refund processed by Paystack</option>
                        <option value="BUYER_NON_REFUND">Buyer-favour remedy without refund</option>
                      </select>
                    </label>

                    {buyerResolution === "BUYER_REFUND" && (
                      <label className="block text-xs font-semibold text-[#4B4038]">
                        Select processed refund
                        <select
                          value={refundIds[item.id] ?? ""}
                          onChange={(event) =>
                            setRefundIds((current) => ({ ...current, [item.id]: event.target.value }))
                          }
                          className="mt-1 min-h-10 w-full rounded-lg border border-[#E6DDD3] bg-white px-3 text-sm"
                        >
                          <option value="">Choose a processed refund…</option>
                          {processedRefunds.map((refund) => (
                            <option key={refund.id} value={refund.id}>
                              {naira(refund.amount)} · {refund.providerRefundReference}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    {buyerResolution === "BUYER_REFUND" && processedRefunds.length === 0 && (
                      <p className="rounded-lg bg-[#FFF8EA] p-2 text-[11px] text-[#8A5A00]">
                        No processed refund is available yet. {" "}
                        <Link
                          href={`/admin/orders/${encodeURIComponent(item.sellerOrder.orderId)}`}
                          className="font-bold underline"
                        >
                          Open the order to submit and reconcile the seller-order refund
                        </Link>.
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          busy === item.id ||
                          (buyerResolution === "BUYER_REFUND" &&
                            (!refundIds[item.id] ||
                              !processedRefunds.some((refund) => refund.id === refundIds[item.id])))
                        }
                        onClick={() => void resolve(item.id, "BUYER")}
                        className="rounded-lg bg-[#B42318] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                      >
                        Resolve for buyer
                      </button>
                      <button
                        type="button"
                        disabled={busy === item.id}
                        onClick={() => void resolve(item.id, "SELLER")}
                        className="rounded-lg bg-[#287A4B] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                      >
                        Resolve for seller
                      </button>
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
