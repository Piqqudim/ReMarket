"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Clock3,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Star,
  Store,
  Truck,
  UserRound,
} from "lucide-react";

type Summary = {
  pendingAcceptance: number;
  readyForDispatch: number;
  sellerCancellations90d: number;
  overdueDispatch: number;
  openDisputes: number;
  deliveryExceptions: number;
  productsPendingModeration: number;
  openReviewReports: number;
  belowStandardSellers: number;
};
type SellerRef = { id: string; name: string | null; email: string };
type BusinessRef = { id: string; name: string };
type OrderRef = { id: string; orderCode: string; paidAt?: string | null; currency?: string };
type SellerOrderQueueItem = {
  id: string;
  sellerOrderCode: string;
  status: string;
  createdAt: string;
  acceptedAt?: string | null;
  seller: SellerRef;
  business: BusinessRef;
  order: OrderRef;
};
type SellerCancellationItem = {
  id: string;
  sellerOrderCode: string;
  status: string;
  sellerNote: string | null;
  createdAt: string;
  rejectedAt: string | null;
  cancelledAt: string | null;
  seller: SellerRef;
  business: BusinessRef;
  order: OrderRef;
};
type DisputeQueueItem = {
  id: string;
  reason: string;
  status: string;
  createdAt: string;
  sellerOrder: {
    id: string;
    sellerOrderCode: string;
    business: BusinessRef;
    seller: SellerRef;
    order: OrderRef;
  };
};
type ShipmentQueueItem = {
  id: string;
  status: string;
  trackingCode: string | null;
  courierName: string | null;
  failureReason: string | null;
  updatedAt: string;
  sellerOrder: { id: string; sellerOrderCode: string; business: BusinessRef; order: OrderRef };
};
type PendingProduct = { id: string; name: string; createdAt: string; business: BusinessRef };
type OpenReviewReport = {
  id: string;
  reason: string;
  details: string | null;
  createdAt: string;
  review: { id: string; productName: string; rating: number; status: string; product: { id: string; name: string } | null };
  reporter: { id: string; name: string | null; email: string };
};
type BelowStandardSeller = {
  id: string;
  name: string;
  verification: string;
  performanceLevel: string;
  performanceScore: number | null;
  onTimeDispatchRate: number | null;
  cancellationRate: number | null;
  disputeRate: number | null;
  completedOrders90d: number;
  performanceUpdatedAt: string | null;
  owner: SellerRef | null;
};
type OperationsResponse = {
  success: boolean;
  summary: Summary;
  dispatchSlaHours: number;
  queues: {
    pendingAcceptance: SellerOrderQueueItem[];
    overdueDispatch: SellerOrderQueueItem[];
    sellerCancellations90d: SellerCancellationItem[];
    openDisputes: DisputeQueueItem[];
    deliveryExceptions: ShipmentQueueItem[];
    pendingProducts: PendingProduct[];
    openReviewReports: OpenReviewReport[];
    belowStandardSellers: BelowStandardSeller[];
  };
  sellerPerformanceLevels: { level: string; count: number }[];
  generatedAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function displayStatus(value: string): string {
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());
}

function percent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "Not enough data" : `${(value * 100).toFixed(1)}%`;
}

