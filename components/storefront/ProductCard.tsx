"use client";

import { memo, useRef, useState } from "react";
import Link from "next/link";
import { BadgeCheck, Check, Heart, MapPin, Package, Plus, Star } from "lucide-react";

import {
  addProductToCart,
  canAddProductToCart,
  formatNaira,
  getDiscountPercentage,
  isProductOutOfStock,
  type StorefrontProduct,
} from "./product-model";
import { showToast } from "./Toaster";
import { useScrollFocus } from "./useScrollFocus";
import { toggleSavedProduct, useSavedProduct } from "./saved-products";
import { productPath } from "@/lib/seo";
import { optimizedImageUrl, optimizedSrcSet } from "@/lib/image-url";

/* -------------------------------------------------------------------------- */
/* Compact, high-density product card                                          */
/*   - Square image, discount pill, save heart, round quick-add button        */
/*   - Price first, then a 1–2 line title, then trust micro-row               */
/*   - Hover zoom on desktop, scroll-focus lift on touch devices              */
/* -------------------------------------------------------------------------- */

type ProductCardProps = {
  product: StorefrontProduct;
  /** Eager-load the first row so the page paints real images fast. */
  priority?: boolean;
  /**
   * Set false when the feed can't tell whether checkout is ready (saved items,
   * related products): the card then links to the product page instead of
   * showing a quick-add button or a guessed "delivery pending" note.
   */
  showQuickAdd?: boolean;
};

function currentPath() {
  return typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
}

