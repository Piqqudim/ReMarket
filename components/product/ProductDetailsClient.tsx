"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  MapPin,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import AddToCartButton from "@/components/cart/AddToCartButton";
import ProductReviewsPanel from "@/components/product/ProductReviewsPanel";
import ProductDeliveryEstimate from "@/components/product/ProductDeliveryEstimate";
import MobileBottomNav from "@/components/layout/MobileBottomNav";
import SiteHeader from "@/components/layout/SiteHeader";

type ProductAvailability = "AVAILABLE" | "ASK_SELLER" | "UNAVAILABLE";

type ProductImage = { id: string; url: string; sortOrder: number };
type ProductCategory = { id: string; name: string; parent?: { id: string; name: string } | null } | null;
type PublicContact = { id: string; label: string; phone: string; whatsappEnabled: boolean };
type RelatedProduct = {
  id: string;
  name: string;
  price: number | null;
  originalPrice: number | null;
  imageUrl: string | null;
  availability: ProductAvailability;
  stockQuantity: number | null;
  category: ProductCategory;
};
type ProductDetails = {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  originalPrice: number | null;
  stockQuantity: number | null;
  availability: ProductAvailability;
  imageUrl: string | null;
  shippingWeightKg: number | null;
  shippingLengthCm: number | null;
  shippingWidthCm: number | null;
  shippingHeightCm: number | null;
  rating: number | null;
  reviewCount: number;
  hasShippingMeasurements: boolean;
  isPurchaseReady: boolean;
  category: ProductCategory;
  images: ProductImage[];
  seller: {
    id: string;
    name: string;
    ownerName: string | null;
    description: string | null;
    imageUrl: string | null;
    verification: string;
    verified: boolean;
    location: { area: string; street?: string | null; address?: string | null } | null;
    publicContacts: PublicContact[];
  };
};

type ProductResponse = { product?: ProductDetails | null; relatedProducts?: RelatedProduct[]; error?: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatNaira(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Price not listed";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(value);
}

function safeProduct(value: unknown): ProductDetails | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return null;
  const seller = isRecord(value.seller) ? value.seller : null;
  if (!seller || typeof seller.id !== "string" || typeof seller.name !== "string") return null;
  const availability = value.availability === "AVAILABLE" || value.availability === "UNAVAILABLE"
    ? value.availability
    : "ASK_SELLER";
  const images = Array.isArray(value.images)
    ? value.images.flatMap((item, index) => {
        if (!isRecord(item) || typeof item.url !== "string") return [];
        return [{ id: typeof item.id === "string" ? item.id : `image-${index}`, url: item.url, sortOrder: typeof item.sortOrder === "number" ? item.sortOrder : index }];
      })
    : [];
  const location = isRecord(seller.location) && typeof seller.location.area === "string"
    ? {
        area: seller.location.area,
        street: typeof seller.location.street === "string" ? seller.location.street : null,
        address: typeof seller.location.address === "string" ? seller.location.address : null,
      }
    : null;
  const publicContacts = Array.isArray(seller.publicContacts)
    ? seller.publicContacts.flatMap((item) => {
        if (!isRecord(item) || typeof item.id !== "string" || typeof item.label !== "string" || typeof item.phone !== "string") return [];
        return [{ id: item.id, label: item.label, phone: item.phone, whatsappEnabled: item.whatsappEnabled === true }];
      })
    : [];
  const categoryRaw = isRecord(value.category) ? value.category : null;
  const category: ProductCategory = categoryRaw && typeof categoryRaw.id === "string" && typeof categoryRaw.name === "string"
    ? { id: categoryRaw.id, name: categoryRaw.name, parent: isRecord(categoryRaw.parent) && typeof categoryRaw.parent.id === "string" && typeof categoryRaw.parent.name === "string" ? { id: categoryRaw.parent.id, name: categoryRaw.parent.name } : null }
    : null;
  const price = typeof value.price === "number" && Number.isFinite(value.price) ? value.price : null;
  const originalPrice = typeof value.originalPrice === "number" && Number.isFinite(value.originalPrice) ? value.originalPrice : null;
  const rating = typeof value.rating === "number" && Number.isFinite(value.rating) ? value.rating : null;
  return {
    id: value.id,
    name: value.name,
    description: typeof value.description === "string" ? value.description : null,
    price,
    originalPrice,
    stockQuantity: typeof value.stockQuantity === "number" && Number.isSafeInteger(value.stockQuantity) ? value.stockQuantity : null,
    availability,
    imageUrl: typeof value.imageUrl === "string" ? value.imageUrl : null,
    shippingWeightKg: typeof value.shippingWeightKg === "number" && Number.isFinite(value.shippingWeightKg) && value.shippingWeightKg > 0 ? value.shippingWeightKg : null,
    shippingLengthCm: typeof value.shippingLengthCm === "number" && Number.isFinite(value.shippingLengthCm) && value.shippingLengthCm > 0 ? value.shippingLengthCm : null,
    shippingWidthCm: typeof value.shippingWidthCm === "number" && Number.isFinite(value.shippingWidthCm) && value.shippingWidthCm > 0 ? value.shippingWidthCm : null,
    shippingHeightCm: typeof value.shippingHeightCm === "number" && Number.isFinite(value.shippingHeightCm) && value.shippingHeightCm > 0 ? value.shippingHeightCm : null,
    rating,
    reviewCount: typeof value.reviewCount === "number" && Number.isSafeInteger(value.reviewCount) ? value.reviewCount : 0,
    hasShippingMeasurements: value.hasShippingMeasurements === true,
    isPurchaseReady: value.isPurchaseReady === true,
    category,
    images,
    seller: {
      id: seller.id,
      name: seller.name,
      ownerName: typeof seller.ownerName === "string" ? seller.ownerName : null,
      description: typeof seller.description === "string" ? seller.description : null,
      imageUrl: typeof seller.imageUrl === "string" ? seller.imageUrl : null,
      verification: typeof seller.verification === "string" ? seller.verification : "UNVERIFIED",
      verified: seller.verified === true,
      location,
      publicContacts,
    },
  };
}