function Panel({ title, description, count, href, children }: {
  title: string;
  description: string;
  count: number;
  href: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-[#E8DED3] bg-white">
      <div className="flex flex-col gap-2 border-b border-[#F0E9E2] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[#2E241F]">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-[#8B8178]">{description}</p>
        </div>
        <div className="flex items-center justify-between gap-3 sm:justify-end">
          <span className="rounded-full bg-[#F7F1EB] px-2.5 py-1 text-xs font-bold tabular-nums text-[#514840]">{count.toLocaleString("en-NG")}</span>
          <Link href={href} className="inline-flex min-h-9 items-center gap-1 text-xs font-bold text-[#9F2D18] hover:underline">Open queue <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
      {children}
    </section>
  );
}

function EmptyQueue({ children }: { children: ReactNode }) {
  return <p className="px-5 py-7 text-center text-xs text-[#8B8178]">{children}</p>;
}

export default function AdminOperationsPage() {
  const [data, setData] = useState<OperationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/operations", { cache: "no-store", signal });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(isRecord(result) && typeof result.error === "string" ? result.error : "Unable to load marketplace operations.");
      }
      if (!isRecord(result) || !isRecord(result.summary) || !isRecord(result.queues) || !Array.isArray(result.sellerPerformanceLevels)) {
        throw new Error("The operations response was incomplete.");
      }
      if (!isRecord(result.queues) || !Array.isArray(result.queues.pendingAcceptance) || !Array.isArray(result.queues.overdueDispatch) || !Array.isArray(result.queues.sellerCancellations90d) || !Array.isArray(result.queues.openDisputes) || !Array.isArray(result.queues.deliveryExceptions) || !Array.isArray(result.queues.pendingProducts) || !Array.isArray(result.queues.openReviewReports) || !Array.isArray(result.queues.belowStandardSellers)) {
        throw new Error("The operations queues were incomplete.");
      }
      setData(result as unknown as OperationsResponse);
    } catch (loadError) {
      if (signal.aborted) return;
      setData(null);
      setError(loadError instanceof Error ? loadError.message : "Unable to load marketplace operations.");
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, reloadKey]);

  const summary = data?.summary;
  const queues = data?.queues;
  const cards = [
    { label: "Awaiting seller acceptance", value: summary?.pendingAcceptance ?? 0, detail: "Paid seller orders waiting for a response", icon: ShoppingCart, href: "/admin/orders", warning: (summary?.pendingAcceptance ?? 0) > 0 },
    { label: "Dispatch overdue", value: summary?.overdueDispatch ?? 0, detail: `${data?.dispatchSlaHours ?? 48}-hour dispatch window exceeded`, icon: Clock3, href: "/admin/orders", warning: (summary?.overdueDispatch ?? 0) > 0 },
    { label: "Open buyer disputes", value: summary?.openDisputes ?? 0, detail: "Open, seller-responded or escalated", icon: ShieldAlert, href: "/admin/disputes", warning: (summary?.openDisputes ?? 0) > 0 },
    { label: "Delivery exceptions", value: summary?.deliveryExceptions ?? 0, detail: "Failed, returning or returned shipments", icon: Truck, href: "/admin/delivery", warning: (summary?.deliveryExceptions ?? 0) > 0 },
    { label: "Products awaiting review", value: summary?.productsPendingModeration ?? 0, detail: "Pending product listing approval", icon: Package, href: "/admin/products", warning: (summary?.productsPendingModeration ?? 0) > 0 },
    { label: "Reported product reviews", value: summary?.openReviewReports ?? 0, detail: "Reports still awaiting moderation", icon: Star, href: "/admin/product-reviews", warning: (summary?.openReviewReports ?? 0) > 0 },
    { label: "Below-standard sellers", value: summary?.belowStandardSellers ?? 0, detail: "Existing 90-day seller performance level", icon: UserRound, href: "/admin/sellers", warning: (summary?.belowStandardSellers ?? 0) > 0 },
    { label: "Ready for dispatch", value: summary?.readyForDispatch ?? 0, detail: "Seller orders ready for courier handoff", icon: BadgeCheck, href: "/admin/orders", warning: false },
    { label: "Seller rejections / cancellations", value: summary?.sellerCancellations90d ?? 0, detail: "Paid seller orders rejected or cancelled in 90 days", icon: AlertTriangle, href: "/admin/orders", warning: (summary?.sellerCancellations90d ?? 0) > 0 },
  ];

  return (
    <main className="mx-auto w-full max-w-[1500px] px-3 py-5 pb-10 sm:px-6 sm:py-7 lg:px-8">
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#FF5A36]">Marketplace operations</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2E241F] sm:text-3xl">Operations &amp; seller performance</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#766C63]">A read-only operational view of seller fulfilment, buyer disputes, delivery exceptions, catalogue moderation and existing seller performance signals.</p>
        </div>
        <button type="button" onClick={() => setReloadKey((value) => value + 1)} disabled={loading} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#E8DED3] bg-white px-4 text-sm font-semibold text-[#514840] hover:bg-[#FFF7F0] disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh
        </button>
      </header>

      {error && <div role="alert" className="mb-5 rounded-xl border border-[#F1D1CC] bg-[#FFF4F2] p-4 text-sm text-[#B42318]">{error}</div>}

      {loading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading operations">
          {Array.from({ length: 8 }).map((_, index) => <div key={index} className="h-32 animate-pulse rounded-2xl border border-[#E8DED3] bg-white" />)}
        </div>
      ) : data ? (
        <>
          <section className="mb-7 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Operational queue summaries">
            {cards.map((card) => {
              const Icon = card.icon;
              return <Link key={card.label} href={card.href} className={`rounded-2xl border bg-white p-4 transition hover:-translate-y-0.5 hover:shadow-sm sm:p-5 ${card.warning ? "border-[#F1D1CC]" : "border-[#E8DED3]"}`}>
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-xs font-semibold leading-5 text-[#766C63]">{card.label}</p><p className="mt-2 text-2xl font-extrabold tabular-nums text-[#2E241F] sm:text-3xl">{card.value.toLocaleString("en-NG")}</p></div><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${card.warning ? "bg-[#FFF0E8] text-[#9F2D18]" : "bg-[#F7F1EB] text-[#6F675F]"}`}><Icon className="h-4 w-4" /></span></div>
                <p className="mt-2 text-[11px] leading-5 text-[#8B8178]">{card.detail}</p>
              </Link>;
            })}
          </section>

          <section className="mb-7 rounded-2xl border border-[#E8DED3] bg-white p-4 sm:p-5">
            <div className="mb-4 flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF0E8] text-[#9F2D18]"><Store className="h-5 w-5" /></span><div><h2 className="text-sm font-bold text-[#2E241F]">Seller performance levels</h2><p className="mt-1 text-xs leading-5 text-[#8B8178]">Counts from the existing 90-day performance calculation. These levels refresh through the scheduled growth-maintenance job.</p></div></div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
              {data.sellerPerformanceLevels.map((item) => <div key={item.level} className="rounded-xl border border-[#F0E9E2] bg-[#FFFCF9] p-3"><p className="text-[11px] font-semibold leading-4 text-[#766C63]">{displayStatus(item.level)}</p><p className="mt-2 text-2xl font-extrabold tabular-nums text-[#2E241F]">{item.count.toLocaleString("en-NG")}</p></div>)}
            </div>
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel title="Awaiting seller acceptance" description="Oldest seller orders still waiting for the seller's response." count={summary?.pendingAcceptance ?? 0} href="/admin/orders">
              {queues?.pendingAcceptance.length ? <div className="divide-y divide-[#F0E9E2]">{queues.pendingAcceptance.map((item) => <article key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-all text-xs font-bold text-[#2E241F]">{item.sellerOrderCode} <span className="font-normal text-[#8B8178]">· {item.order.orderCode}</span></p><p className="mt-1 truncate text-xs text-[#766C63]">{item.business.name} · {item.seller.name || item.seller.email}</p><p className="mt-1 text-[10px] text-[#8B8178]">Created {formatDate(item.createdAt)}</p></div><span className="w-fit rounded-full bg-[#FFF0D9] px-2.5 py-1 text-[10px] font-bold text-[#9F5A18]">Pending acceptance</span></article>)}</div> : <EmptyQueue>No seller orders are waiting for acceptance.</EmptyQueue>}
            </Panel>

            <Panel title="Dispatch outside the SLA" description={`Accepted, processing or ready orders that have not dispatched within ${data.dispatchSlaHours} hours.`} count={summary?.overdueDispatch ?? 0} href="/admin/orders">
              {queues?.overdueDispatch.length ? <div className="divide-y divide-[#F0E9E2]">{queues.overdueDispatch.map((item) => <article key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-all text-xs font-bold text-[#2E241F]">{item.sellerOrderCode} <span className="font-normal text-[#8B8178]">· {item.order.orderCode}</span></p><p className="mt-1 truncate text-xs text-[#766C63]">{item.business.name} · {item.seller.name || item.seller.email}</p><p className="mt-1 text-[10px] text-[#8B8178]">Accepted {formatDate(item.acceptedAt ?? item.createdAt)}</p></div><span className="w-fit rounded-full bg-[#FCE8E6] px-2.5 py-1 text-[10px] font-bold text-[#B42318]">{displayStatus(item.status)}</span></article>)}</div> : <EmptyQueue>No dispatch records currently exceed the SLA.</EmptyQueue>}
            </Panel>

            <Panel title="Seller rejections and cancellations · 90 days" description="Paid SellerOrders marked rejected or cancelled in the last 90 days. Review notes where available." count={summary?.sellerCancellations90d ?? 0} href="/admin/orders">
              {queues?.sellerCancellations90d.length ? <div className="divide-y divide-[#F0E9E2]">{queues.sellerCancellations90d.map((item) => <article key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-all text-xs font-bold text-[#2E241F]">{item.sellerOrderCode} <span className="font-normal text-[#8B8178]">· {item.order.orderCode}</span></p><p className="mt-1 truncate text-xs text-[#766C63]">{item.business.name} · {item.seller.name || item.seller.email}</p><p className="mt-1 line-clamp-2 text-[10px] text-[#8B8178]">{item.sellerNote || "No seller note recorded."}</p></div><span className="w-fit rounded-full bg-[#FCE8E6] px-2.5 py-1 text-[10px] font-bold text-[#B42318]">{displayStatus(item.status)}</span></article>)}</div> : <EmptyQueue>No paid seller orders were rejected or cancelled in the last 90 days.</EmptyQueue>}
            </Panel>

            <Panel title="Open buyer disputes" description="Disputes awaiting review or resolution." count={summary?.openDisputes ?? 0} href="/admin/disputes">
              {queues?.openDisputes.length ? <div className="divide-y divide-[#F0E9E2]">{queues.openDisputes.map((item) => <article key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-all text-xs font-bold text-[#2E241F]">{item.sellerOrder.order.orderCode} <span className="font-normal text-[#8B8178]">· {item.sellerOrder.sellerOrderCode}</span></p><p className="mt-1 truncate text-xs text-[#766C63]">{item.sellerOrder.business.name} · {item.sellerOrder.seller.name || item.sellerOrder.seller.email}</p><p className="mt-1 text-[10px] text-[#8B8178]">{displayStatus(item.reason)} · Opened {formatDate(item.createdAt)}</p></div><span className="w-fit rounded-full bg-[#FFF0D9] px-2.5 py-1 text-[10px] font-bold text-[#9F5A18]">{displayStatus(item.status)}</span></article>)}</div> : <EmptyQueue>No unresolved buyer disputes.</EmptyQueue>}
            </Panel>

            <Panel title="Delivery exceptions" description="Shipments reported as failed, returning or returned by the delivery provider." count={summary?.deliveryExceptions ?? 0} href="/admin/delivery">
              {queues?.deliveryExceptions.length ? <div className="divide-y divide-[#F0E9E2]">{queues.deliveryExceptions.map((item) => <article key={item.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="break-all text-xs font-bold text-[#2E241F]">{item.sellerOrder.order.orderCode} <span className="font-normal text-[#8B8178]">· {item.sellerOrder.sellerOrderCode}</span></p><p className="mt-1 truncate text-xs text-[#766C63]">{item.sellerOrder.business.name} · {item.courierName || "Courier not recorded"}</p><p className="mt-1 line-clamp-2 text-[10px] text-[#8B8178]">{item.failureReason || item.trackingCode || "No exception detail recorded"}</p></div><span className="w-fit rounded-full bg-[#FCE8E6] px-2.5 py-1 text-[10px] font-bold text-[#B42318]">{displayStatus(item.status)}</span></article>)}</div> : <EmptyQueue>No delivery exceptions are recorded.</EmptyQueue>}
            </Panel>

            <Panel title="Products awaiting moderation" description="Product listings with Pending status and no soft-delete timestamp." count={summary?.productsPendingModeration ?? 0} href="/admin/products">
              {queues?.pendingProducts.length ? <div className="divide-y divide-[#F0E9E2]">{queues.pendingProducts.map((item) => <article key={item.id} className="flex items-center justify-between gap-3 p-4"><div className="min-w-0"><p className="truncate text-xs font-bold text-[#2E241F]">{item.name}</p><p className="mt-1 truncate text-xs text-[#8B8178]">{item.business.name} · Submitted {formatDate(item.createdAt)}</p></div><span className="rounded-full bg-[#FFF0D9] px-2.5 py-1 text-[10px] font-bold text-[#9F5A18]">Pending</span></article>)}</div> : <EmptyQueue>No products are awaiting moderation.</EmptyQueue>}
            </Panel>

            <Panel title="Reported product reviews" description="Buyer reports that still need Admin moderation." count={summary?.openReviewReports ?? 0} href="/admin/product-reviews">
              {queues?.openReviewReports.length ? <div className="divide-y divide-[#F0E9E2]">{queues.openReviewReports.map((item) => <article key={item.id} className="flex flex-col gap-1 p-4"><p className="truncate text-xs font-bold text-[#2E241F]">{item.review.product?.name || item.review.productName}</p><p className="text-xs text-[#766C63]">{item.reason} · Reported by {item.reporter.name || item.reporter.email}</p><p className="line-clamp-2 text-[10px] text-[#8B8178]">{item.details || "No additional details supplied."}</p></article>)}</div> : <EmptyQueue>No product review reports are awaiting moderation.</EmptyQueue>}
            </Panel>
          </div>

          <section className="mt-5 overflow-hidden rounded-2xl border border-[#E8DED3] bg-white">
            <div className="flex flex-col gap-2 border-b border-[#F0E9E2] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><h2 className="text-sm font-bold text-[#2E241F]">Sellers below standard</h2><p className="mt-1 text-xs leading-5 text-[#8B8178]">Use these existing performance signals as a review prompt, not as an automatic suspension decision.</p></div><Link href="/admin/sellers" className="inline-flex min-h-9 items-center gap-1 text-xs font-bold text-[#9F2D18] hover:underline">Seller directory <ArrowRight className="h-3.5 w-3.5" /></Link></div>
            {queues?.belowStandardSellers.length ? <div className="divide-y divide-[#F0E9E2]">{queues.belowStandardSellers.map((seller) => <article key={seller.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div className="min-w-0"><p className="text-sm font-bold text-[#2E241F]">{seller.name}</p><p className="mt-1 truncate text-xs text-[#766C63]">{seller.owner?.name || seller.owner?.email || "Seller account not linked"} · {seller.verification}</p><p className="mt-1 text-[10px] text-[#8B8178]">Updated {formatDate(seller.performanceUpdatedAt)} · {seller.completedOrders90d} completed in 90 days</p></div><div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded-lg bg-[#FFF4F2] px-3 py-2"><p className="text-[9px] font-semibold text-[#8B8178]">Score</p><p className="text-xs font-bold text-[#B42318]">{percent(seller.performanceScore)}</p></div><div className="rounded-lg bg-[#FCFAF6] px-3 py-2"><p className="text-[9px] font-semibold text-[#8B8178]">On-time</p><p className="text-xs font-bold text-[#514840]">{percent(seller.onTimeDispatchRate)}</p></div><div className="rounded-lg bg-[#FCFAF6] px-3 py-2"><p className="text-[9px] font-semibold text-[#8B8178]">Cancellations</p><p className="text-xs font-bold text-[#514840]">{percent(seller.cancellationRate)}</p></div><div className="rounded-lg bg-[#FCFAF6] px-3 py-2"><p className="text-[9px] font-semibold text-[#8B8178]">Disputes</p><p className="text-xs font-bold text-[#514840]">{percent(seller.disputeRate)}</p></div></div>{seller.owner && <Link href={`/admin/sellers/${encodeURIComponent(seller.owner.id)}`} className="inline-flex min-h-9 shrink-0 items-center gap-1 text-xs font-bold text-[#9F2D18] hover:underline">View seller <ArrowRight className="h-3.5 w-3.5" /></Link>}</article>)}</div> : <EmptyQueue>No active sellers are currently classified below standard.</EmptyQueue>}
          </section>

          <p className="mt-4 text-[11px] leading-5 text-[#8B8178]">Generated {formatDate(data.generatedAt)}. Queues are read-only snapshots; changes to orders, disputes, shipments and moderation must be made through their existing workspaces.</p>
        </>
      ) : null}

      {!loading && !data && !error && <div className="rounded-2xl border border-[#E8DED3] bg-white p-8 text-center text-sm text-[#766C63]"><AlertTriangle className="mx-auto h-7 w-7 text-[#B42318]" /><p className="mt-3">No operations data was returned.</p></div>}
    </main>
  );
}
