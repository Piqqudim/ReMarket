/**
 * Shared storefront product model.
 *
 * Parses the loosely-typed product payloads returned by the public product
 * feeds (/api/recent-products, /api/homepage/sections, …) into one strict
 * shape the storefront UI can rely on. Business rules for "can this be added
 * to the cart" live here so every card behaves identically.
 */

export type Availability = "AVAILABLE" | "ASK_SELLER" | "UNAVAILABLE";

export type StorefrontProduct = {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  originalPrice: number | null;
  rating: number | null;
  reviewCount: number;
  stockQuantity: number | null;
  hasShippingMeasurements: boolean;
  availability: Availability;
  imageUrl: string | null;
  category: string | null;
  area: string | null;
  businessId: string | null;
  businessName: string | null;
  verified: boolean;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function cleanString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned || null;
}

export function parseOptionalNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  if (typeof value === "string") {
    const cleaned = value.trim().replace(/,/g, "");
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  return null;
}

function parseAvailability(value: unknown): Availability {
  return value === "AVAILABLE" || value === "UNAVAILABLE" || value === "ASK_SELLER"
    ? value
    : "ASK_SELLER";
}

function parseCategoryName(value: unknown): string | null {
  if (typeof value === "string") return cleanString(value);
  return isRecord(value) ? cleanString(value.name) : null;
}

export function parseStorefrontProduct(value: unknown): StorefrontProduct | null {
  if (!isRecord(value)) return null;

  const id = cleanString(value.id);
  const name = cleanString(value.name);
  if (!id || !name) return null;

  const price = parseOptionalNumber(value.price);
  const candidateOriginalPrice = parseOptionalNumber(value.originalPrice);
  const originalPrice =
    price !== null && candidateOriginalPrice !== null && candidateOriginalPrice > price
      ? candidateOriginalPrice
      : null;

  const seller = isRecord(value.seller)
    ? value.seller
    : isRecord(value.business)
      ? value.business
      : null;
  const location = seller && isRecord(seller.location) ? seller.location : null;
  const rawRating = parseOptionalNumber(value.rating) ?? parseOptionalNumber(value.averageRating);
  const rating = rawRating !== null && rawRating <= 5 ? rawRating : null;
  const rawReviewCount =
    parseOptionalNumber(value.reviewCount) ?? parseOptionalNumber(value.reviewsCount);

  return {
    id,
    name,
    description: cleanString(value.description),
    price,
    originalPrice,
    rating,
    reviewCount: rawReviewCount === null ? 0 : Math.floor(rawReviewCount),
    stockQuantity: parseOptionalNumber(value.stockQuantity),
    hasShippingMeasurements: value.hasShippingMeasurements === true,
    availability: parseAvailability(value.availability),
    imageUrl: cleanString(value.imageUrl),
    category: parseCategoryName(value.category),
    area: (location ? cleanString(location.area) : null) ?? cleanString(value.area),
    businessId: (seller ? cleanString(seller.id) : null) ?? cleanString(value.businessId),
    businessName: seller ? cleanString(seller.name) : null,
    verified:
      seller?.verified === true ||
      seller?.verification === "VERIFIED" ||
      value.verified === true,
  };
}

export function parseStorefrontProducts(value: unknown): StorefrontProduct[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(parseStorefrontProduct)
    .filter((item): item is StorefrontProduct => item !== null);
}

export function canAddProductToCart(
  product: Pick<
    StorefrontProduct,
    "availability" | "price" | "stockQuantity" | "hasShippingMeasurements"
  >,
): boolean {
  return (
    product.availability === "AVAILABLE" &&
    product.price !== null &&
    product.price > 0 &&
    product.hasShippingMeasurements &&
    (product.stockQuantity === null ||
      (Number.isSafeInteger(product.stockQuantity) && product.stockQuantity > 0))
  );
}

export function isProductOutOfStock(
  product: Pick<StorefrontProduct, "availability" | "stockQuantity">,
): boolean {
  return product.availability === "UNAVAILABLE" || product.stockQuantity === 0;
}

export function getDiscountPercentage(
  product: Pick<StorefrontProduct, "price" | "originalPrice">,
): number | null {
  if (
    product.price === null ||
    product.originalPrice === null ||
    product.originalPrice <= product.price
  ) {
    return null;
  }

  const percent = Math.round(
    ((product.originalPrice - product.price) / product.originalPrice) * 100,
  );
  return percent > 0 ? percent : null;
}

export function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export const CART_CHANGED_EVENT = "remarket-cart-changed";
/** Dispatched to ask the cart drawer (if mounted) to slide open. */
export const CART_OPEN_EVENT = "remarket-cart-open";

/**
 * Opens the slide-over cart if the current page mounts one; otherwise returns
 * false so the caller can fall back to navigating to /cart.
 */
export function requestCartDrawer(): boolean {
  if (typeof window === "undefined") return false;
  const flag = (window as Window & { __rmCartDrawer?: boolean }).__rmCartDrawer;
  if (!flag) return false;
  window.dispatchEvent(new Event(CART_OPEN_EVENT));
  return true;
}

export type AddToCartResult =
  | { ok: true }
  | { ok: false; message: string; status: number };

export async function addProductToCart(productId: string): Promise<AddToCartResult> {
  try {
    const response = await fetch("/api/cart/items", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ productId, quantity: 1 }),
    });

    const result: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const serverMessage = isRecord(result)
        ? cleanString(result.error) ?? cleanString(result.message)
        : null;
      let message = serverMessage ?? "Unable to add this product to your cart.";
      if (response.status === 401) message = "Sign in to add products to your cart.";
      else if (response.status === 403) message = "Your account cannot add products to the cart.";
      else if (response.status === 409) message = serverMessage ?? "This product is no longer available.";
      return { ok: false, message, status: response.status };
    }

    window.dispatchEvent(new Event(CART_CHANGED_EVENT));
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: "Network problem. Check your connection and try again.",
      status: 0,
    };
  }
}
