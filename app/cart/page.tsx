"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  LoaderCircle,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";
import { EmptyState, ErrorState, Notice, PageHeading } from "@/components/storefront/ui";
import CartItem, { type CartItemData } from "@/components/cart/CartItem";
import CartSummary from "@/components/cart/CartSummary";

const MAX_QUANTITY_PER_PRODUCT = 50;
const MAX_ORDER_TOTAL = 2_147_483_647;
const CART_CHANGED_EVENT = "remarket-cart-changed";
const QUANTITY_DEBOUNCE_MS = 180;

type CartResponse = {
  items: CartItemData[];
  itemCount: number;
  subtotal: number;
  currency: string;
};

type CartGroup = {
  businessId: string;
  businessName: string;
  items: CartItemData[];
};

type QuantityQueueEntry = {
  desiredQuantity: number;
  confirmedQuantity: number;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(value: unknown, fallback: string | null = null): string | null {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim();
  return cleaned || fallback;
}

function getNumber(value: unknown, fallback: number | null = null): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function dispatchCartChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CART_CHANGED_EVENT));
  }
}

function parseCartResponse(value: unknown): CartResponse | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null;

  const items: CartItemData[] = value.items.flatMap((rawItem): CartItemData[] => {
    if (!isRecord(rawItem) || typeof rawItem.id !== "string") return [];
    if (
      !Number.isSafeInteger(rawItem.quantity) ||
      (rawItem.quantity as number) < 1 ||
      (rawItem.quantity as number) > MAX_QUANTITY_PER_PRODUCT
    ) return [];

    const quantity = rawItem.quantity as number;
    const rawProduct = isRecord(rawItem.product) ? rawItem.product : null;
    const rawBusiness = rawProduct && isRecord(rawProduct.business) ? rawProduct.business : null;
    const productId = typeof rawItem.productId === "string"
      ? rawItem.productId
      : getString(rawProduct?.id);
    if (!productId) return [];

    const productNotDeleted = rawProduct?.deletedAt === null || rawProduct?.deletedAt === undefined;
    const businessNotDeleted = rawBusiness?.deletedAt === null || rawBusiness?.deletedAt === undefined;
    const productAvailable = Boolean(
      rawProduct &&
      rawProduct.status === "ACTIVE" &&
      productNotDeleted &&
      rawProduct.availability === "AVAILABLE" &&
      rawBusiness?.status === "ACTIVE" &&
      businessNotDeleted,
    );

    const business: CartItemData["business"] = {
      id: getString(rawBusiness?.id, "unavailable-business")!,
      name: getString(rawBusiness?.name, "Business unavailable")!,
      status: getString(rawBusiness?.status, "INACTIVE")!,
      deletedAt: getString(rawBusiness?.deletedAt),
    };

    const rawImages = Array.isArray(rawProduct?.images) ? rawProduct.images : [];
    const firstImage = rawImages.find(isRecord);
    const imageUrl = getString(rawProduct?.imageUrl)
      ?? getString(firstImage?.imageUrl)
      ?? getString(firstImage?.url);

    const unitPrice = getNumber(rawProduct?.price);
    const rawOriginalPrice = getNumber(rawProduct?.originalPrice);
    const originalPrice = unitPrice !== null && unitPrice > 0 && rawOriginalPrice !== null && rawOriginalPrice > unitPrice
      ? rawOriginalPrice
      : null;
    const lineTotal = getNumber(rawItem.lineTotal);
    const purchasable = rawItem.purchasable === true && productAvailable;

    return [{
      id: rawItem.id,
      productId,
      name: getString(rawProduct?.name, "Product unavailable")!,
      description: getString(rawProduct?.description),
      unitPrice,
      originalPrice,
      quantity,
      lineTotal,
      availability: getString(rawProduct?.availability, "UNAVAILABLE")!,
      stockQuantity: getNumber(rawProduct?.stockQuantity),
      imageUrl,
      business,
      purchasable,
      unavailableReason: getString(rawItem.unavailableReason)
        ?? (purchasable ? null : "This product is no longer available."),
    }];
  });

  const calculatedItemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const calculatedSubtotal = items.reduce(
    (sum, item) => sum + (item.purchasable ? item.lineTotal ?? 0 : 0),
    0,
  );

  return {
    items,
    itemCount: typeof value.itemCount === "number" && Number.isSafeInteger(value.itemCount) && value.itemCount >= 0
      ? value.itemCount
      : calculatedItemCount,
    subtotal: calculatedSubtotal,
    currency: typeof value.currency === "string" ? value.currency : "NGN",
  };
}

