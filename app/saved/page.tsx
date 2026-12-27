
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Heart,
  RefreshCw,
  ShoppingBag,
} from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";
import { ProductGrid } from "@/components/storefront/ProductCard";
import { useSavedProductsSnapshot } from "@/components/storefront/saved-products";
import type { StorefrontProduct } from "@/components/storefront/product-model";
import { EmptyState, ErrorState, Notice, PageHeading } from "@/components/storefront/ui";

type ProductItem = {
  savedListingId: string;
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  priceMin: number | null;
  priceMax: number | null;
  rating: number | null;
  reviewCount: number;
  availability: string;
  imageUrl: string | null;
  category: string | null;
  businessId: string | null;
  businessName: string;
  area: string;
  verified: boolean;
  isAvailable: boolean;
};

type UnknownRecord = Record<string, unknown>;

const EMPTY_PRODUCTS: ProductItem[] = [];

function isRecord(value: unknown): value is UnknownRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const cleaned = value.trim();
  return cleaned.length > 0 ? cleaned : null;
}

function stringOrDefault(
  value: unknown,
  fallback: string,
): string {
  return stringOrNull(value) ?? fallback;
}

function numberOrNull(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return null;
  }

  return value;
}



function getImageUrl(
  value: unknown,
  fallback: unknown,
): string | null {
  const directUrl = stringOrNull(value);

  if (directUrl) {
    return directUrl;
  }

  if (!Array.isArray(fallback)) {
    return null;
  }

  for (const candidate of fallback) {
    if (!isRecord(candidate)) {
      continue;
    }

    const imageUrl = stringOrNull(candidate.url);

    if (imageUrl) {
      return imageUrl;
    }
  }

  return null;
}



/* -------------------------------------------------------------------------- */
/* NORMALIZE SAVED PRODUCTS                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The saved API returns product listings for the current release.
 * This page deliberately extracts products only.
 */
function normalizeSavedProducts(data: unknown): ProductItem[] {
  if (
    !isRecord(data) ||
    !Array.isArray(data.savedListings)
  ) {
    return [];
  }

  const products: ProductItem[] = [];

  for (const entry of data.savedListings) {
    if (!isRecord(entry)) {
      continue;
    }

    const savedListingId = stringOrNull(entry.id);

    if (!savedListingId || !isRecord(entry.product)) {
      // Ignore unsupported and invalid saved records.
      continue;
    }

    const product = entry.product;
    const productId = stringOrNull(product.id);

    if (!productId) {
      continue;
    }

    const business = isRecord(product.business)
      ? product.business
      : {};

    const location = isRecord(business.location)
      ? business.location
      : {};

    const category = isRecord(product.category)
      ? product.category
      : {};

    const productStatus = stringOrDefault(
      product.status,
      "",
    );

    const businessStatus = stringOrDefault(
      business.status,
      "ACTIVE",
    );

    const isAvailable =
      productStatus === "ACTIVE" &&
      product.deletedAt == null &&
      businessStatus === "ACTIVE" &&
      business.deletedAt == null;

    products.push({
      savedListingId,
      id: productId,

      name: stringOrDefault(
        product.name,
        "Product",
      ),

      description: stringOrNull(
        product.description,
      ),

      price: numberOrNull(product.price),
      priceMin: numberOrNull(product.priceMin),
      priceMax: numberOrNull(product.priceMax),
      rating: numberOrNull(product.rating) !== null && numberOrNull(product.rating)! <= 5 ? numberOrNull(product.rating) : null,
      reviewCount: Math.max(0, Math.floor(numberOrNull(product.reviewCount) ?? 0)),

      availability: stringOrDefault(
        product.availability,
        "ASK_SELLER",
      ),

      imageUrl: getImageUrl(
        product.imageUrl,
        product.images,
      ),

      category: stringOrNull(category.name),

      businessId: stringOrNull(business.id),

      businessName: stringOrDefault(
        business.name,
        "Local seller",
      ),

      area: stringOrDefault(
        location.area,
        "Location not listed",
      ),

      verified:
        business.verification === "VERIFIED",

      isAvailable,
    });
  }

  return products;
}

function toStorefrontProduct(item: ProductItem): StorefrontProduct {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    price: item.price ?? item.priceMin,
    originalPrice: null,
    rating: item.rating,
    reviewCount: item.reviewCount,
    stockQuantity: null,
    // The saved payload doesn't say whether delivery is set up, so cards link to
    // the product page (where the full buy box lives) instead of quick-adding.
    hasShippingMeasurements: false,
    availability: item.isAvailable
      ? item.availability === "AVAILABLE" || item.availability === "UNAVAILABLE"
        ? item.availability
        : "ASK_SELLER"
      : "UNAVAILABLE",
    imageUrl: item.imageUrl,
    category: item.category,
    area: item.area === "Location not listed" ? null : item.area,
    businessId: item.businessId,
    businessName: item.businessName,
    verified: item.verified,
  };
}

