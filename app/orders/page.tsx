"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  FileText,
  ChevronRight,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
} from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";
import { EmptyState, ErrorState, Notice, PageHeading, Pager, StatusPill } from "@/components/storefront/ui";

/* =========================================================
   CONSTANTS
========================================================= */

const ORDERS_PER_PAGE = 10;

type DeliveryFeeStatus = "UNCONFIRMED" | "CONFIRMED";

/* =========================================================
   TYPES
========================================================= */

type OrderItemPreview = {
  id: string;
  productName: string;
  productImageUrl: string | null;
  quantity: number;
  lineTotal: number;
};

type SellerOrderPreview = {
  id: string;
  sellerOrderCode: string;
  status: string;
  subtotal: number;
  business: {
    id: string;
    name: string;
    imageUrl: string | null;
  };
  items: OrderItemPreview[];
};

type BuyerOrder = {
  id: string;
  orderCode: string;
  status: string;
  itemsSubtotal: number;
  deliveryFee: number;
  totalAmount: number;
  deliveryFeeStatus: DeliveryFeeStatus;
  currency: string;
  createdAt: string;
  sellerOrders: SellerOrderPreview[];
};

type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

/* =========================================================
   HELPERS
========================================================= */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSafeInteger(value: unknown, minimum = 0): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) {
    return null;
  }
  return value;
}

function isValidDate(value: string): boolean {
  return !Number.isNaN(new Date(value).getTime());
}

function formatNaira(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return date.toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/* =========================================================
   STATUS LABELS AND STYLES
========================================================= */

function getStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    PLACED: "Order placed",
    PARTIALLY_ACCEPTED: "Partially accepted",
    CONFIRMED: "Confirmed",
    PROCESSING: "Processing",
    PARTIALLY_DISPATCHED: "Partially dispatched",
    DISPATCHED: "Dispatched",
    COMPLETED: "Completed",
    PARTIALLY_CANCELLED: "Partially cancelled",
    CANCELLED: "Cancelled",
    PENDING_ACCEPTANCE: "Awaiting seller",
    ACCEPTED: "Accepted",
    REJECTED: "Rejected",
    READY_FOR_DISPATCH: "Ready for dispatch",
    DELIVERED: "Delivered",
    PENDING: "Payment pending",
    INITIATED: "Payment initiated",
    SUCCESS: "Payment successful",
    FAILED: "Payment failed",
    REFUNDED: "Refunded",
    PARTIALLY_REFUNDED: "Partially refunded",
  };

  return labels[status] ?? status.replaceAll("_", " ").toLowerCase();
}

