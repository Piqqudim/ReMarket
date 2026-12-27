"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  RotateCcw,
  Wallet,
} from "lucide-react";

type ExceptionSample = {
  orderCode?: string;
  sellerOrderCode?: string;
  attempts?: number;
  capturedAmount?: number;
  paymentAmount?: number;
  paymentStatus?: string;
  reservedRefundAmount?: number;
  seller?: string;
  settlementStatus?: string;
  settlementAmount?: number;
  refundExposureAmount?: number;
  payoutStatus?: string | null;
  payoutAmount?: number | null;
  payoutReference?: string;
  successfulAttempts?: number;
  attemptNumbers?: number[];
  processedRefundAmount?: number;
};

type ReconciliationException = {
  code: string;
  severity: "HIGH" | "MEDIUM";
  count: number;
  title: string;
  description: string;
  samples?: ExceptionSample[];
};

type ReconciliationPayload = {
  success: boolean;
  currency: string;
  generatedAt: string;
  basis: string;
  totals: {
    verifiedCapturedPayments: { count: number; amount: number };
    processedRefunds: { count: number; amount: number };
    openRefundReservations: { count: number; amount: number };
    netCapturedAfterProcessedRefunds: number;
    successfulSellerTransfers: { count: number; amount: number };
    unpaidSellerSettlements: { count: number; amount: number };
    settlementsUnderReview: { count: number; amount: number };
    paidSellerSettlements: { count: number; amount: number };
  };
  exceptions: ReconciliationException[];
};

function money(value: number, currency = "NGN") {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function dateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : date.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}

function SummaryCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail: string;
  icon: typeof Wallet;
  tone?: "neutral" | "positive" | "warning";
}) {
  const toneClass = tone === "positive"
    ? "bg-[#EAF7EF] text-[#287A4B]"
    : tone === "warning"
      ? "bg-[#FFF0D9] text-[#9F5A18]"
      : "bg-[#FFF0E8] text-[#9F2D18]";
  return (
    <article className="min-w-0 rounded-2xl border border-[#E8DED3] bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold leading-5 text-[#766C63]">{label}</p>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${toneClass}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 break-words text-xl font-extrabold tabular-nums text-[#2E241F] sm:text-2xl">{value}</p>
      <p className="mt-1 text-[11px] leading-5 text-[#8B8178]">{detail}</p>
    </article>
  );
}

function sampleSummary(sample: ExceptionSample, currency: string) {
  const reference = sample.sellerOrderCode || sample.orderCode || sample.payoutReference || "Reference unavailable";
  const details: string[] = [];
  if (sample.seller) details.push(sample.seller);
  if (typeof sample.attempts === "number") details.push(`${sample.attempts} captured attempts`);
  if (typeof sample.capturedAmount === "number") details.push(`Captured ${money(sample.capturedAmount, currency)}`);
  if (typeof sample.reservedRefundAmount === "number") details.push(`Reserved refunds ${money(sample.reservedRefundAmount, currency)}`);
  if (typeof sample.refundExposureAmount === "number") details.push(`Refund exposure ${money(sample.refundExposureAmount, currency)}`);
  if (sample.settlementStatus) details.push(`Settlement ${sample.settlementStatus.replaceAll("_", " ")}`);
  if (sample.payoutStatus) details.push(`Payout ${sample.payoutStatus.replaceAll("_", " ")}`);
  return { reference, details };
}

export default function AdminFinancialReconciliationPage() {
  const [data, setData] = useState<ReconciliationPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch("/api/admin/finance/reconciliation", {
      cache: "no-store",
      signal,
    });
    const payload = await response.json().catch(() => null) as ReconciliationPayload | { error?: string } | null;
    if (!response.ok || !payload || !("success" in payload) || !payload.success) {
      const message = payload && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : "Unable to generate the financial reconciliation report.";
      throw new Error(message);
    }
    setData(payload);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError("");
      try {
        await load(controller.signal);
      } catch (cause) {
        if (!controller.signal.aborted && !cancelled) {
          setError(cause instanceof Error ? cause.message : "Unable to load reconciliation data.");
        }
      } finally {
        if (!controller.signal.aborted && !cancelled) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [load, reloadKey]);

  const totals = data?.totals;
  const exceptionCount = data?.exceptions.reduce((sum, item) => sum + item.count, 0) ?? 0;

  return (
    <main className="mx-auto w-full max-w-[1500px] px-3 py-5 pb-12 sm:px-6 sm:py-7 lg:px-8">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#FF5A36]">Finance workspace</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2E241F] sm:text-3xl">Financial reconciliation</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#766C63]">Compare verified customer collections, refunds, seller settlement obligations and successful Paystack transfers recorded in ReMarket.</p>
        </div>
        <button
          type="button"
          onClick={() => { setRefreshing(true); setReloadKey((value) => value + 1); }}
          disabled={loading}
          className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border border-[#E8DED3] bg-white px-4 text-sm font-semibold text-[#514840] hover:bg-[#FFF7F0] disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading || refreshing ? "animate-spin" : ""}`} />Refresh report
        </button>
      </header>

      <div className="mb-5 rounded-2xl border border-[#E8DED3] bg-white p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Activity className="mt-0.5 h-5 w-5 shrink-0 text-[#9F2D18]" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#2E241F]">Internal ledger reconciliation</h2>
            <p className="mt-1 text-xs leading-5 text-[#766C63]">This report reads ReMarket's database only. It does not query the live Paystack balance, bank statements, Paystack fees or external settlement statements. Use provider and bank statements for final cash reconciliation.</p>
            {data?.generatedAt && <p className="mt-2 text-[11px] text-[#8B8178]">Generated {dateTime(data.generatedAt)}</p>}
          </div>
        </div>
      </div>

      {error && <div role="alert" className="mb-5 rounded-xl border border-[#F1C5BF] bg-[#FFF4F2] p-3 text-sm text-[#B42318]">{error}</div>}

      {loading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, index) => <div key={index} className="h-32 animate-pulse rounded-2xl bg-[#F0E9E2]" />)}</div>
      ) : data && totals ? (
        <>
          <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Financial totals">
            <SummaryCard label="Verified Paystack captures" value={money(totals.verifiedCapturedPayments.amount, data.currency)} detail={`${totals.verifiedCapturedPayments.count.toLocaleString("en-NG")} verified payment records`} icon={CreditCard} />
            <SummaryCard label="Processed customer refunds" value={money(totals.processedRefunds.amount, data.currency)} detail={`${totals.processedRefunds.count.toLocaleString("en-NG")} processed refunds`} icon={RotateCcw} tone="warning" />
            <SummaryCard label="Open refund reservations" value={money(totals.openRefundReservations.amount, data.currency)} detail={`${totals.openRefundReservations.count.toLocaleString("en-NG")} pending, processing or needs-attention`} icon={ArrowDownLeft} tone="warning" />
            <SummaryCard label="Net captured after processed refunds" value={money(totals.netCapturedAfterProcessedRefunds, data.currency)} detail="Internal capture total less processed refunds; excludes fees and bank movements" icon={Wallet} tone="positive" />
            <SummaryCard label="Successful Seller transfers" value={money(totals.successfulSellerTransfers.amount, data.currency)} detail={`${totals.successfulSellerTransfers.count.toLocaleString("en-NG")} successful transfer attempts`} icon={ArrowUpRight} tone="positive" />
            <SummaryCard label="Unpaid Seller settlements" value={money(totals.unpaidSellerSettlements.amount, data.currency)} detail={`${totals.unpaidSellerSettlements.count.toLocaleString("en-NG")} awaiting account, ready or pending`} icon={Wallet} />
            <SummaryCard label="Settlements under review" value={money(totals.settlementsUnderReview.amount, data.currency)} detail={`${totals.settlementsUnderReview.count.toLocaleString("en-NG")} failed or review-required records; amounts are not approved for payout`} icon={AlertTriangle} tone="warning" />
            <SummaryCard label="Paid settlement records" value={money(totals.paidSellerSettlements.amount, data.currency)} detail={`${totals.paidSellerSettlements.count.toLocaleString("en-NG")} settlement records marked paid`} icon={CheckCircle2} tone="positive" />
            <SummaryCard label="Financial exceptions" value={exceptionCount.toLocaleString("en-NG")} detail="Exception counts across the checks below; one record can appear in more than one check" icon={AlertTriangle} tone={exceptionCount > 0 ? "warning" : "positive"} />
          </section>

          <section className="rounded-2xl border border-[#E8DED3] bg-white p-4 sm:p-5">
            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#2E241F]">Reconciliation exceptions</h2>
                <p className="mt-1 text-xs leading-5 text-[#8B8178]">Investigate high-priority records before approving or relying on settlement totals.</p>
              </div>
              <div className={`inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold ${exceptionCount > 0 ? "bg-[#FFF0D9] text-[#9F5A18]" : "bg-[#EAF7EF] text-[#287A4B]"}`}>
                {exceptionCount > 0 ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {exceptionCount > 0 ? `${exceptionCount} exception records` : "No exceptions found"}
              </div>
            </div>
            <div className="space-y-3">
              {data.exceptions.map((item) => (
                <article key={item.code} className="rounded-xl border border-[#F0E9E2] p-3 sm:p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#2E241F]">{item.title}</h3>
                      <p className="mt-1 text-xs leading-5 text-[#766C63]">{item.description}</p>
                    </div>
                    <span className={`inline-flex w-fit shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${item.severity === "HIGH" ? "bg-[#FCE8E6] text-[#B42318]" : "bg-[#FFF0D9] text-[#9F5A18]"}`}>
                      {item.severity} · {item.count.toLocaleString("en-NG")}
                    </span>
                  </div>
                  {item.samples && item.samples.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-[#F0E9E2] pt-3">
                      {item.samples.map((sample, index) => {
                        const summary = sampleSummary(sample, data.currency);
                        return (
                          <div key={`${item.code}-${summary.reference}-${index}`} className="flex flex-col gap-1 text-xs sm:flex-row sm:items-start sm:justify-between">
                            <span className="break-all font-semibold text-[#4B4038]">{summary.reference}</span>
                            <span className="text-[11px] leading-5 text-[#8B8178] sm:text-right">{summary.details.join(" · ")}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>

          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/admin/payments" className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#E8DED3] bg-white px-4 text-xs font-bold text-[#514840] hover:bg-[#FFF7F0]">Open payment records</Link>
            <Link href="/admin/settlements" className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#9F2D18] px-4 text-xs font-bold text-white hover:bg-[#842512]">Open seller settlements</Link>
          </div>
        </>
      ) : null}
    </main>
  );
}