function safeRelated(value: unknown): RelatedProduct[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.name !== "string") return [];
    const categoryRaw = isRecord(item.category) ? item.category : null;
    const category: ProductCategory = categoryRaw && typeof categoryRaw.id === "string" && typeof categoryRaw.name === "string"
      ? { id: categoryRaw.id, name: categoryRaw.name }
      : null;
    return [{
      id: item.id,
      name: item.name,
      price: typeof item.price === "number" ? item.price : null,
      originalPrice: typeof item.originalPrice === "number" ? item.originalPrice : null,
      imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : null,
      availability: item.availability === "AVAILABLE" || item.availability === "UNAVAILABLE" ? item.availability : "ASK_SELLER",
      stockQuantity: typeof item.stockQuantity === "number" ? item.stockQuantity : null,
      category,
    }];
  });
}



export default function ProductDetailsClient({ productId }: { productId: string }) {
  const [product, setProduct] = useState<ProductDetails | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const [related, setRelated] = useState<RelatedProduct[]>([]);
  const [selectedImage, setSelectedImage] = useState(0);
  const [isImageViewerOpen, setIsImageViewerOpen] = useState(false);
  const [imageZoom, setImageZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/products/${encodeURIComponent(productId)}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message = isRecord(payload) && typeof payload.error === "string" ? payload.error : "We could not load this product.";
          throw new Error(message);
        }
        if (!isRecord(payload)) throw new Error("The server returned an invalid product response.");
        const parsed = safeProduct(payload.product);
        if (!parsed) throw new Error("This product is unavailable or its details are incomplete.");
        if (controller.signal.aborted) return;
        setProduct(parsed);
        setRelated(safeRelated(payload.relatedProducts));
        setSelectedImage(0);
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load this product.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [productId, retryVersion]);

  const images = useMemo(() => {
    if (!product) return [];
    const ordered = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder);
    if (ordered.length) return ordered;
    return product.imageUrl ? [{ id: "cover", url: product.imageUrl, sortOrder: 0 }] : [];
  }, [product]);

  const selected = images[selectedImage] ?? images[0];

  // Keep the page in place while the image viewer is open and support keyboard controls.
  useEffect(() => {
    if (!isImageViewerOpen) return;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsImageViewerOpen(false);
      } else if (event.key === "ArrowLeft" && images.length > 1) {
        setSelectedImage((current) => (current - 1 + images.length) % images.length);
        setImageZoom(1);
      } else if (event.key === "ArrowRight" && images.length > 1) {
        setSelectedImage((current) => (current + 1) % images.length);
        setImageZoom(1);
      } else if (event.key === "+" || event.key === "=") {
        setImageZoom((current) => Math.min(4, current + 0.5));
      } else if (event.key === "-") {
        setImageZoom((current) => Math.max(1, current - 0.5));
      } else if (event.key === "0") {
        setImageZoom(1);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [isImageViewerOpen, images.length]);

  const discount = product?.price !== null && product?.price !== undefined && product?.originalPrice !== null && product?.originalPrice !== undefined && product.originalPrice > product.price
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : null;

  return (
    <div className="rm-storefront min-h-dvh bg-[var(--rm-page)] pb-28 lg:pb-10">
      <SiteHeader searchMode="PRODUCTS" />
      <main id="main-content" className="rm-container py-4 sm:py-7 lg:py-8">
        <Link
          href="/shop"
          className="rm-text-link mb-4 inline-flex min-h-9 items-center gap-2 text-xs sm:mb-6 sm:text-sm"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to products
        </Link>

        {loading ? (
          <div
            role="status"
            aria-busy="true"
            className="rm-panel flex min-h-[420px] items-center justify-center gap-3 text-sm text-[var(--rm-muted)]"
          >
            <RefreshCw className="h-5 w-5 animate-spin text-[var(--rm-coral)]" aria-hidden="true" />
            Loading product details…
          </div>
        ) : error || !product ? (
          <section
            className="rm-panel mx-auto flex min-h-[360px] max-w-2xl flex-col items-center justify-center px-6 py-12 text-center"
            role="alert"
          >
            <PackageCheck className="h-10 w-10 text-[var(--rm-coral)]" aria-hidden="true" />
            <h1 className="mt-4 text-xl font-extrabold text-[var(--rm-ink)]">Product unavailable</h1>
            <p className="mt-2 max-w-md text-sm leading-6 text-[var(--rm-muted)]">
              {error || "This product could not be found."}
            </p>
            <button
              type="button"
              onClick={() => setRetryVersion((version) => version + 1)}
              className="rm-button rm-button-primary mt-5"
            >
              Try again
            </button>
            <Link href="/shop" className="rm-text-link mt-4">Browse products</Link>
          </section>
        ) : (
          <>
            {/* Product gallery and purchase information */}
            <div className="grid min-w-0 items-start gap-5 sm:gap-7 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)] lg:gap-9 xl:gap-12">
              <section
                className="min-w-0 lg:sticky lg:top-[calc(var(--rm-header-height)+1.25rem)] lg:self-start"
                aria-label="Product images"
              >
                <div className="overflow-hidden rounded-2xl border border-[var(--rm-border)] bg-white shadow-[var(--rm-shadow-card)] sm:rounded-3xl">
                  <div className="relative aspect-square w-full overflow-hidden bg-white">
                    {selected ? (
                      <button
                        type="button"
                        onClick={() => {
                          setImageZoom(1);
                          setIsImageViewerOpen(true);
                        }}
                        aria-label={`Open ${product.name} image in zoom viewer`}
                        className="absolute inset-0 z-0 block h-full w-full cursor-zoom-in border-0 bg-transparent p-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rm-coral)]"
                      >
                        <img
                          src={selected.url}
                          alt={product.name}
                          decoding="async"
                          fetchPriority="high"
                          className="block h-full w-full object-cover object-center"
                        />
                        <span className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-2 text-[10px] font-semibold text-white shadow sm:bottom-4 sm:left-4 sm:text-xs">
                          <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                          Click to zoom
                        </span>
                      </button>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--rm-surface-muted)] text-[var(--rm-muted)]">
                        <ImageIcon className="h-12 w-12" aria-hidden="true" />
                        <span className="text-xs">No product image</span>
                      </div>
                    )}

                    {images.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="Previous product image"
                          onClick={() => setSelectedImage((current) => (current - 1 + images.length) % images.length)}
                          className="absolute left-2.5 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-[var(--rm-border)] bg-white/95 text-[var(--rm-ink)] shadow-md transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rm-coral)] sm:left-4 sm:h-11 sm:w-11"
                        >
                          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Next product image"
                          onClick={() => setSelectedImage((current) => (current + 1) % images.length)}
                          className="absolute right-2.5 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-[var(--rm-border)] bg-white/95 text-[var(--rm-ink)] shadow-md transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rm-coral)] sm:right-4 sm:h-11 sm:w-11"
                        >
                          <ChevronRight className="h-5 w-5" aria-hidden="true" />
                        </button>
                      </>
                    )}

                    {images.length > 1 && (
                      <span className="absolute bottom-3 right-3 z-10 rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-white sm:bottom-4 sm:right-4">
                        {selectedImage + 1} / {images.length}
                      </span>
                    )}
                  </div>

                  {images.length > 1 && (
                    <div
                      className="flex gap-2 overflow-x-auto border-t border-[var(--rm-border)] bg-white p-2.5 sm:gap-3 sm:p-3"
                      aria-label="Choose product image"
                    >
                      {images.map((image, index) => (
                        <button
                          key={image.id}
                          type="button"
                          onClick={() => setSelectedImage(index)}
                          aria-label={`View product image ${index + 1}`}
                          aria-pressed={selectedImage === index}
                          className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 bg-[var(--rm-surface-muted)] p-0 transition sm:h-[68px] sm:w-[68px] sm:rounded-xl ${selectedImage === index ? "border-[var(--rm-coral)]" : "border-transparent hover:border-[var(--rm-border-strong)]"}`}
                        >
                          <img
                            src={image.url}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="block h-full w-full object-cover object-center"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <p className="mt-2 text-center text-[10px] text-[var(--rm-muted)] sm:mt-3">
                  Product images provided by the seller.
                </p>
              </section>

              <div className="min-w-0 space-y-4 sm:space-y-5">
                {/* Title, category, rating and availability */}
                <section className="min-w-0">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    {product.category && (
                      <span className="rounded-full bg-[var(--rm-coral-soft)] px-3 py-1.5 text-[10px] font-bold text-[var(--rm-coral-dark)] sm:text-[11px]">
                        {product.category.parent?.name ? `${product.category.parent.name} · ` : ""}
                        {product.category.name}
                      </span>
                    )}
                    {product.seller.verified && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--rm-green-bg)] px-3 py-1.5 text-[10px] font-bold text-[var(--rm-green)] sm:text-[11px]">
                        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Verified business
                      </span>
                    )}
                  </div>

                  <h1 className="break-words text-[1.55rem] font-extrabold leading-[1.15] tracking-tight text-[var(--rm-ink)] sm:text-3xl lg:text-[2.15rem]">
                    {product.name}
                  </h1>

                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--rm-muted)]">
                    {product.rating !== null && product.reviewCount > 0 ? (
                      <a href="#product-reviews" className="inline-flex items-center gap-1.5 font-semibold text-[var(--rm-ink)] hover:text-[var(--rm-coral-dark)]">
                        <Star className="h-4 w-4 fill-current text-amber-500" aria-hidden="true" />
                        {product.rating.toFixed(1)}
                        <span className="font-normal text-[var(--rm-muted)]">({product.reviewCount.toLocaleString("en-NG")} reviews)</span>
                      </a>
                    ) : (
                      <span>Not yet reviewed</span>
                    )}

                    <span className="h-1 w-1 rounded-full bg-[var(--rm-border-strong)]" aria-hidden="true" />
                    {product.stockQuantity === 0 ? (
                      <span className="font-semibold text-[var(--rm-red)]">Out of stock</span>
                    ) : product.stockQuantity === null ? (
                      <span>Stock not tracked</span>
                    ) : (
                      <span className="font-semibold text-[var(--rm-green)]">
                        {product.stockQuantity.toLocaleString("en-NG")} available
                      </span>
                    )}
                  </div>
                </section>

                {/* Price and purchase controls */}
                <section className="rounded-2xl border border-[var(--rm-border)] bg-white p-4 shadow-[var(--rm-shadow-card)] sm:p-5">
                  <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
                    <p className="text-[1.7rem] font-black leading-none tracking-tight text-[var(--rm-coral-dark)] sm:text-3xl">
                      {formatNaira(product.price)}
                    </p>
                    {discount !== null && product.originalPrice !== null && (
                      <>
                        <span className="text-sm text-[var(--rm-muted)] line-through">
                          {formatNaira(product.originalPrice)}
                        </span>
                        <span className="rounded-md bg-[var(--rm-coral-soft)] px-2 py-1 text-[10px] font-extrabold text-[var(--rm-coral-dark)]">
                          Save {discount}%
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-2 text-[10px] leading-5 text-[var(--rm-muted)] sm:text-xs">
                    Current selling price. Any crossed-out price is shown for comparison only.
                  </p>
                  <div className="mt-4">
                    <AddToCartButton
                      productId={product.id}
                      availability={product.availability}
                      price={product.price}
                      stockQuantity={product.stockQuantity}
                      isPurchaseReady={product.isPurchaseReady}
                      hasShippingMeasurements={product.hasShippingMeasurements}
                    />
                  </div>
                </section>

                {/* Honest delivery estimate: actual rates are generated at checkout. */}
                <ProductDeliveryEstimate
                  isPurchaseReady={product.isPurchaseReady}
                  hasShippingMeasurements={product.hasShippingMeasurements}
                />

                {/* Store identity and admin-managed ReMarket contact numbers */}
                <section className="rounded-2xl border border-[var(--rm-border)] bg-white p-4 shadow-[var(--rm-shadow-card)] sm:p-5">
                  <div className="flex min-w-0 items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)]">
                        {product.seller.imageUrl ? (
                          <img src={product.seller.imageUrl} alt={`${product.seller.name} logo`} className="h-full w-full object-cover" />
                        ) : (
                          <ShieldCheck className="h-6 w-6 text-[var(--rm-coral)]" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-[var(--rm-muted)]">Sold by</p>
                        <Link
                          href={`/seller/${encodeURIComponent(product.seller.id)}`}
                          className="mt-0.5 block truncate text-sm font-extrabold text-[var(--rm-ink)] hover:text-[var(--rm-coral-dark)]"
                        >
                          {product.seller.name}
                        </Link>
                        <p className="mt-0.5 text-[10px] text-[var(--rm-muted)]">
                          {product.seller.verified ? "Verified ReMarket business" : "ReMarket business"}
                        </p>
                      </div>
                    </div>
                    <Link
                      href={`/seller/${encodeURIComponent(product.seller.id)}`}
                      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-[var(--rm-border)] px-3 text-[10px] font-bold text-[var(--rm-coral-dark)] transition hover:border-[var(--rm-coral)] hover:bg-[var(--rm-coral-soft)] sm:text-xs"
                    >
                      View store <ArrowLeft className="h-3.5 w-3.5 rotate-180" aria-hidden="true" />
                    </Link>
                  </div>

                  {product.seller.location?.area && (
                    <p className="mt-4 flex items-start gap-2 border-t border-[var(--rm-border)] pt-3 text-xs leading-5 text-[var(--rm-muted)]">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm-coral)]" aria-hidden="true" />
                      <span>
                        {product.seller.location.area}
                        {product.seller.location.street ? ` · ${product.seller.location.street}` : ""}
                      </span>
                    </p>
                  )}

                  {product.seller.publicContacts.length > 0 && (
                    <div className="mt-4 border-t border-[var(--rm-border)] pt-3">
                      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.1em] text-[var(--rm-muted)]">
                        Official ReMarket contacts
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {product.seller.publicContacts.map((contact) => (
                          <div key={contact.id} className="min-w-0 rounded-xl bg-[var(--rm-surface-muted)] p-3">
                            <p className="truncate text-[10px] font-semibold text-[var(--rm-muted)]">{contact.label}</p>
                            <a
                              href={`tel:${contact.phone}`}
                              className="mt-1 inline-flex min-h-8 items-center text-sm font-extrabold text-[var(--rm-coral-dark)] hover:underline"
                            >
                              {contact.phone}
                            </a>
                            {contact.whatsappEnabled && (
                              <a
                                href={`https://wa.me/${contact.phone.replace(/\D/g, "")}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 flex min-h-9 items-center justify-center rounded-lg bg-[var(--rm-green-bg)] px-3 text-[11px] font-bold text-[var(--rm-green)] hover:brightness-95"
                              >
                                Contact via WhatsApp
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            </div>

            {/* Supporting product information: compact disclosures and readable copy. */}
            <div className="mt-6 grid min-w-0 gap-4 lg:mt-9 lg:grid-cols-[minmax(250px,0.78fr)_minmax(0,1.22fr)]">
              <details className="group min-w-0 overflow-hidden rounded-2xl border border-[var(--rm-border)] bg-white shadow-[var(--rm-shadow-card)]">
                <summary className="flex min-h-[68px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 marker:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rm-coral)] sm:px-5 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block text-sm font-extrabold text-[var(--rm-ink)]">Package measurements</span>
                    <span className="mt-1 block text-[10px] leading-4 text-[var(--rm-muted)]">Used to request accurate courier rates</span>
                  </span>
                  <ChevronDown className="h-5 w-5 shrink-0 text-[var(--rm-muted)] transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="border-t border-[var(--rm-border)] p-4 sm:p-5">
                  <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-xl bg-[var(--rm-surface-muted)] p-3">
                      <dt className="text-[10px] font-medium text-[var(--rm-muted)]">Weight</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[var(--rm-ink)]">
                        {product.shippingWeightKg !== null ? `${product.shippingWeightKg.toLocaleString("en-NG", { maximumFractionDigits: 2 })} kg` : "Not provided"}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-[var(--rm-surface-muted)] p-3">
                      <dt className="text-[10px] font-medium text-[var(--rm-muted)]">Length</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[var(--rm-ink)]">
                        {product.shippingLengthCm !== null ? `${product.shippingLengthCm.toLocaleString("en-NG", { maximumFractionDigits: 2 })} cm` : "Not provided"}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-[var(--rm-surface-muted)] p-3">
                      <dt className="text-[10px] font-medium text-[var(--rm-muted)]">Width</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[var(--rm-ink)]">
                        {product.shippingWidthCm !== null ? `${product.shippingWidthCm.toLocaleString("en-NG", { maximumFractionDigits: 2 })} cm` : "Not provided"}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-[var(--rm-surface-muted)] p-3">
                      <dt className="text-[10px] font-medium text-[var(--rm-muted)]">Height</dt>
                      <dd className="mt-1 break-words text-sm font-bold text-[var(--rm-ink)]">
                        {product.shippingHeightCm !== null ? `${product.shippingHeightCm.toLocaleString("en-NG", { maximumFractionDigits: 2 })} cm` : "Not provided"}
                      </dd>
                    </div>
                  </dl>
                  {!product.hasShippingMeasurements && (
                    <p className="mt-3 text-[11px] leading-5 text-[var(--rm-coral-dark)]">
                      Complete package measurements are required before ReMarket can request courier rates.
                    </p>
                  )}
                </div>
              </details>

              <section className="min-w-0 rounded-2xl border border-[var(--rm-border)] bg-white p-4 shadow-[var(--rm-shadow-card)] sm:p-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--rm-coral-dark)]">Product information</p>
                <h2 className="mt-1 text-base font-extrabold text-[var(--rm-ink)]">Description</h2>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-[var(--rm-muted)]">
                  {product.description?.trim() || "The seller has not added a description for this product yet."}
                </p>
              </section>
            </div>

            <div id="product-reviews" className="scroll-mt-24">
              <ProductReviewsPanel productId={product.id} />
            </div>

            {related.length > 0 && (
              <section className="mt-9 sm:mt-12" aria-labelledby="related-products-heading">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--rm-coral)] sm:text-xs">Keep exploring</p>
                    <h2 id="related-products-heading" className="mt-1 text-lg font-extrabold text-[var(--rm-ink)] sm:text-xl">
                      Related products
                    </h2>
                  </div>
                  <Link href="/shop" className="rm-text-link text-xs sm:text-sm">View all products</Link>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                  {related.map((item) => (
                    <Link
                      key={item.id}
                      href={`/product/${encodeURIComponent(item.id)}`}
                      className="group min-w-0 overflow-hidden rounded-xl border border-[var(--rm-border)] bg-white transition hover:-translate-y-0.5 hover:shadow-md sm:rounded-2xl"
                    >
                      <div className="relative aspect-square overflow-hidden bg-[var(--rm-surface-muted)]">
                        {item.imageUrl ? (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            className="block h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.025]"
                          />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-[var(--rm-muted)]">
                            <ImageIcon className="h-8 w-8" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      <div className="p-2.5 sm:p-3">
                        <p className="line-clamp-2 min-h-10 break-words text-[11px] font-bold leading-5 text-[var(--rm-ink)] group-hover:text-[var(--rm-coral-dark)] sm:text-xs">
                          {item.name}
                        </p>
                        <p className="mt-2 text-xs font-extrabold text-[var(--rm-coral-dark)] sm:text-sm">
                          {formatNaira(item.price)}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {isImageViewerOpen && selected && (
              <div
                className="fixed inset-0 z-[120] flex items-center justify-center bg-black/95 p-3 sm:p-6"
                onClick={() => setIsImageViewerOpen(false)}
              >
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Zoomed product image: ${product.name}`}
                  className="flex max-h-full w-full max-w-6xl flex-col gap-3"
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="flex min-w-0 items-center justify-between gap-3 text-white">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold sm:text-base">{product.name}</p>
                      <p className="mt-0.5 text-[10px] text-white/65 sm:text-xs">
                        {images.length > 1 ? `Image ${selectedImage + 1} of ${images.length} · ` : ""}
                        Use + / − to zoom, arrow keys to change image, or Esc to close.
                      </p>
                    </div>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setIsImageViewerOpen(false)}
                      aria-label="Close image viewer"
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>

                  <div
                    className="relative flex h-[78vh] min-h-0 w-full items-center justify-center overflow-auto overscroll-contain rounded-xl bg-black/30"
                    onWheel={(event) => {
                      event.preventDefault();
                      setImageZoom((current) =>
                        Math.max(1, Math.min(4, current + (event.deltaY < 0 ? 0.25 : -0.25))),
                      );
                    }}
                  >
                    <img
                      src={selected.url}
                      alt={`${product.name} enlarged`}
                      draggable={false}
                      decoding="async"
                      className="block shrink-0 object-contain"
                      style={{
                        width: `${imageZoom * 100}%`,
                        height: `${imageZoom * 78}vh`,
                        maxWidth: "none",
                        maxHeight: "none",
                      }}
                    />

                    {images.length > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label="Previous product image"
                          onClick={() => {
                            setSelectedImage((current) => (current - 1 + images.length) % images.length);
                            setImageZoom(1);
                          }}
                          className="absolute left-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:left-4 sm:h-12 sm:w-12"
                        >
                          <ChevronLeft className="h-6 w-6" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Next product image"
                          onClick={() => {
                            setSelectedImage((current) => (current + 1) % images.length);
                            setImageZoom(1);
                          }}
                          className="absolute right-2 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:right-4 sm:h-12 sm:w-12"
                        >
                          <ChevronRight className="h-6 w-6" aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>

                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setImageZoom((current) => Math.max(1, current - 0.5))}
                      disabled={imageZoom <= 1}
                      aria-label="Zoom out"
                      className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <ZoomOut className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <span className="min-w-14 text-center text-xs font-semibold tabular-nums text-white">
                      {Math.round(imageZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setImageZoom((current) => Math.min(4, current + 0.5))}
                      disabled={imageZoom >= 4}
                      aria-label="Zoom in"
                      className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <ZoomIn className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageZoom(1)}
                      disabled={imageZoom === 1}
                      aria-label="Reset image zoom"
                      className="ml-1 inline-flex h-10 items-center gap-2 rounded-full bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      Reset
                    </button>
                  </div>
                </section>
              </div>
            )}
          </>
        )}
      </main>
      <MobileBottomNav />
    </div>
  );
}