function getStatusTone(status: string): "success" | "danger" | "info" | "brand" {
  if (["COMPLETED", "DELIVERED", "SUCCESS", "CONFIRMED"].includes(status)) return "success";
  if (["CANCELLED", "PARTIALLY_CANCELLED", "REJECTED", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED"].includes(status)) return "danger";
  if (["DISPATCHED", "PARTIALLY_DISPATCHED", "READY_FOR_DISPATCH"].includes(status)) return "info";
  return "brand";
}

function getOrderStatusDescription(status: string): string {
  const descriptions: Record<string, string> = {
    PLACED: "Your order has been submitted and is awaiting seller responses.",
    PARTIALLY_ACCEPTED: "Some sellers have accepted your order. Others are yet to respond.",
    CONFIRMED: "The relevant sellers have accepted your order.",
    PROCESSING: "Your products are being prepared by the sellers.",
    PARTIALLY_DISPATCHED: "Some products have been dispatched.",
    DISPATCHED: "Your products have been dispatched.",
    COMPLETED: "Your order has been completed.",
    PARTIALLY_CANCELLED: "Some parts of your order were cancelled or rejected.",
    CANCELLED: "This order has been cancelled.",
  };

  return descriptions[status] ?? "View your order for more details.";
}

/* =========================================================
   RESPONSE PARSERS
========================================================= */

function parseOrderItems(value: unknown): OrderItemPreview[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((rawItem): OrderItemPreview[] => {
    if (!isRecord(rawItem)) return [];

    const id = rawItem.id;
    const productName = rawItem.productName;
    const quantity = getSafeInteger(rawItem.quantity, 1);
    const lineTotal = getSafeInteger(rawItem.lineTotal);

    if (
      typeof id !== "string" ||
      typeof productName !== "string" ||
      quantity === null ||
      lineTotal === null
    ) {
      return [];
    }

    return [{
      id,
      productName,
      productImageUrl: typeof rawItem.productImageUrl === "string" ? rawItem.productImageUrl : null,
      quantity,
      lineTotal,
    }];
  });
}

function parseSellerOrders(value: unknown): SellerOrderPreview[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((rawSeller): SellerOrderPreview[] => {
    if (!isRecord(rawSeller) || !isRecord(rawSeller.business)) return [];

    const business = rawSeller.business;
    const sellerId = rawSeller.id;
    const sellerOrderCode = rawSeller.sellerOrderCode;
    const sellerStatus = rawSeller.status;
    const sellerSubtotal = getSafeInteger(rawSeller.subtotal);
    const businessId = business.id;
    const businessName = business.name;

    if (
      typeof sellerId !== "string" ||
      typeof sellerOrderCode !== "string" ||
      typeof sellerStatus !== "string" ||
      sellerSubtotal === null ||
      typeof businessId !== "string" ||
      typeof businessName !== "string"
    ) {
      return [];
    }

    return [{
      id: sellerId,
      sellerOrderCode,
      status: sellerStatus,
      subtotal: sellerSubtotal,
      business: {
        id: businessId,
        name: businessName,
        imageUrl: typeof business.imageUrl === "string" ? business.imageUrl : null,
      },
      items: parseOrderItems(rawSeller.items),
    }];
  });
}

function parseOrders(value: unknown): BuyerOrder[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((rawOrder): BuyerOrder[] => {
    if (!isRecord(rawOrder)) return [];

    const id = rawOrder.id;
    const orderCode = rawOrder.orderCode;
    const status = rawOrder.status;
    const createdAt = rawOrder.createdAt;
    const itemsSubtotal = getSafeInteger(rawOrder.itemsSubtotal);
    const deliveryFee = getSafeInteger(rawOrder.deliveryFee);
    const totalAmount = getSafeInteger(rawOrder.totalAmount);

    if (
      typeof id !== "string" ||
      typeof orderCode !== "string" ||
      typeof status !== "string" ||
      typeof createdAt !== "string" ||
      !isValidDate(createdAt) ||
      itemsSubtotal === null ||
      deliveryFee === null ||
      totalAmount === null
    ) {
      return [];
    }

    const calculatedTotal = itemsSubtotal + deliveryFee;
    if (!Number.isSafeInteger(calculatedTotal) || totalAmount !== calculatedTotal) return [];

    // Unknown or missing delivery-fee status remains provisional.
    const deliveryFeeStatus: DeliveryFeeStatus = rawOrder.deliveryFeeStatus === "CONFIRMED"
      ? "CONFIRMED"
      : "UNCONFIRMED";

    return [{
      id,
      orderCode,
      status,
      itemsSubtotal,
      deliveryFee,
      totalAmount,
      deliveryFeeStatus,
      currency: typeof rawOrder.currency === "string" ? rawOrder.currency : "NGN",
      createdAt,
      sellerOrders: parseSellerOrders(rawOrder.sellerOrders),
    }];
  });
}

function parsePagination(value: unknown): Pagination {
  const fallback: Pagination = {
    page: 1,
    limit: ORDERS_PER_PAGE,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  };

  if (!isRecord(value)) return fallback;

  const page = getSafeInteger(value.page, 1);
  const limit = getSafeInteger(value.limit, 1);
  const total = getSafeInteger(value.total);
  const totalPages = getSafeInteger(value.totalPages);

  if (page === null || limit === null || total === null || totalPages === null) return fallback;

  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: value.hasNextPage === true,
    hasPreviousPage: value.hasPreviousPage === true,
  };
}

/* =========================================================
   ORDER CARD
========================================================= */

function OrderCard({ order }: { order: BuyerOrder }) {
  const productCount = order.sellerOrders.reduce(
    (sum, sellerOrder) => sum + sellerOrder.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
    0,
  );
  const allItems = order.sellerOrders.flatMap((sellerOrder) => sellerOrder.items);
  const firstItems = allItems.slice(0, 5);
  const extraProducts = Math.max(0, allItems.length - firstItems.length);
  const deliveryConfirmed = order.deliveryFeeStatus === "CONFIRMED";
  const displayAmount = deliveryConfirmed ? order.totalAmount : order.itemsSubtotal;
  const sellerNames = order.sellerOrders.map((sellerOrder) => sellerOrder.business.name);

  return (
    <Link href={`/orders/${encodeURIComponent(order.id)}`} className="rm2-order-card rm2-fade-in" aria-label={`Order ${order.orderCode}, ${getStatusLabel(order.status)}`}>
      <div className="rm2-order-top">
        <div className="min-w-0">
          <p className="rm2-order-code">{order.orderCode}</p>
          <p className="rm2-order-date">{formatDate(order.createdAt)} · {productCount} {productCount === 1 ? "item" : "items"}</p>
        </div>
        <StatusPill tone={getStatusTone(order.status)}>{getStatusLabel(order.status)}</StatusPill>
      </div>

      <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--rm2-muted)]">{getOrderStatusDescription(order.status)}</p>

      {firstItems.length > 0 && (
        <div className="rm2-order-thumbs">
          {firstItems.map((item) => (
            <span key={item.id} title={`${item.productName} × ${item.quantity}`}>
              {item.productImageUrl ? <img src={item.productImageUrl} alt="" loading="lazy" /> : <Package aria-hidden="true" />}
            </span>
          ))}
          {extraProducts > 0 && <span>+{extraProducts}</span>}
        </div>
      )}

      {order.sellerOrders.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {order.sellerOrders.map((sellerOrder) => (
            <span key={sellerOrder.id} className="inline-flex items-center gap-1.5 rounded-full bg-[#f8f9fa] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--rm2-text)]">
              <Store className="h-3 w-3" aria-hidden="true" />{sellerOrder.business.name} · {getStatusLabel(sellerOrder.status)}
            </span>
          ))}
        </div>
      )}

      <div className="rm2-order-foot">
        <span className="min-w-0 truncate">
          {sellerNames.length === 1 ? sellerNames[0] : `${sellerNames.length} sellers`}
          {!deliveryConfirmed && " · delivery pending"}
        </span>
        <span className="inline-flex items-center gap-2">
          <strong>{formatNaira(displayAmount)}</strong>
          <ChevronRight className="h-4 w-4 text-[#c0c5cc]" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