function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

function calculateLineTotal(item: CartItemData, quantity: number): number | null {
  if (item.unitPrice === null) return null;
  const total = item.unitPrice * quantity;
  return Number.isSafeInteger(total) && total > 0 && total <= MAX_ORDER_TOTAL ? total : null;
}

export default function CartPage() {
  const router = useRouter();
  const [items, setItems] = useState<CartItemData[]>([]);
  const itemsRef = useRef<CartItemData[]>([]);
  const quantityQueueRef = useRef(new Map<string, QuantityQueueEntry>());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingQuantityIds, setPendingQuantityIds] = useState<Record<string, boolean>>({});
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [clearingCart, setClearingCart] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const commitItems = useCallback((next: CartItemData[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const markQuantityPending = useCallback((itemId: string, pending: boolean) => {
    setPendingQuantityIds((current) => {
      const next = { ...current };
      if (pending) next[itemId] = true;
      else delete next[itemId];
      return next;
    });
  }, []);

  const itemCount = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);
  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + (item.purchasable ? item.lineTotal ?? 0 : 0), 0),
    [items],
  );
  const unavailableCount = useMemo(() => items.filter((item) => !item.purchasable).length, [items]);
  const sellerCount = useMemo(() => new Set(items.map((item) => item.business.id)).size, [items]);
  const hasPendingQuantity = Object.keys(pendingQuantityIds).length > 0;

  const groupedItems = useMemo(() => {
    const groups = new Map<string, CartGroup>();
    for (const item of items) {
      const businessId = item.business?.id ?? "unavailable-business";
      if (!groups.has(businessId)) {
        groups.set(businessId, {
          businessId,
          businessName: item.business?.name ?? "Business unavailable",
          items: [],
        });
      }
      groups.get(businessId)?.items.push(item);
    }
    return Array.from(groups.values());
  }, [items]);

  const loadCart = useCallback(async (options?: { signal?: AbortSignal; background?: boolean }) => {
    const signal = options?.signal;
    const background = options?.background === true;
    if (background || itemsRef.current.length > 0) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/cart", {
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
        throw new Error(isRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : "Unable to load your cart.");
      }
      const parsed = parseCartResponse(payload);
      if (!parsed) throw new Error("The cart response could not be read.");
      if (signal?.aborted) return;
      commitItems(parsed.items);
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === "AbortError") return;
      console.error("Load cart error:", loadError);
      if (!signal?.aborted) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load your cart.");
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [commitItems, router]);

  useEffect(() => {
    const controller = new AbortController();
    void loadCart({ signal: controller.signal });
    return () => controller.abort();
  }, [loadCart]);

  useEffect(() => () => {
    for (const entry of quantityQueueRef.current.values()) {
      if (entry.timer) clearTimeout(entry.timer);
    }
    quantityQueueRef.current.clear();
  }, []);

  const refreshCart = useCallback(() => {
    if (refreshing || clearingCart || busyItemId !== null || hasPendingQuantity) return;
    void loadCart({ background: true });
  }, [busyItemId, clearingCart, hasPendingQuantity, loadCart, refreshing]);

  const flushQuantityUpdate = useCallback(async (itemId: string) => {
    const entry = quantityQueueRef.current.get(itemId);
    if (!entry || entry.inFlight) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }

    const requestedQuantity = entry.desiredQuantity;
    entry.inFlight = true;

    try {
      const response = await fetch(`/api/cart/items/${encodeURIComponent(itemId)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ quantity: requestedQuantity }),
      });

      if (response.status === 401 || response.status === 403) {
        quantityQueueRef.current.delete(itemId);
        markQuantityPending(itemId, false);
        router.replace("/buyer/login");
        return;
      }

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(isRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : "Unable to update the quantity.");
      }

      const returnedItem = isRecord(payload) && isRecord(payload.item) ? payload.item : null;
      const confirmedQuantity = returnedItem && Number.isSafeInteger(returnedItem.quantity)
        && (returnedItem.quantity as number) >= 1
        ? returnedItem.quantity as number
        : requestedQuantity;
      entry.confirmedQuantity = confirmedQuantity;
      entry.inFlight = false;

      // A shopper may have tapped + or - while the request was in flight.
      // Send only the latest desired value, in sequence, without a second GET.
      if (entry.desiredQuantity !== requestedQuantity) {
        void flushQuantityUpdate(itemId);
        return;
      }

      quantityQueueRef.current.delete(itemId);
      markQuantityPending(itemId, false);
      setFeedback("Cart updated.");
      setError("");
      dispatchCartChanged();
    } catch (updateError) {
      entry.inFlight = false;
      if (entry.desiredQuantity !== requestedQuantity) {
        // The failed request was superseded by a newer tap. Try the latest value.
        void flushQuantityUpdate(itemId);
        return;
      }

      const rollbackQuantity = entry.confirmedQuantity;
      commitItems(itemsRef.current.map((item) => item.id === itemId
        ? { ...item, quantity: rollbackQuantity, lineTotal: calculateLineTotal(item, rollbackQuantity) }
        : item));
      quantityQueueRef.current.delete(itemId);
      markQuantityPending(itemId, false);
      setError(updateError instanceof Error ? updateError.message : "Unable to update this item.");
    }
  }, [commitItems, markQuantityPending, router]);

  const updateQuantity = useCallback((itemId: string, quantity: number) => {
    if (clearingCart || busyItemId !== null) return;
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY_PER_PRODUCT) return;

    const currentItem = itemsRef.current.find((item) => item.id === itemId);
    if (!currentItem) return;
    const maxQuantity = currentItem.stockQuantity === null
      ? MAX_QUANTITY_PER_PRODUCT
      : Math.min(MAX_QUANTITY_PER_PRODUCT, currentItem.stockQuantity);
    if (quantity > maxQuantity || (quantity > currentItem.quantity && !currentItem.purchasable)) return;

    const entry = quantityQueueRef.current.get(itemId) ?? {
      desiredQuantity: currentItem.quantity,
      confirmedQuantity: currentItem.quantity,
      timer: null,
      inFlight: false,
    };
    entry.desiredQuantity = quantity;
    if (entry.timer) clearTimeout(entry.timer);
    quantityQueueRef.current.set(itemId, entry);

    commitItems(itemsRef.current.map((item) => item.id === itemId
      ? { ...item, quantity, lineTotal: calculateLineTotal(item, quantity) }
      : item));
    markQuantityPending(itemId, true);
    setError("");
    setFeedback("");

    // Debounce fast repeated taps and submit the final chosen quantity.
    entry.timer = setTimeout(() => {
      entry.timer = null;
      void flushQuantityUpdate(itemId);
    }, QUANTITY_DEBOUNCE_MS);
  }, [busyItemId, clearingCart, commitItems, flushQuantityUpdate, markQuantityPending]);

  const removeItem = useCallback(async (itemId: string) => {
    if (busyItemId || clearingCart || pendingQuantityIds[itemId]) return;
    const snapshot = itemsRef.current;
    const itemIndex = snapshot.findIndex((item) => item.id === itemId);
    if (itemIndex < 0) return;
    const removedItem = snapshot[itemIndex];

    setBusyItemId(itemId);
    setError("");
    setFeedback("");
    commitItems(snapshot.filter((item) => item.id !== itemId));

    try {
      const response = await fetch(`/api/cart/items/${encodeURIComponent(itemId)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(isRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : "Unable to remove this item.");
      }
      setFeedback("Product removed from your cart.");
      dispatchCartChanged();
    } catch (removeError) {
      const restored = [...itemsRef.current];
      restored.splice(Math.min(itemIndex, restored.length), 0, removedItem);
      commitItems(restored);
      setError(removeError instanceof Error ? removeError.message : "Unable to remove this product.");
    } finally {
      setBusyItemId(null);
    }
  }, [busyItemId, clearingCart, commitItems, pendingQuantityIds, router]);

  const clearCart = useCallback(async () => {
    if (clearingCart || busyItemId || itemsRef.current.length === 0 || hasPendingQuantity) return;
    if (!window.confirm("Are you sure you want to remove all products from your cart?")) return;

    const previousItems = itemsRef.current;
    setClearingCart(true);
    setError("");
    setFeedback("");
    commitItems([]);

    try {
      const response = await fetch("/api/cart", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(isRecord(payload) && typeof payload.error === "string"
          ? payload.error
          : "Unable to clear your cart.");
      }
      setFeedback("Your cart has been cleared.");
      dispatchCartChanged();
    } catch (clearError) {
      commitItems(previousItems);
      setError(clearError instanceof Error ? clearError.message : "Unable to clear your cart.");
    } finally {
      setClearingCart(false);
    }
  }, [busyItemId, clearingCart, commitItems, hasPendingQuantity, router]);

  const isEmpty = items.length === 0;
  const canCheckout = !isEmpty && unavailableCount === 0 && Number.isSafeInteger(subtotal) && subtotal > 0 && !hasPendingQuantity;

  if (loading) {
    return (
      <StorefrontShell footer="compact" cartDrawer={false}>
        <PageHeading title="Your cart" subtitle="Loading your cart…" />
        <div className="rm2-cart-layout" role="status" aria-busy="true" aria-label="Loading your cart">
          <div className="rm2-panel">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="rm2-line">
                <span className="rm2-line-img rm2-shimmer" />
                <div className="rm2-line-body gap-2">
                  <span className="rm2-shimmer block h-4 w-3/4 rounded-lg" />
                  <span className="rm2-shimmer block h-4 w-24 rounded-lg" />
                  <span className="rm2-shimmer mt-auto block h-8 w-28 rounded-full" />
                </div>
              </div>
            ))}
          </div>
          <span className="rm2-shimmer block h-[260px] rounded-[20px]" />
        </div>
      </StorefrontShell>
    );
  }

  return (
    <StorefrontShell footer="compact" cartDrawer={false} stickyBar={!isEmpty}>
      <PageHeading
        crumbs={[{ label: "Home", href: "/" }, { label: "Cart" }]}
        title={<>Your cart{!isEmpty && <span className="ml-2 align-middle text-[15px] font-bold text-[var(--rm2-muted)]">({itemCount})</span>}</>}
        subtitle={isEmpty ? undefined : `${itemCount} ${itemCount === 1 ? "item" : "items"} from ${sellerCount} ${sellerCount === 1 ? "seller" : "sellers"}`}
        actions={
          !isEmpty ? (
            <>
              <button
                type="button"
                onClick={refreshCart}
                disabled={refreshing || clearingCart || busyItemId !== null || hasPendingQuantity}
                className="rm2-btn rm2-btn-quiet rm2-btn-sm"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /> Refresh
              </button>
              <button
                type="button"
                onClick={clearCart}
                disabled={clearingCart || busyItemId !== null || hasPendingQuantity}
                className="rm2-btn rm2-btn-quiet rm2-btn-sm"
              >
                {clearingCart ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Clear cart
              </button>
            </>
          ) : undefined
        }
      />

      <div className="rm2-stack">
        {error && <Notice tone="error" onDismiss={() => setError("")}>{error}</Notice>}
        {feedback && <Notice tone="success" onDismiss={() => setFeedback("")}>{feedback}</Notice>}
        {unavailableCount > 0 && !isEmpty && (
          <Notice tone="warning">
            <strong>Some products are unavailable.</strong> {unavailableCount} {unavailableCount === 1 ? "product is" : "products are"} left out of your total. Remove {unavailableCount === 1 ? "it" : "them"} to check out.
          </Notice>
        )}

        {isEmpty ? (
          error ? (
            <ErrorState title="Your cart couldn’t be loaded" message="Check your connection and try again." onRetry={refreshCart} />
          ) : (
            <EmptyState
              icon={<ShoppingBag />}
              title="Your cart is empty"
              body="Find something you like from businesses near you and add it here."
              action={
                <>
                  <Link href="/shop" className="rm2-btn rm2-btn-primary">Start shopping <ArrowRight className="h-4 w-4" /></Link>
                  <Link href="/saved" className="rm2-btn rm2-btn-ghost">View saved</Link>
                </>
              }
            />
          )
        ) : (
          <div className="rm2-cart-layout">
            <div className="rm2-stack min-w-0">
              {groupedItems.map((group) => (
                <section key={group.businessId} className="rm2-panel overflow-hidden rm2-fade-in" aria-label={`Items from ${group.businessName}`}>
                  <header className="rm2-store-head">
                    <span className="rm2-store-icon"><Store aria-hidden="true" /></span>
                    <h2 className="rm2-store-name">
                      {group.businessId !== "unavailable-business" ? (
                        <Link href={`/seller/${encodeURIComponent(group.businessId)}`}>{group.businessName}</Link>
                      ) : group.businessName}
                    </h2>
                    <span className="text-[12px] font-semibold text-[var(--rm2-muted)]">
                      {group.items.length} {group.items.length === 1 ? "item" : "items"}
                    </span>
                  </header>
                  {group.items.map((item) => (
                    <CartItem
                      key={item.id}
                      item={item}
                      busy={busyItemId === item.id || clearingCart}
                      quantityPending={Boolean(pendingQuantityIds[item.id])}
                      onQuantityChange={updateQuantity}
                      onRemove={removeItem}
                    />
                  ))}
                </section>
              ))}

              <Link href="/shop" className="rm2-link"><ArrowLeft /> Continue shopping</Link>
            </div>

            <aside className="rm2-cart-aside rm2-stack">
              <section className="rm2-panel rm2-panel--pad" aria-labelledby="cart-summary-heading">
                <h2 id="cart-summary-heading" className="rm2-panel-title mb-4">Order summary</h2>
                <div aria-busy={hasPendingQuantity} className={hasPendingQuantity ? "pointer-events-none opacity-60 transition-opacity" : "transition-opacity"}>
                  <CartSummary itemCount={itemCount} subtotal={subtotal} unavailableCount={unavailableCount} />
                </div>
                {hasPendingQuantity && <p className="mt-2 text-center text-[12px] text-[var(--rm2-orange-700)]">Saving your quantity changes…</p>}
              </section>
              <section className="rm2-panel rm2-panel--pad">
                <ul className="rm2-assure" role="list">
                  <li><Store aria-hidden="true" /><span><strong>Grouped by seller</strong>Each seller ships their own parcel.</span></li>
                  <li><Truck aria-hidden="true" /><span><strong>Delivery at checkout</strong>Compare couriers for your address before paying.</span></li>
                  <li><Package aria-hidden="true" /><span><strong>Stock re-checked</strong>Prices and availability are confirmed at checkout.</span></li>
                </ul>
              </section>
            </aside>
          </div>
        )}
      </div>

      {!isEmpty && (
        <div className="rm2-checkoutbar" role="region" aria-label="Cart total">
          <div className="rm2-checkoutbar-total">
            <p>Total ({itemCount} {itemCount === 1 ? "item" : "items"}) · before delivery</p>
            <strong>{formatNaira(subtotal)}</strong>
          </div>
          {canCheckout ? (
            <Link href="/checkout" className="rm2-btn rm2-btn-primary">Checkout <ArrowRight className="h-4 w-4" /></Link>
          ) : (
            <button type="button" disabled className="rm2-btn rm2-btn-primary">
              {hasPendingQuantity ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
              {hasPendingQuantity ? "Saving…" : "Checkout"}
            </button>
          )}
        </div>
      )}
    </StorefrontShell>
  );
}
