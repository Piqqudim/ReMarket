"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  ShieldCheck,
  Star,
  Store,
  Truck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import AddToCartButton from "@/components/cart/AddToCartButton";
import ProductReviewsPanel from "@/components/product/ProductReviewsPanel";
import ProductDeliveryEstimate from "@/components/product/ProductDeliveryEstimate";
import StorefrontShell from "@/components/layout/StorefrontShell";
import ProductBuyerActions from "@/components/product/ProductBuyerActions";
import { useProductViewTracking } from "@/components/product/useEngagement";
import FollowStoreButton from "@/components/seller/FollowStoreButton";
import SellerLevelBadge from "@/components/seller/SellerLevelBadge";
import { optimizedImageUrl, optimizedSrcSet } from "@/lib/image-url";
import { sellerPath } from "@/lib/seo";
import { ProductRail } from "@/components/storefront/ProductCard";
import { Breadcrumbs, ErrorState, StatusPill } from "@/components/storefront/ui";
import type { StorefrontProduct } from "@/components/storefront/product-model";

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
  condition: string;
  specifics: Array<[string, string]>;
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
    performanceLevel: string | null;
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
    condition: typeof value.condition === "string" ? value.condition : "NEW",
    specifics: isRecord(value.attributes)
      ? Object.entries(value.attributes).filter((entry): entry is [string, string] => typeof entry[1] === "string").slice(0, 15)
      : [],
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
      performanceLevel: typeof seller.performanceLevel === "string" ? seller.performanceLevel : null,
      location,
      publicContacts,
    },
  };
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "R";
  return words.length === 1 ? words[0].slice(0, 2).toUpperCase() : `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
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



const CONDITION_TEXT: Record<string, string> = {
  NEW: "Brand new",
  FOREIGN_USED: "Foreign used (Tokunbo)",
  USED_LIKE_NEW: "Used — like new",
  USED_GOOD: "Used — good",
  USED_FAIR: "Used — fair",
  REFURBISHED: "Refurbished",
};

export default function ProductDetailsClient({
  productId,
  initialPayload,
}: {
  productId: string;
  /** Server-rendered product payload; when present the first fetch is skipped. */
  initialPayload?: unknown;
}) {
  const initialProduct = isRecord(initialPayload) ? safeProduct(initialPayload.product) : null;
  const [product, setProduct] = useState<ProductDetails | null>(initialProduct);
  const [retryVersion, setRetryVersion] = useState(0);
  const [related, setRelated] = useState<RelatedProduct[]>(() =>
    initialProduct && isRecord(initialPayload) ? safeRelated(initialPayload.relatedProducts) : [],
  );
  const skipInitialFetch = useRef(Boolean(initialProduct));
  const [selectedImage, setSelectedImage] = useState(0);
  const [isImageViewerOpen, setIsImageViewerOpen] = useState(false);
  const [imageZoom, setImageZoom] = useState(1);
  const [loading, setLoading] = useState(!initialProduct);
  const [error, setError] = useState("");

  useEffect(() => {
    // The server already rendered this product; only refetch on retry.
    if (skipInitialFetch.current && retryVersion === 0) {
      skipInitialFetch.current = false;
      return;
    }
    skipInitialFetch.current = false;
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

  useProductViewTracking(product ? { id: product.id, name: product.name, price: product.price, imageUrl: product.imageUrl ?? product.images[0]?.url ?? null } : null);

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

  const categoryHref = product?.category
    ? `/shop?${new URLSearchParams({ category: product.category.name, categoryId: product.category.id }).toString()}`
    : "/shop";
  const sellerHref = product ? sellerPath(product.seller.id, product.seller.name) : "/shop";
  const relatedProducts = useMemo<StorefrontProduct[]>(
    () =>
      related.map((item) => ({
        id: item.id,
        name: item.name,
        description: null,
        price: item.price,
        originalPrice: item.originalPrice !== null && item.price !== null && item.originalPrice > item.price ? item.originalPrice : null,
        rating: null,
        reviewCount: 0,
        stockQuantity: item.stockQuantity,
        // Related payload has no shipping flag, so the card links to details instead of quick-adding.
        hasShippingMeasurements: false,
        availability: item.availability,
        imageUrl: item.imageUrl,
        category: item.category?.name ?? null,
        area: product?.seller.location?.area ?? null,
        businessId: product?.seller.id ?? null,
        businessName: product?.seller.name ?? null,
        verified: product?.seller.verified ?? false,
      })),
    [related, product],
  );

  /* Keep the swipe track and the selected thumbnail in sync. */
  const trackRef = useRef<HTMLDivElement | null>(null);
  function scrollToImage(index: number) {
    const track = trackRef.current;
    const count = images.length;
    if (!track || count === 0) return;
    const next = (index + count) % count;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    setSelectedImage(next);
  }
  function handleTrackScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const index = Math.round(track.scrollLeft / track.clientWidth);
    if (index !== selectedImage) setSelectedImage(index);
  }

  if (loading) {
    return (
      <StorefrontShell footer="compact">
        <div className="rm2-pdp" role="status" aria-busy="true" aria-label="Loading product">
          <span className="rm2-shimmer block aspect-square w-full rounded-[22px]" />
          <div className="rm2-pdp-info">
            <span className="rm2-shimmer block h-4 w-32 rounded-full" />
            <span className="rm2-shimmer block h-8 w-[85%] rounded-xl" />
            <span className="rm2-shimmer block h-5 w-48 rounded-lg" />
            <span className="rm2-shimmer block h-10 w-40 rounded-xl" />
            <span className="rm2-shimmer block h-[120px] w-full rounded-[20px]" />
            <span className="rm2-shimmer block h-[96px] w-full rounded-[20px]" />
          </div>
        </div>
      </StorefrontShell>
    );
  }

  if (error || !product) {
    return (
      <StorefrontShell footer="compact">
        <div className="rm2-medium mt-6">
          <ErrorState
            title="Product unavailable"
            message={error || "This product could not be found."}
            onRetry={() => setRetryVersion((version) => version + 1)}
          />
          <p className="mt-4 text-center"><Link href="/shop" className="rm2-link">Browse products <ArrowRight /></Link></p>
        </div>
      </StorefrontShell>
    );
  }

  const outOfStock = product.availability === "UNAVAILABLE" || product.stockQuantity === 0;

  return (
    <div className="rm2-has-buybar">
      <StorefrontShell footer="compact" stickyBar>
        <div className="mb-3">
          <Breadcrumbs
            items={[
              { label: "Home", href: "/" },
              ...(product.category?.parent ? [{ label: product.category.parent.name, href: `/shop?${new URLSearchParams({ category: product.category.parent.name, categoryId: product.category.parent.id }).toString()}` }] : []),
              ...(product.category ? [{ label: product.category.name, href: categoryHref }] : [{ label: "Shop", href: "/shop" }]),
              { label: product.name },
            ]}
          />
        </div>

        <div className="rm2-pdp">
          {/* ------------------------------------------------ gallery */}
          <section className="rm2-pdp-media" aria-label="Product images">
            <div className="rm2-gallery">
              <div className="rm2-gallery-stage">
                {images.length > 0 ? (
                  <div ref={trackRef} className="rm2-gallery-track" onScroll={handleTrackScroll}>
                    {images.map((image, index) => (
                      <button
                        key={image.id}
                        type="button"
                        className="rm2-gallery-slide"
                        onClick={() => {
                          setSelectedImage(index);
                          setImageZoom(1);
                          setIsImageViewerOpen(true);
                        }}
                        aria-label={`Open image ${index + 1} of ${images.length} full screen`}
                      >
                        <img
                          src={optimizedImageUrl(image.url, 900)}
                          srcSet={optimizedSrcSet(image.url, 900)}
                          alt={index === 0 ? product.name : ""}
                          loading={index === 0 ? "eager" : "lazy"}
                          decoding="async"
                          fetchPriority={index === 0 ? "high" : "auto"}
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rm2-gallery-empty"><ImageIcon aria-hidden="true" /></div>
                )}

                {discount !== null && <span className="rm2-gallery-badge">-{discount}%</span>}
                {images.length > 1 && (
                  <>
                    <button type="button" className="rm2-gallery-nav" data-dir="prev" aria-label="Previous image" onClick={() => scrollToImage(selectedImage - 1)}>
                      <ChevronLeft aria-hidden="true" />
                    </button>
                    <button type="button" className="rm2-gallery-nav" data-dir="next" aria-label="Next image" onClick={() => scrollToImage(selectedImage + 1)}>
                      <ChevronRight aria-hidden="true" />
                    </button>
                    <span className="rm2-gallery-count">{selectedImage + 1}/{images.length}</span>
                    <span className="rm2-gallery-dots" aria-hidden="true">
                      {images.map((image, index) => <span key={image.id} data-active={index === selectedImage} />)}
                    </span>
                  </>
                )}
              </div>

              {images.length > 1 && (
                <div className="rm2-thumbs" aria-label="Choose image">
                  {images.map((image, index) => (
                    <button
                      key={image.id}
                      type="button"
                      className="rm2-thumb"
                      aria-pressed={selectedImage === index}
                      aria-label={`Show image ${index + 1}`}
                      onClick={() => scrollToImage(index)}
                      onMouseEnter={() => scrollToImage(index)}
                    >
                      <img src={optimizedImageUrl(image.url, 160)} alt="" loading="lazy" decoding="async" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* --------------------------------------------- info + buy */}
          <div className="rm2-pdp-info">
            <div className="rm2-pdp-tags">
              {product.category && <StatusPill tone="brand">{product.category.name}</StatusPill>}
              {product.seller.verified && <StatusPill tone="success"><BadgeCheck aria-hidden="true" />Verified seller</StatusPill>}
              {outOfStock ? (
                <StatusPill tone="danger">Out of stock</StatusPill>
              ) : product.stockQuantity !== null && product.stockQuantity <= 5 ? (
                <StatusPill tone="warning">Only {product.stockQuantity} left</StatusPill>
              ) : product.availability === "AVAILABLE" ? (
                <StatusPill tone="success">In stock</StatusPill>
              ) : null}
            </div>

            <h1 className="rm2-pdp-title">{product.name}</h1>

            <div className="rm2-pdp-sub">
              {product.rating !== null && product.reviewCount > 0 ? (
                <a href="#product-reviews">
                  <span className="rm2-stars" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((star) => <Star key={star} data-on={star <= Math.round(product.rating ?? 0)} />)}
                  </span>
                  {product.rating.toFixed(1)}
                  <span className="font-medium text-[var(--rm2-muted)]">({product.reviewCount.toLocaleString("en-NG")})</span>
                </a>
              ) : (
                <span>No reviews yet</span>
              )}
              {product.seller.location?.area && (
                <span className="inline-flex items-center gap-1"><MapPin aria-hidden="true" />{product.seller.location.area}</span>
              )}
            </div>

            <div className="rm2-price-block">
              <span className="rm2-price-xl">{formatNaira(product.price)}</span>
              {discount !== null && product.originalPrice !== null && (
                <>
                  <span className="rm2-price-was">{formatNaira(product.originalPrice)}</span>
                  <span className="rm2-price-save">Save {formatNaira(product.originalPrice - (product.price ?? 0))}</span>
                </>
              )}
            </div>

            <div className="rm2-panel rm2-panel--pad">
              <AddToCartButton
                productId={product.id}
                availability={product.availability}
                price={product.price}
                stockQuantity={product.stockQuantity}
                isPurchaseReady={product.isPurchaseReady}
                hasShippingMeasurements={product.hasShippingMeasurements}
                showBuyBar
                sellerHref={sellerHref}
              />
              <ProductBuyerActions productId={product.id} productName={product.name} price={product.price} availability={product.availability} />
              <div className="rm2-trust-grid mt-4">
                <span className="rm2-trust-item"><ShieldCheck aria-hidden="true" />Buyer Protection: seller paid after you confirm</span>
                <span className="rm2-trust-item"><Truck aria-hidden="true" />Courier rates before you pay</span>
                <span className="rm2-trust-item"><BadgeCheck aria-hidden="true" />{product.seller.verified ? "Verified business" : "Local business"}</span>
              </div>
            </div>

            {/* Seller */}
            <section className="rm2-panel rm2-panel--pad" aria-label="Seller">
              <div className="rm2-seller-row">
                <span className="rm2-seller-logo">
                  {product.seller.imageUrl ? <img src={product.seller.imageUrl} alt="" /> : initials(product.seller.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-semibold text-[var(--rm2-muted)]">Sold by</p>
                  <Link href={sellerHref} className="rm2-seller-name">
                    <span>{product.seller.name}</span>
                    {product.seller.verified && <BadgeCheck aria-label="Verified" />}
                  </Link>
                  <div className="mt-1"><SellerLevelBadge level={product.seller.performanceLevel} /></div>
                  {product.seller.location?.area && (
                    <p className="rm2-seller-meta">
                      {product.seller.location.area}
                      {product.seller.location.street ? ` · ${product.seller.location.street}` : ""}
                    </p>
                  )}
                </div>
                <Link href={sellerHref} className="rm2-btn rm2-btn-ghost rm2-btn-sm">
                  <Store className="h-4 w-4" aria-hidden="true" /> Visit store
                </Link>
              </div>
              <div className="mt-3"><FollowStoreButton businessId={product.seller.id} /></div>

              {product.seller.publicContacts.length > 0 && (
                <>
                  <div className="rm2-panel-sep" />
                  <p className="mb-2 text-[12px] font-bold text-[var(--rm2-muted)]">Questions? Contact ReMarket</p>
                  <div className="rm2-contact-grid">
                    {product.seller.publicContacts.map((contact) => (
                      <div key={contact.id} className="rm2-contact">
                        <div className="min-w-0">
                          <p className="rm2-contact-label truncate">{contact.label}</p>
                          <a href={`tel:${contact.phone}`} className="rm2-contact-phone">{contact.phone}</a>
                        </div>
                        <div className="rm2-contact-actions">
                          <a href={`tel:${contact.phone}`} className="rm2-icon-btn" aria-label={`Call ${contact.label}`}><Phone aria-hidden="true" /></a>
                          {contact.whatsappEnabled && (
                            <a
                              href={`https://wa.me/${contact.phone.replace(/\D/g, "")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rm2-icon-btn"
                              style={{ background: "#e7f6ee", color: "var(--rm2-green)" }}
                              aria-label={`WhatsApp ${contact.label}`}
                            >
                              <MessageCircle aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>

            <ProductDeliveryEstimate isPurchaseReady={product.isPurchaseReady} hasShippingMeasurements={product.hasShippingMeasurements} />
          </div>
        </div>

        {/* --------------------------------------------- details */}
        <div className="rm2-section">
          {(product.specifics.length > 0 || product.condition !== "NEW") && (
            <details className="rm2-disclosure" open>
              <summary>Item specifics <ChevronDown aria-hidden="true" /></summary>
              <div className="rm2-disclosure-body">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                  <div className="flex justify-between gap-3 border-b border-[var(--rm2-line)] pb-2">
                    <dt className="text-[var(--rm2-muted)]">Condition</dt>
                    <dd className="text-right font-semibold text-[var(--rm2-ink)]">{CONDITION_TEXT[product.condition] ?? "Brand new"}</dd>
                  </div>
                  {product.specifics.map(([name, text]) => (
                    <div key={name} className="flex justify-between gap-3 border-b border-[var(--rm2-line)] pb-2">
                      <dt className="text-[var(--rm2-muted)]">{name}</dt>
                      <dd className="break-words text-right font-semibold text-[var(--rm2-ink)]">{text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </details>
          )}
          <details className="rm2-disclosure" open>
            <summary>Description <ChevronDown aria-hidden="true" /></summary>
            <div className="rm2-disclosure-body">
              <p className="rm2-prose">{product.description?.trim() || "The seller hasn't added a description for this product yet."}</p>
            </div>
          </details>
          <details className="rm2-disclosure">
            <summary>
              <span>
                Package size &amp; weight
                <span className="block text-[12px] font-medium text-[var(--rm2-muted)]">Used to get accurate courier rates</span>
              </span>
              <ChevronDown aria-hidden="true" />
            </summary>
            <div className="rm2-disclosure-body">
              <dl className="rm2-kv">
                {([
                  ["Weight", product.shippingWeightKg, "kg"],
                  ["Length", product.shippingLengthCm, "cm"],
                  ["Width", product.shippingWidthCm, "cm"],
                  ["Height", product.shippingHeightCm, "cm"],
                ] as const).map(([label, value, unit]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value !== null ? `${value.toLocaleString("en-NG", { maximumFractionDigits: 2 })} ${unit}` : "Not provided"}</dd>
                  </div>
                ))}
              </dl>
              {!product.hasShippingMeasurements && (
                <p className="mt-3 text-[12.5px] text-[var(--rm2-orange-700)]">Complete package measurements are required before ReMarket can request courier rates.</p>
              )}
            </div>
          </details>
        </div>

        <div className="rm2-section">
          <ProductReviewsPanel productId={product.id} />
        </div>

        {relatedProducts.length > 0 && (
          <section className="rm2-section" aria-labelledby="related-heading">
            <div className="rm2-section-head">
              <div>
                <h2 id="related-heading" className="rm2-section-title">You may also like</h2>
                <p className="rm2-section-sub">More from {product.category?.name ?? "this category"}</p>
              </div>
              <Link href={categoryHref} className="rm2-pill-link">See all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
            </div>
            <ProductRail products={relatedProducts} showQuickAdd={false} />
          </section>
        )}
      </StorefrontShell>

      {/* ------------------------------------------- full-screen viewer */}
      {isImageViewerOpen && selected && (
        <div className="rm2-viewer" role="dialog" aria-modal="true" aria-label={`Zoomed image: ${product.name}`}>
          <div className="rm2-viewer-head">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{product.name}</p>
              <p className="text-[11.5px] text-white/60">
                {images.length > 1 ? `Image ${selectedImage + 1} of ${images.length} · ` : ""}Pinch, scroll or use + / − to zoom
              </p>
            </div>
            <button type="button" autoFocus onClick={() => setIsImageViewerOpen(false)} aria-label="Close image viewer" className="rm2-viewer-btn">
              <X aria-hidden="true" />
            </button>
          </div>

          <div
            className="rm2-viewer-stage"
            onClick={(event) => { if (event.target === event.currentTarget) setIsImageViewerOpen(false); }}
            onWheel={(event) => {
              setImageZoom((current) => Math.max(1, Math.min(4, current + (event.deltaY < 0 ? 0.25 : -0.25))));
            }}
          >
            <img
              src={selected.url}
              alt={`${product.name} enlarged`}
              draggable={false}
              decoding="async"
              className="block shrink-0 object-contain"
              style={{ width: `${imageZoom * 100}%`, height: `${imageZoom * 100}%`, maxWidth: "none", maxHeight: "none", transition: "width 200ms ease, height 200ms ease" }}
            />
            {images.length > 1 && (
              <>
                <button type="button" aria-label="Previous image" className="rm2-viewer-btn rm2-viewer-side" style={{ left: 12 }} onClick={() => { setSelectedImage((current) => (current - 1 + images.length) % images.length); setImageZoom(1); }}>
                  <ChevronLeft aria-hidden="true" />
                </button>
                <button type="button" aria-label="Next image" className="rm2-viewer-btn rm2-viewer-side" style={{ right: 12 }} onClick={() => { setSelectedImage((current) => (current + 1) % images.length); setImageZoom(1); }}>
                  <ChevronRight aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          <div className="rm2-viewer-foot">
            <button type="button" className="rm2-viewer-btn" onClick={() => setImageZoom((current) => Math.max(1, current - 0.5))} disabled={imageZoom <= 1} aria-label="Zoom out"><ZoomOut aria-hidden="true" /></button>
            <span className="min-w-14 text-center text-xs font-semibold tabular-nums">{Math.round(imageZoom * 100)}%</span>
            <button type="button" className="rm2-viewer-btn" onClick={() => setImageZoom((current) => Math.min(4, current + 0.5))} disabled={imageZoom >= 4} aria-label="Zoom in"><ZoomIn aria-hidden="true" /></button>
            <button type="button" className="rm2-viewer-btn" onClick={() => setImageZoom(1)} disabled={imageZoom === 1} aria-label="Reset zoom"><RotateCcw aria-hidden="true" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