/* =========================================================
   MAIN ORDERS PAGE
========================================================= */

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: ORDERS_PER_PAGE,
    total: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const loadOrders = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/orders?page=${pagination.page}&limit=${ORDERS_PER_PAGE}`, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        signal,
      });

      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          isRecord(payload) && typeof payload.error === "string"
            ? payload.error
            : "Unable to load your orders.",
        );
      }
      if (!isRecord(payload)) throw new Error("Invalid orders response.");
      if (signal.aborted) return;

      setOrders(parseOrders(payload.orders));
      setPagination(parsePagination(payload.pagination));
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") return;
      if (!signal.aborted) {
        console.error("Buyer orders loading error:", loadError);
        setError(loadError instanceof Error ? loadError.message : "Unable to load your orders.");
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [pagination.page, router]);

  useEffect(() => {
    const controller = new AbortController();
    void loadOrders(controller.signal);
    return () => controller.abort();
  }, [loadOrders, refreshKey]);

  function retryLoading() {
    setRefreshKey((current) => current + 1);
  }

  const firstVisibleOrder = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const lastVisibleOrder = Math.min(pagination.page * pagination.limit, pagination.total);

  return (
    <StorefrontShell width="medium">
      <PageHeading
        crumbs={[{ label: "Home", href: "/" }, { label: "Account", href: "/profile" }, { label: "Orders" }]}
        icon={<Package />}
        title="My orders"
        subtitle={pagination.total > 0 ? `${pagination.total} ${pagination.total === 1 ? "order" : "orders"} · newest first` : "Track every purchase and seller update in one place."}
        actions={
          <>
            <Link href="/invoices" className="rm2-btn rm2-btn-ghost rm2-btn-sm"><FileText className="h-4 w-4" /> Invoices</Link>
            <button type="button" onClick={retryLoading} disabled={loading} className="rm2-btn rm2-btn-quiet rm2-btn-sm" aria-label="Refresh orders">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>
          </>
        }
      />

      <div className="rm2-stack">
        {error && orders.length > 0 && <Notice tone="error">{error} <button type="button" onClick={retryLoading} className="ml-1 font-extrabold underline">Retry</button></Notice>}

        {loading ? (
          <div className="rm2-stack" role="status" aria-busy="true" aria-label="Loading your orders">
            {Array.from({ length: 3 }).map((_, index) => <span key={index} className="rm2-shimmer block h-[170px] rounded-[20px]" />)}
          </div>
        ) : error && orders.length === 0 ? (
          <ErrorState title="We couldn’t load your orders" message="Check your connection and try again." onRetry={retryLoading} />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag />}
            title="No orders yet"
            body="When you buy on ReMarket, your orders and each seller’s progress show up here."
            action={<Link href="/shop" className="rm2-btn rm2-btn-primary">Start shopping <ArrowRight className="h-4 w-4" /></Link>}
          />
        ) : (
          <>
            {orders.map((order) => <OrderCard key={order.id} order={order} />)}
            {pagination.totalPages > 1 && (
              <Pager
                page={pagination.page}
                totalPages={pagination.totalPages}
                canNext={pagination.hasNextPage && !loading}
                onPage={(next) => {
                  if (loading || next < 1 || next > pagination.totalPages) return;
                  setPagination((current) => ({ ...current, page: next }));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                summary={<>Showing <strong>{firstVisibleOrder}–{lastVisibleOrder}</strong> of {pagination.total}</>}
              />
            )}
          </>
        )}
      </div>
    </StorefrontShell>
  );
}