function ProductCardImpl({ product, priority = false, showQuickAdd = true }: ProductCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  useScrollFocus(cardRef);

  const [imageState, setImageState] = useState<"loading" | "ready" | "error">(
    product.imageUrl ? "loading" : "error",
  );
  const [cartState, setCartState] = useState<"idle" | "adding" | "added">("idle");
  const { saved, busy: saving } = useSavedProduct(product.id);

  const canAdd = showQuickAdd && canAddProductToCart(product);
  const soldOut = isProductOutOfStock(product);
  const discount = getDiscountPercentage(product);
  const href = productPath(product.id, product.name);
  const lowStock =
    !soldOut &&
    product.availability === "AVAILABLE" &&
    product.stockQuantity !== null &&
    product.stockQuantity > 0 &&
    product.stockQuantity <= 5;

  async function handleQuickAdd() {
    if (!canAdd || cartState === "adding") return;
    setCartState("adding");
    const result = await addProductToCart(product.id);

    if (result.ok) {
      setCartState("added");
      showToast({ kind: "success", message: `${product.name} added to cart`, action: { label: "View cart", href: "/cart" } });
      window.setTimeout(() => setCartState("idle"), 1600);
      return;
    }

    setCartState("idle");
    showToast({
      kind: "error",
      message: result.message,
      action:
        result.status === 401
          ? { label: "Sign in", href: `/buyer/login?callbackUrl=${encodeURIComponent(currentPath())}` }
          : undefined,
    });
  }

  async function toggleSaved() {
    const result = await toggleSavedProduct(product.id);
    if (result.ok) {
      showToast(
        result.saved
          ? { kind: "success", message: "Saved for later", action: { label: "View saved", href: "/saved" } }
          : { message: "Removed from saved" },
      );
      return;
    }
    showToast({
      kind: "error",
      message: result.message,
      action:
        result.status === 401
          ? { label: "Sign in", href: `/buyer/login?callbackUrl=${encodeURIComponent(currentPath())}` }
          : undefined,
    });
  }

  return (
    <article ref={cardRef} className="rm2-card group" data-soldout={soldOut || undefined}>
      <div className="rm2-media" data-state={imageState}>
        <Link href={href} aria-label={product.name} className="rm2-media-link" prefetch={false}>
          {product.imageUrl && imageState !== "error" ? (
            // Plain <img>: images come from Cloudinary/seller URLs that are not in
            // next.config images.remotePatterns, and we want native lazy-loading.
            <img
              src={optimizedImageUrl(product.imageUrl, 320)}
              srcSet={optimizedSrcSet(product.imageUrl, 320)}
              alt=""
              loading={priority ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={priority ? "high" : "auto"}
              onLoad={() => setImageState("ready")}
              onError={() => setImageState("error")}
              className="rm2-img"
            />
          ) : (
            <span className="rm2-img-fallback">
              <Package aria-hidden="true" />
            </span>
          )}
        </Link>

        {discount !== null && <span className="rm2-badge-sale">-{discount}%</span>}
        {soldOut && <span className="rm2-soldout">Sold out</span>}

        <button
          type="button"
          onClick={() => void toggleSaved()}
          aria-pressed={saved}
          aria-busy={saving || undefined}
          aria-label={saved ? `Remove ${product.name} from saved` : `Save ${product.name}`}
          className="rm2-save"
        >
          <Heart aria-hidden="true" />
        </button>

        {canAdd && (
          <button
            type="button"
            onClick={() => void handleQuickAdd()}
            disabled={cartState === "adding"}
            aria-label={`Add ${product.name} to cart`}
            className="rm2-quickadd"
            data-state={cartState}
          >
            {cartState === "adding" ? (
              <span className="rm2-spinner" aria-hidden="true" />
            ) : cartState === "added" ? (
              <Check aria-hidden="true" />
            ) : (
              <Plus aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div className="rm2-body">
        <div className="rm2-price-row">
          <span className="rm2-price">
            {product.price !== null ? formatNaira(product.price) : "Ask seller"}
          </span>
          {product.originalPrice !== null && (
            <span className="rm2-old-price">{formatNaira(product.originalPrice)}</span>
          )}
        </div>

        <Link href={href} className="rm2-title" prefetch={false}>
          {product.name}
        </Link>

        <div className="rm2-meta">
          {product.verified && (
            <BadgeCheck className="rm2-verified" aria-label="Verified seller" />
          )}
          {product.area ? (
            <>
              <MapPin className="rm2-pin" aria-hidden="true" />
              <span className="rm2-area">{product.area}</span>
            </>
          ) : (
            <span className="rm2-area">{product.verified ? "Verified" : product.category ?? ""}</span>
          )}
          {product.rating !== null && product.reviewCount > 0 && (
            <span className="rm2-rating" aria-label={`${product.rating.toFixed(1)} out of 5, ${product.reviewCount} reviews`}>
              <Star aria-hidden="true" />
              {product.rating.toFixed(1)}
            </span>
          )}
        </div>

        {lowStock ? (
          <p className="rm2-note rm2-note-warn">Only {product.stockQuantity} left</p>
        ) : showQuickAdd && !canAdd && !soldOut ? (
          <p className="rm2-note">
            {product.price === null
              ? "Check price"
              : product.availability === "AVAILABLE" && !product.hasShippingMeasurements
                ? "Delivery setup pending"
                : "Confirm availability"}
          </p>
        ) : null}
      </div>
    </article>
  );
}

export const ProductCard = memo(ProductCardImpl);

export function ProductCardSkeleton() {
  return (
    <div className="rm2-card rm2-skeleton" aria-hidden="true">
      <div className="rm2-media rm2-shimmer" />
      <div className="rm2-body">
        <div className="rm2-sk-line rm2-shimmer" style={{ width: "55%" }} />
        <div className="rm2-sk-line rm2-shimmer" style={{ width: "90%" }} />
        <div className="rm2-sk-line rm2-shimmer" style={{ width: "40%" }} />
      </div>
    </div>
  );
}

export function ProductGrid({
  products,
  loading = false,
  skeletonCount = 14,
  priorityCount = 7,
  className = "",
  showQuickAdd = true,
}: {
  products: StorefrontProduct[];
  loading?: boolean;
  skeletonCount?: number;
  priorityCount?: number;
  className?: string;
  showQuickAdd?: boolean;
}) {
  return (
    <div className={`rm2-grid ${className}`}>
      {products.map((product, index) => (
        <ProductCard key={product.id} product={product} priority={index < priorityCount} showQuickAdd={showQuickAdd} />
      ))}
      {loading &&
        Array.from({ length: skeletonCount }).map((_, index) => (
          <ProductCardSkeleton key={`sk-${index}`} />
        ))}
    </div>
  );
}

/** Horizontal, snap-scrolling product rail (deals, sponsored, etc.). */
export function ProductRail({ products, showQuickAdd = true }: { products: StorefrontProduct[]; showQuickAdd?: boolean }) {
  return (
    <div className="rm2-rail" role="list">
      {products.map((product) => (
        <div role="listitem" key={product.id} className="rm2-rail-item">
          <ProductCard product={product} showQuickAdd={showQuickAdd} />
        </div>
      ))}
    </div>
  );
}