export default function SavedPage() {
  const [products, setProducts] =
    useState<ProductItem[]>(EMPTY_PRODUCTS);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [authRequired, setAuthRequired] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");


  const requestIdRef = useRef(0);

  /* ---------------------------------------------------------------------- */
  /* LOAD SAVED PRODUCTS                                                    */
  /* ---------------------------------------------------------------------- */

  const loadSavedItems = useCallback(
    async (signal?: AbortSignal) => {
      const requestId = ++requestIdRef.current;

      setError("");
      setRefreshing(true);

      try {
        const response = await fetch("/api/saved", {
          method: "GET",
          cache: "no-store",
          headers: {
            Accept: "application/json",
          },
          signal,
        });

        if (
          response.status === 401 ||
          response.status === 403
        ) {
          if (requestId === requestIdRef.current) {
            setAuthRequired(true);
            setProducts([]);
          }

          return;
        }

        if (!response.ok) {
          const data: unknown = await response
            .json()
            .catch(() => null);

          const message =
            isRecord(data) &&
            typeof data.error === "string"
              ? data.error
              : "Unable to load your saved products.";

          throw new Error(message);
        }

        const data: unknown = await response.json();

        const nextProducts = normalizeSavedProducts(data);

        if (
          signal?.aborted ||
          requestId !== requestIdRef.current
        ) {
          return;
        }

        setAuthRequired(false);
        setProducts(nextProducts);
      } catch (loadError) {
        if (
          signal?.aborted ||
          requestId !== requestIdRef.current
        ) {
          return;
        }

        console.error(
          "Saved products loading error:",
          loadError,
        );

        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load your saved products.",
        );
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [],
  );

  /* ---------------------------------------------------------------------- */
  /* INITIAL LOAD AND AUTOMATIC REFRESH                                     */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    const controller = new AbortController();

    void loadSavedItems(controller.signal);

    function refresh() {
      if (!document.hidden) {
        void loadSavedItems();
      }
    }

    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);

    document.addEventListener(
      "visibilitychange",
      refresh,
    );

    return () => {
      controller.abort();

      requestIdRef.current += 1;

      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);

      document.removeEventListener(
        "visibilitychange",
        refresh,
      );
    };
  }, [loadSavedItems]);

  /* ---------------------------------------------------------------------- */
  /* RETRY                                                                  */
  /* ---------------------------------------------------------------------- */

  function retryLoading() {
    setLoading(true);
    void loadSavedItems();
  }

  /* Cards toggle hearts through the shared store; hide items as soon as they are un-saved. */
  const savedState = useSavedProductsSnapshot();
  const visibleProducts = useMemo(
    () => (savedState.status === "ready" ? products.filter((item) => Boolean(savedState.map[item.id])) : products),
    [products, savedState],
  );
  const cardProducts = useMemo(() => visibleProducts.map(toStorefrontProduct), [visibleProducts]);
  const unavailableCount = visibleProducts.filter((item) => !item.isAvailable).length;

  return (
    <StorefrontShell>
      <PageHeading
        crumbs={[{ label: "Home", href: "/" }, { label: "Saved" }]}
        icon={<Heart />}
        title="Saved"
        subtitle={authRequired ? "Sign in to see the products you’ve saved." : loading ? "Loading your saved products…" : `${visibleProducts.length} ${visibleProducts.length === 1 ? "product" : "products"} saved for later`}
        actions={
          !authRequired ? (
            <button type="button" onClick={retryLoading} disabled={refreshing || loading} className="rm2-btn rm2-btn-quiet rm2-btn-sm">
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" /> Refresh
            </button>
          ) : undefined
        }
      />

      <div className="rm2-stack">
        {notice && <Notice tone="success" onDismiss={() => setNotice("")}>{notice}</Notice>}
        {error && !authRequired && products.length > 0 && <Notice tone="error" onDismiss={() => setError("")}>{error}</Notice>}
        {unavailableCount > 0 && (
          <Notice tone="warning">
            {unavailableCount} saved {unavailableCount === 1 ? "product is" : "products are"} no longer available. Tap the heart to remove {unavailableCount === 1 ? "it" : "them"}.
          </Notice>
        )}

        {authRequired ? (
          <EmptyState
            icon={<Heart />}
            title="Sign in to see your saved products"
            body="Save products while you browse and find them here on any device."
            action={
              <>
                <Link href="/buyer/login?callbackUrl=%2Fsaved" className="rm2-btn rm2-btn-primary">Sign in</Link>
                <Link href="/buyer/signup" className="rm2-btn rm2-btn-ghost">Create account</Link>
              </>
            }
          />
        ) : error && products.length === 0 && !loading ? (
          <ErrorState title="We couldn’t load your saved products" message={error} onRetry={retryLoading} />
        ) : !loading && visibleProducts.length === 0 ? (
          <EmptyState
            icon={<Heart />}
            title="Nothing saved yet"
            body="Tap the heart on any product to keep it here for later."
            action={<Link href="/shop" className="rm2-btn rm2-btn-primary"><ShoppingBag className="h-4 w-4" aria-hidden="true" /> Discover products <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>}
          />
        ) : (
          <ProductGrid products={loading ? [] : cardProducts} loading={loading} skeletonCount={14} showQuickAdd={false} />
        )}
      </div>
    </StorefrontShell>
  );
}
