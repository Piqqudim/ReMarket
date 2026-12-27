"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Heart, LoaderCircle, Minus, Plus, ShoppingCart, Store, Zap } from "lucide-react";

import { showToast } from "@/components/storefront/Toaster";
import { toggleSavedProduct, useSavedProduct } from "@/components/storefront/saved-products";

type Availability = "AVAILABLE" | "ASK_SELLER" | "UNAVAILABLE";

type AddToCartButtonProps = {
  productId: string;
  availability: Availability;
  /** Current selling price only. Never pass originalPrice here. */
  price: number | null;
  stockQuantity?: number | null;
  isPurchaseReady?: boolean;
  hasShippingMeasurements?: boolean;
  compact?: boolean;
  /** Product page: quantity + Add to cart + Buy now, plus a pinned mobile buy bar. */
  showBuyBar?: boolean;
  /** Used by the mobile buy bar's "Store" shortcut. */
  sellerHref?: string;
};

const MAX_QUANTITY = 50;
const CART_CHANGED_EVENT = "remarket-cart-changed";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getSafeStockQuantity(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  return value;
}

function getApiError(value: unknown): string {
  return isRecord(value) && typeof value.error === "string"
    ? value.error
    : "Unable to add this product to your cart. Please try again.";
}

export default function AddToCartButton({
  productId,
  availability,
  price,
  stockQuantity = null,
  isPurchaseReady = true,
  hasShippingMeasurements = true,
  compact = false,
  showBuyBar = false,
  sellerHref,
}: AddToCartButtonProps) {
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const [pendingAction, setPendingAction] = useState<"add" | "buy" | null>(null);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const { saved, busy: saving } = useSavedProduct(productId);
  const loading = pendingAction !== null;

  const hasExplicitStock = stockQuantity !== null && stockQuantity !== undefined;
  const hasInvalidStock = hasExplicitStock && getSafeStockQuantity(stockQuantity) === null;
  const safeStock = hasInvalidStock ? 0 : getSafeStockQuantity(stockQuantity);
  const hasValidPrice = typeof price === "number" && Number.isSafeInteger(price) && price > 0;
  const outOfStock = safeStock !== null && safeStock <= 0 && !hasInvalidStock;
  const unavailable = availability === "UNAVAILABLE";
  const canPurchase =
    isPurchaseReady && availability === "AVAILABLE" && hasValidPrice && !outOfStock && !unavailable && !hasInvalidStock;

  const maxQuantity = safeStock === null ? MAX_QUANTITY : Math.min(MAX_QUANTITY, safeStock);
  const selectedQuantity = Math.min(Math.max(1, quantity), Math.max(1, maxQuantity));

  function changeQuantity(nextQuantity: number) {
    setQuantity(Math.min(Math.max(1, nextQuantity), maxQuantity));
    setSuccess(false);
    setError("");
  }

  async function addToCart(mode: "add" | "buy" = "add") {
    if (!canPurchase || loading || selectedQuantity < 1 || selectedQuantity > maxQuantity) return;

    setPendingAction(mode);
    setError("");
    setSuccess(false);

    try {
      const response = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ productId, quantity: selectedQuantity }),
      });
      const payload: unknown = await response.json().catch(() => null);

      if (response.status === 401 || response.status === 403) {
        const callbackUrl = `/product/${encodeURIComponent(productId)}`;
        router.push(`/buyer/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      if (!response.ok) throw new Error(getApiError(payload));

      // Notify the header badge and the slide-over cart.
      window.dispatchEvent(new Event(CART_CHANGED_EVENT));

      if (mode === "buy") {
        router.push("/cart");
        return;
      }

      setSuccess(true);
      showToast({ kind: "success", message: "Added to your cart", action: { label: "View cart", href: "/cart" } });
      router.refresh();
    } catch (requestError) {
      const message = requestError instanceof Error ? requestError.message : "Something went wrong. Please try again.";
      setError(message);
      showToast({ kind: "error", message });
    } finally {
      setPendingAction(null);
    }
  }

  async function toggleSaved() {
    const result = await toggleSavedProduct(productId);
    if (result.ok) {
      showToast(result.saved ? { kind: "success", message: "Saved for later", action: { label: "View saved", href: "/saved" } } : { message: "Removed from saved" });
    } else {
      showToast({
        kind: "error",
        message: result.message,
        action: result.status === 401 ? { label: "Sign in", href: `/buyer/login?callbackUrl=${encodeURIComponent(`/product/${productId}`)}` } : undefined,
      });
    }
  }

  const saveButton = showBuyBar ? (
    <button
      type="button"
      onClick={() => void toggleSaved()}
      aria-pressed={saved}
      aria-busy={saving || undefined}
      className="rm2-buybar-icon"
    >
      <Heart aria-hidden="true" />
      {saved ? "Saved" : "Save"}
    </button>
  ) : null;

  if (!canPurchase) {
    const title = hasInvalidStock
      ? "Stock information unavailable"
      : outOfStock
        ? "Currently out of stock"
        : unavailable
          ? "Currently unavailable"
          : availability === "ASK_SELLER"
            ? "Ask the seller to confirm availability"
            : !hasValidPrice
              ? "Fixed price required"
              : !hasShippingMeasurements
                ? "Delivery details incomplete"
                : "Online checkout unavailable";
    const message = hasInvalidStock
      ? "The available stock information could not be confirmed. Please contact the seller."
      : outOfStock
        ? "This product cannot currently be added to your cart. Save it and check back soon."
        : unavailable
          ? "The seller has marked this product as unavailable."
          : availability === "ASK_SELLER"
            ? "Availability needs to be confirmed with the seller before online checkout."
            : !hasValidPrice
              ? "A valid fixed selling price is required before this product can be purchased online."
              : !hasShippingMeasurements
                ? "The seller needs to complete the package measurements before delivery checkout."
                : "This product is not currently eligible for online checkout.";

    return (
      <>
        <div className="rm2-unavailable">
          <p>{title}</p>
          <p>{message}</p>
        </div>
        {showBuyBar && (
          <div className="rm2-buybar" role="region" aria-label="Product actions">
            {sellerHref && (
              <Link href={sellerHref} className="rm2-buybar-icon"><Store aria-hidden="true" />Store</Link>
            )}
            {saveButton}
            <button type="button" disabled className="rm2-btn rm2-btn-ghost">{outOfStock ? "Out of stock" : "Not available online"}</button>
          </div>
        )}
      </>
    );
  }

  if (compact) {
    return (
      <div className="mt-3 space-y-2">
        <button
          type="button"
          onClick={() => void addToCart()}
          disabled={loading || selectedQuantity > maxQuantity || maxQuantity < 1}
          className="rm2-btn rm2-btn-primary rm2-btn-block"
          aria-label="Add this product to cart"
        >
          {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
          {loading ? "Adding…" : success ? "Added to cart" : "Add to cart"}
        </button>
        {error && <p role="alert" className="text-xs leading-5 text-red-700">{error}</p>}
      </div>
    );
  }

  const quantityControl = (size: "md" | "sm") => (
    <div className={`rm2-qty ${size === "sm" ? "rm2-qty--sm" : ""}`} role="group" aria-label="Quantity">
      <button type="button" onClick={() => changeQuantity(selectedQuantity - 1)} disabled={loading || selectedQuantity <= 1} aria-label="Decrease quantity">
        <Minus aria-hidden="true" />
      </button>
      <output aria-live="polite" aria-label={`Quantity ${selectedQuantity}`}>{selectedQuantity}</output>
      <button type="button" onClick={() => changeQuantity(selectedQuantity + 1)} disabled={loading || selectedQuantity >= maxQuantity} aria-label="Increase quantity">
        <Plus aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <section className="rm2-buybox" aria-label="Purchase this product">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {quantityControl("md")}
        {safeStock !== null && (
          <p className={`text-[13px] font-semibold ${safeStock <= 5 ? "text-[#b54708]" : "text-[var(--rm2-muted)]"}`}>
            {safeStock <= 5 ? `Only ${safeStock} left` : `${safeStock.toLocaleString("en-NG")} in stock`}
          </p>
        )}
      </div>

      <div className="rm2-buy-actions">
        <button
          type="button"
          onClick={() => void addToCart("add")}
          disabled={loading || selectedQuantity > maxQuantity || maxQuantity < 1}
          className="rm2-btn rm2-btn-soft"
        >
          {pendingAction === "add" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : success ? <CheckCircle2 className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
          {pendingAction === "add" ? "Adding…" : success ? "Added" : "Add to cart"}
        </button>
        <button
          type="button"
          onClick={() => void addToCart("buy")}
          disabled={loading || selectedQuantity > maxQuantity || maxQuantity < 1}
          className="rm2-btn rm2-btn-primary"
        >
          {pendingAction === "buy" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
          {pendingAction === "buy" ? "One moment…" : "Buy now"}
        </button>
      </div>

      {error && <p role="alert" className="rm2-notice" data-tone="error">{error}</p>}
      {success && (
        <p role="status" className="rm2-notice" data-tone="success">
          <span className="flex-1">Added to your cart.</span>
          <Link href="/cart" className="inline-flex items-center gap-1 font-extrabold">
            View cart <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </p>
      )}

      <p className="rm2-fineprint">Stock is checked again when your cart is updated and at checkout. Adding a product doesn&apos;t reserve it.</p>

      {showBuyBar && (
        <div className="rm2-buybar" role="region" aria-label="Product actions">
          {sellerHref && (
            <Link href={sellerHref} className="rm2-buybar-icon"><Store aria-hidden="true" />Store</Link>
          )}
          {saveButton}
          <button
            type="button"
            onClick={() => void addToCart("add")}
            disabled={loading || selectedQuantity > maxQuantity || maxQuantity < 1}
            className="rm2-btn rm2-btn-soft"
          >
            {pendingAction === "add" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : "Add to cart"}
          </button>
          <button
            type="button"
            onClick={() => void addToCart("buy")}
            disabled={loading || selectedQuantity > maxQuantity || maxQuantity < 1}
            className="rm2-btn rm2-btn-primary"
          >
            {pendingAction === "buy" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : `Buy now${selectedQuantity > 1 ? ` (${selectedQuantity})` : ""}`}
          </button>
        </div>
      )}
    </section>
  );
}
