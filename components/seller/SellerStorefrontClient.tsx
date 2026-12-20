"use client";

import FollowStoreButton from "@/components/seller/FollowStoreButton";
import SellerLevelBadge from "@/components/seller/SellerLevelBadge";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getSession } from "next-auth/react";
import {
  ArrowRight, BadgeCheck, ExternalLink,
  LoaderCircle, MapPin, MessageCircle, Package, Pencil,
  Search, Share2, Star, Store, Trash2,Phone
} from "lucide-react";
import StorefrontShell from "@/components/layout/StorefrontShell";
import { ProductGrid } from "@/components/storefront/ProductCard";
import type { StorefrontProduct } from "@/components/storefront/product-model";
import { Breadcrumbs, EmptyState, ErrorState, Notice, StatusPill } from "@/components/storefront/ui";
import { trackContactEvent } from "@/lib/contact-event";

type Availability = "AVAILABLE" | "ASK_SELLER" | "UNAVAILABLE";
type Verification = "VERIFIED" | "UNVERIFIED";
type ReMarketRole = "ADMIN" | "SELLER" | "BUYER";
type CategoryInfo = {
  id?: string;
  name: string;
  iconKey?: string | null;
  imageUrl?: string | null;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
};
type ProductImage = { id?: string; url: string; publicId?: string | null; sortOrder?: number };
type Product = {
  id: string; name: string; description: string | null; price: number | null;
  originalPrice: number | null; availability: Availability; imageUrl: string | null;
  images: ProductImage[]; category: CategoryInfo | null; keywords: string[];
  stockQuantity: number | null; rating: number | null; reviewCount: number;
  hasShippingMeasurements: boolean; isPurchaseReady: boolean;
};
type PublicContact = { id: string; label: string; phone: string; whatsappEnabled: boolean };
type SellerLocation = { id?: string; area: string; street?: string | null; address?: string | null; hasDirections?: boolean } | null;
type Seller = {
  id: string; name: string; ownerName: string | null; description: string | null;
  location: SellerLocation; availability: Availability; verification: Verification;
  verified: boolean; category: string | null; categories: string[];
  businessCategories: CategoryInfo[]; productCount: number; products: Product[];
  publicContacts: PublicContact[]; imageUrl: string | null; averageRating: number; reviewCount: number;
  performanceLevel: string | null;
};
type Review = {
  id: string; rating: number; comment: string | null; createdAt: string;
  updatedAt: string; isOwnReview: boolean; user: { name: string };
};
type RatingBreakdown = { 1: number; 2: number; 3: number; 4: number; 5: number };

const EMPTY_BREAKDOWN: RatingBreakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
type ContactEventPlatform = Parameters<typeof trackContactEvent>[0]["platform"];

function isContactEventPlatform(value: string): value is ContactEventPlatform {
  return ["WHATSAPP", "PHONE", "DIRECTIONS"].includes(value);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function getString(value: unknown, fallback: string | null = null): string | null {
  return typeof value === "string" ? value : fallback;
}
function getNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.trim().replace(/,/g, ""));
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}
function parseCategoryInfo(value: unknown): CategoryInfo | null {
  if (!isRecord(value) || typeof value.name !== "string" || !value.name.trim()) return null;
  const rawParent = isRecord(value.parent) ? value.parent : null;
  const parent = rawParent && typeof rawParent.id === "string" && typeof rawParent.name === "string"
    ? { id: rawParent.id, name: rawParent.name } : null;
  return {
    id: getString(value.id) ?? undefined,
    name: value.name.trim(),
    iconKey: getString(value.iconKey),
    imageUrl: getString(value.imageUrl),
    parentId: getString(value.parentId),
    parent,
  };
}
function categoryLabel(category: CategoryInfo | null | undefined): string {
  if (!category) return "";
  return category.parent?.name && category.parent.id !== category.id
    ? `${category.parent.name} · ${category.name}` : category.name;
}
function categoryHref(category: CategoryInfo): string {
  const params = new URLSearchParams({ category: category.name });
  if (category.id) params.set("categoryId", category.id);
  return `/shop?${params.toString()}`;
}
function categoryKey(category: CategoryInfo): string {
  return category.id ?? categoryLabel(category);
}
function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "R";
  return words.length === 1 ? words[0].slice(0, 2).toUpperCase() : `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}
function isAvailability(value: unknown): Availability {
  return value === "AVAILABLE" || value === "UNAVAILABLE" ? value : "ASK_SELLER";
}
function productOriginalPrice(price: number | null, originalPrice: number | null): number | null {
  return price !== null && price > 0 && originalPrice !== null && originalPrice > price ? originalPrice : null;
}
function getProductImages(listing: { images?: ProductImage[]; imageUrl?: string | null }): ProductImage[] {
  const images = Array.isArray(listing.images) ? listing.images.filter((image) => image && typeof image.url === "string" && image.url.trim()).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)) : [];
  return images.length ? images : listing.imageUrl ? [{ url: listing.imageUrl }] : [];
}
function getAvailabilityLabel(value: Availability): string {
  return value === "AVAILABLE" ? "Available" : value === "UNAVAILABLE" ? "Unavailable" : "Ask seller";
}
function parseImages(value: unknown): ProductImage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((image): ProductImage[] => {
    if (!isRecord(image) || typeof image.url !== "string" || !image.url.trim()) return [];
    return [{ id: typeof image.id === "string" ? image.id : undefined, url: image.url, publicId: typeof image.publicId === "string" ? image.publicId : null, sortOrder: typeof image.sortOrder === "number" ? image.sortOrder : 0 }];
  }).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}
function parseProduct(raw: unknown): Product | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  const price = getNumber(raw.price), original = getNumber(raw.originalPrice);
  return {
    id: raw.id, name: raw.name, description: getString(raw.description), price,
    originalPrice: productOriginalPrice(price, original), availability: isAvailability(raw.availability),
    imageUrl: getString(raw.imageUrl), images: parseImages(raw.images),
    category: parseCategoryInfo(raw.category),
    keywords: Array.isArray(raw.keywords) ? raw.keywords.filter((word): word is string => typeof word === "string" && word.trim().length > 0) : [],
    stockQuantity: raw.stockQuantity === null ? null : getNumber(raw.stockQuantity),
    rating: typeof raw.rating === "number" && Number.isFinite(raw.rating) && raw.rating >= 0 && raw.rating <= 5 ? raw.rating : null,
    reviewCount: typeof raw.reviewCount === "number" && Number.isSafeInteger(raw.reviewCount) && raw.reviewCount >= 0 ? raw.reviewCount : 0,
    hasShippingMeasurements: raw.hasShippingMeasurements === true,
    isPurchaseReady: raw.isPurchaseReady === true,
  };
}
function formatReviewDate(value: string): string {
  const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return !parts.length ? "R" : parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
function RatingStars({ rating, size = 15 }: { rating: number; size?: number }) {
  return <div className="inline-flex items-center gap-0.5" aria-label={`${rating.toFixed(1)} out of 5 stars`}>{[1, 2, 3, 4, 5].map((star) => <Star key={star} size={size} className={star <= Math.round(rating) ? "fill-[#FFB300] text-[#FFB300]" : "text-[var(--rm-border-strong)]"} />)}</div>;
}
function RatingLabel({ rating }: { rating: number }) {
  return <span>{(["", "Poor", "Fair", "Good", "Very good", "Excellent"] as string[])[rating] ?? "Select a rating"}</span>;
}
function normalizeSeller(raw: unknown): Seller | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  const categoriesRaw = Array.isArray(raw.categories) ? raw.categories : [];
  const categories = categoriesRaw.flatMap((entry): string[] => {
    if (typeof entry === "string") return [entry];
    if (!isRecord(entry)) return [];
    if (isRecord(entry.category) && typeof entry.category.name === "string") return [entry.category.name];
    return typeof entry.name === "string" ? [entry.name] : [];
  });
  const businessCategoriesRaw = Array.isArray(raw.businessCategories) ? raw.businessCategories : categoriesRaw;
  const businessCategories = businessCategoriesRaw.flatMap((entry): CategoryInfo[] => {
    const candidate = isRecord(entry) && isRecord(entry.category) ? entry.category : entry;
    const category = parseCategoryInfo(candidate); return category ? [category] : [];
  });
  const products = Array.isArray(raw.products) ? raw.products.map(parseProduct).filter((item): item is Product => item !== null) : [];
  const rawLocation = isRecord(raw.location) ? raw.location : null;
  const location: SellerLocation = rawLocation ? {
    id: getString(rawLocation.id) ?? undefined, area: getString(rawLocation.area, "") ?? "",
    street: getString(rawLocation.street), address: getString(rawLocation.address), hasDirections: rawLocation.hasDirections === true,
  } : null;
  const publicContacts = Array.isArray(raw.publicContacts) ? raw.publicContacts.flatMap((entry): PublicContact[] => {
    if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.label !== "string" || typeof entry.phone !== "string") return [];
    return [{ id: entry.id, label: entry.label, phone: entry.phone, whatsappEnabled: entry.whatsappEnabled === true }];
  }) : [];
  const verification: Verification = raw.verification === "VERIFIED" ? "VERIFIED" : "UNVERIFIED";
  const productCount = typeof raw.productCount === "number" && Number.isInteger(raw.productCount) && raw.productCount >= 0 ? raw.productCount : products.length;
  const averageRating = typeof raw.averageRating === "number" && Number.isFinite(raw.averageRating) ? Math.max(0, Math.min(5, raw.averageRating)) : 0;
  const reviewCount = typeof raw.reviewCount === "number" && Number.isInteger(raw.reviewCount) && raw.reviewCount >= 0 ? raw.reviewCount : 0;
  return {
    id: raw.id, name: getString(raw.name, "ReMarket Seller") ?? "ReMarket Seller", ownerName: getString(raw.ownerName),
    description: getString(raw.description), location, availability: isAvailability(raw.availability), verification,
    verified: raw.verified === true || verification === "VERIFIED", category: getString(raw.category) ?? categories[0] ?? null,
    categories, businessCategories, productCount, products,
    publicContacts, imageUrl: getString(raw.imageUrl), averageRating, reviewCount,
    performanceLevel: getString(raw.performanceLevel) ?? null,
  };
}

function SellerPageContent({ id }: { id: string }) {
  const [seller, setSeller] = useState<Seller | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [notFound, setNotFound] = useState(false), [directionsLoading, setDirectionsLoading] = useState(false);
  const [currentUserRole, setCurrentUserRole] = useState<ReMarketRole | null>(null), [currentUserLoading, setCurrentUserLoading] = useState(true);
  const [reviews, setReviews] = useState<Review[]>([]), [reviewsLoading, setReviewsLoading] = useState(true), [reviewsLoadingMore, setReviewsLoadingMore] = useState(false), [reviewsHasMore, setReviewsHasMore] = useState(false), [reviewsPage, setReviewsPage] = useState(1);
  const [reviewError, setReviewError] = useState(""), [reviewSuccess, setReviewSuccess] = useState(""), [reviewRating, setReviewRating] = useState(0), [reviewComment, setReviewComment] = useState(""), [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null), [editingRating, setEditingRating] = useState(0), [editingComment, setEditingComment] = useState(""), [reviewUpdatingId, setReviewUpdatingId] = useState<string | null>(null), [reviewDeletingId, setReviewDeletingId] = useState<string | null>(null);
  const [ratingBreakdown, setRatingBreakdown] = useState<RatingBreakdown>(EMPTY_BREAKDOWN), reviewRequestId = useRef(0);
  const [shareNotice, setShareNotice] = useState(""), [productSearch, setProductSearch] = useState(""), [activeProductCategory, setActiveProductCategory] = useState("All");

  useEffect(() => {
    let cancelled = false;
    async function loadUser() {
      try {
        const session = await getSession(); if (cancelled) return;
        const role = session?.user?.role;
        setCurrentUserRole(role === "ADMIN" || role === "SELLER" || role === "BUYER" ? role : null);
      } catch (err) { console.error("Seller page session lookup error:", err); if (!cancelled) setCurrentUserRole(null); }
      finally { if (!cancelled) setCurrentUserLoading(false); }
    }
    void loadUser(); return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function loadSeller() {
      setLoading(true); setError(""); setNotFound(false);
      try {
        const response = await fetch(`/api/businesses/${encodeURIComponent(id)}`, { cache: "no-store", headers: { Accept: "application/json" }, signal: controller.signal });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) { if (response.status === 404) setNotFound(true); throw new Error(isRecord(payload) && typeof payload.error === "string" ? payload.error : "Unable to load seller."); }
        const raw = isRecord(payload) && "business" in payload ? payload.business : payload;
        const normalized = normalizeSeller(raw); if (!normalized) throw new Error("Seller information was not found.");
        if (!controller.signal.aborted) setSeller(normalized);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.error("Seller page error:", err); if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load seller.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    if (id) void loadSeller(); return () => controller.abort();
  }, [id]);

  const loadReviews = useCallback(async (page = 1, append = false) => {
    if (!id) return;
    const requestId = ++reviewRequestId.current;
    try {
      if (!append) setReviewsLoading(true); setReviewError("");
      const response = await fetch(`/api/businesses/${encodeURIComponent(id)}/reviews?page=${page}&pageSize=10`, { cache: "no-store" });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(isRecord(payload) && typeof payload.error === "string" ? payload.error : "Unable to load reviews.");
      if (requestId !== reviewRequestId.current) return;
      const data = isRecord(payload) ? payload : {}, rawReviews = Array.isArray(data.reviews) ? data.reviews : [];
      const normalized = rawReviews.flatMap((raw): Review[] => {
        if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.rating !== "number" || !isRecord(raw.user)) return [];
        const rating = Number.isInteger(raw.rating) ? Math.min(5, Math.max(1, raw.rating)) : 0; if (rating < 1) return [];
        return [{ id: raw.id, rating, comment: getString(raw.comment), createdAt: getString(raw.createdAt, "") ?? "", updatedAt: getString(raw.updatedAt, "") ?? "", isOwnReview: raw.isOwnReview === true, user: { name: getString(raw.user.name, "ReMarket user") ?? "ReMarket user" } }];
      });
      const average = typeof data.averageRating === "number" && Number.isFinite(data.averageRating) ? Math.max(0, Math.min(5, data.averageRating)) : 0;
      const count = typeof data.reviewCount === "number" && Number.isInteger(data.reviewCount) && data.reviewCount >= 0 ? data.reviewCount : normalized.length;
      const breakdown: RatingBreakdown = { ...EMPTY_BREAKDOWN };
      const rawBreakdown = data.ratingBreakdown;
      if (isRecord(rawBreakdown)) {
        ([1, 2, 3, 4, 5] as const).forEach((rating) => {
          const value = rawBreakdown[String(rating)];
          if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
            breakdown[rating] = value;
          }
        });
      } else {
        normalized.forEach((review) => {
          breakdown[review.rating as 1 | 2 | 3 | 4 | 5] += 1;
        });
      }
      if (requestId !== reviewRequestId.current) return;
      setReviews((current) => append ? [...current, ...normalized] : normalized);
      setReviewsPage(typeof data.page === "number" && Number.isInteger(data.page) ? data.page : page);
      setReviewsHasMore(data.hasMore === true); setRatingBreakdown(breakdown);
      setSeller((current) => current ? { ...current, averageRating: average, reviewCount: count } : current);
    } catch (err) {
      if (requestId !== reviewRequestId.current) return;
      console.error("Reviews load error:", err); setReviewError(err instanceof Error ? err.message : "Unable to load reviews.");
    } finally { if (requestId === reviewRequestId.current && !append) setReviewsLoading(false); }
  }, [id]);
  useEffect(() => { void loadReviews(); return () => { reviewRequestId.current += 1; }; }, [loadReviews]);

  async function loadMoreReviews() {
    if (reviewsLoadingMore || reviewsLoading || !reviewsHasMore) return;
    setReviewsLoadingMore(true); try { await loadReviews(reviewsPage + 1, true); } finally { setReviewsLoadingMore(false); }
  }
  function trackContact(platform: string) {
    if (seller?.id && isContactEventPlatform(platform)) void trackContactEvent({ businessId: seller.id, platform });
  }
  const directionsUrl = seller?.id && (seller.location?.hasDirections || seller.location?.address) ? `/api/businesses/${encodeURIComponent(seller.id)}/directions` : "#";
  function openDirections() {
    if (!seller || directionsUrl === "#" || directionsLoading) return;
    trackContact("DIRECTIONS"); setDirectionsLoading(true);
    const opened = window.open("about:blank", "_blank"); if (opened) opened.opener = null;
    const navigate = (position?: GeolocationPosition) => {
      const url = new URL(directionsUrl, window.location.origin);
      if (position) { url.searchParams.set("originLat", String(position.coords.latitude)); url.searchParams.set("originLng", String(position.coords.longitude)); }
      if (opened && !opened.closed) opened.location.href = url.toString(); else window.location.assign(url.toString());
      setDirectionsLoading(false);
    };
    if (!navigator.geolocation) { navigate(); return; }
    navigator.geolocation.getCurrentPosition(navigate, () => navigate(), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }
  async function shareSeller() {
    if (!seller) return;
    const shareData = { title: seller.name, text: `Discover ${seller.name} on ReMarket.`, url: window.location.href };
    try { if (navigator.share) await navigator.share(shareData); else { await navigator.clipboard.writeText(window.location.href); setShareNotice("Seller link copied."); } }
    catch (err) { if (err instanceof Error && err.name !== "AbortError") setShareNotice("Unable to share this seller right now."); }
  }
  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (reviewSubmitting || !seller) return;
    if (currentUserRole !== "BUYER") { setReviewError(currentUserRole ? "Only buyer accounts can leave business reviews." : "Sign in as a buyer to leave a review."); return; }
    if (reviewRating < 1 || reviewRating > 5) { setReviewError("Please select a rating from 1 to 5 stars."); return; }
    if (reviewComment.trim().length > 2000) { setReviewError("Your review must be 2,000 characters or fewer."); return; }
    setReviewSubmitting(true); setReviewError(""); setReviewSuccess("");
    try {
      const response = await fetch(`/api/businesses/${encodeURIComponent(id)}/reviews`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rating: reviewRating, comment: reviewComment }) });
      const payload: unknown = await response.json().catch(() => null);
      if (response.status === 401) throw new Error("Sign in as a buyer to leave a review.");
      if (response.status === 403) throw new Error("Only buyer accounts can leave business reviews.");
      if (!response.ok) throw new Error(isRecord(payload) && typeof payload.error === "string" ? payload.error : response.status === 409 ? "You have already reviewed this business." : "Unable to submit your review.");
      setReviewRating(0); setReviewComment(""); setReviewSuccess("Your review was submitted successfully."); await loadReviews();
    } catch (err) { setReviewError(err instanceof Error ? err.message : "Something went wrong. Please try again."); }
    finally { setReviewSubmitting(false); }
  }
  function beginEditReview(review: Review) { setReviewError(""); setReviewSuccess(""); setEditingReviewId(review.id); setEditingRating(review.rating); setEditingComment(review.comment ?? ""); }
  function cancelEditReview() { if (reviewUpdatingId) return; setEditingReviewId(null); setEditingRating(0); setEditingComment(""); setReviewError(""); }
  async function updateReview(reviewId: string) {
    if (reviewUpdatingId || editingReviewId !== reviewId) return;
    if (currentUserRole !== "BUYER") { setReviewError("Only buyer accounts can manage reviews."); return; }
    if (editingRating < 1 || editingRating > 5) { setReviewError("Please select a rating from 1 to 5 stars."); return; }
    if (editingComment.trim().length > 2000) { setReviewError("Your review must be 2,000 characters or fewer."); return; }
    setReviewUpdatingId(reviewId); setReviewError(""); setReviewSuccess("");
    try {
      const response = await fetch(`/api/businesses/${encodeURIComponent(id)}/reviews/${encodeURIComponent(reviewId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rating: editingRating, comment: editingComment }) });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(isRecord(payload) && typeof payload.error === "string" ? payload.error : "Unable to update your review.");
      setEditingReviewId(null); setEditingRating(0); setEditingComment(""); setReviewSuccess("Your review was updated successfully."); await loadReviews();
    } catch (err) { setReviewError(err instanceof Error ? err.message : "Something went wrong. Please try again."); }
    finally { setReviewUpdatingId(null); }
  }
  async function deleteReview(reviewId: string) {
    if (reviewDeletingId || currentUserRole !== "BUYER" || !window.confirm("Delete your review from this business?")) return;
    setReviewDeletingId(reviewId); setReviewError(""); setReviewSuccess("");
    try {
      const response = await fetch(`/api/businesses/${encodeURIComponent(id)}/reviews/${encodeURIComponent(reviewId)}`, { method: "DELETE" });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(isRecord(payload) && typeof payload.error === "string" ? payload.error : "Unable to delete your review.");
      if (editingReviewId === reviewId) cancelEditReview(); setReviewSuccess("Your review was deleted successfully."); await loadReviews();
    } catch (err) { setReviewError(err instanceof Error ? err.message : "Something went wrong. Please try again."); }
    finally { setReviewDeletingId(null); }
  }

  const productCategories = useMemo(() => {
    const unique = new Map<string, CategoryInfo>();
    seller?.products.forEach((product) => { if (product.category) unique.set(categoryKey(product.category), product.category); });
    return [...unique.values()].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b)));
  }, [seller?.products]);
  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();
    return (seller?.products ?? []).filter((product) => {
      const matchesCategory = activeProductCategory === "All" || (product.category ? categoryKey(product.category) === activeProductCategory : false);
      const searchable = [product.name, product.description ?? "", categoryLabel(product.category), ...product.keywords].join(" ").toLowerCase();
      return matchesCategory && (!query || searchable.includes(query));
    });
  }, [seller?.products, productSearch, activeProductCategory]);

  const cardProducts = useMemo<StorefrontProduct[]>(
    () =>
      filteredProducts.map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        price: product.price,
        originalPrice: product.originalPrice,
        rating: product.rating,
        reviewCount: product.reviewCount,
        stockQuantity: product.stockQuantity,
        hasShippingMeasurements: product.hasShippingMeasurements && product.isPurchaseReady,
        availability: product.availability,
        imageUrl: getProductImages(product)[0]?.url ?? null,
        category: product.category?.name ?? null,
        area: seller?.location?.area || null,
        businessId: seller?.id ?? null,
        businessName: seller?.name ?? null,
        verified: seller?.verified ?? false,
      })),
    [filteredProducts, seller],
  );
  const [activeSection, setActiveSection] = useState("seller-products");

  /* Highlight the store tab for the section in view. */
  useEffect(() => {
    if (!seller) return;
    const ids = ["seller-products", "seller-reviews", "seller-about"];
    const nodes = ids.map((sectionId) => document.getElementById(sectionId)).filter((node): node is HTMLElement => node !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActiveSection(visible.target.id);
      },
      { rootMargin: "-35% 0px -55% 0px" },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [seller]);

  const resetProductFilters = () => { setProductSearch(""); setActiveProductCategory("All"); };

  if (!id || notFound) {
    return (
      <StorefrontShell>
        <div className="rm2-narrow mt-6">
          <EmptyState icon={<Store />} title="Seller not found" body="This store may have been removed or is no longer available." action={<Link href="/shop" className="rm2-btn rm2-btn-primary">Browse products <ArrowRight className="h-4 w-4" /></Link>} />
        </div>
      </StorefrontShell>
    );
  }

  if (loading) {
    return (
      <StorefrontShell>
        <div role="status" aria-busy="true" aria-label="Loading store">
          <span className="rm2-shimmer block h-[190px] rounded-[24px] md:h-[230px]" />
          <div className="mt-4"><ProductGrid products={[]} loading skeletonCount={10} /></div>
        </div>
      </StorefrontShell>
    );
  }

  if (error || !seller) {
    return (
      <StorefrontShell>
        <div className="rm2-narrow mt-6">
          <ErrorState title="Unable to load this store" message={error || "We could not load this seller profile."} onRetry={() => window.location.reload()} />
        </div>
      </StorefrontShell>
    );
  }

  const locationText = [seller.location?.area, seller.location?.street, seller.location?.address].filter(Boolean).join(" · ");

  return (
    <StorefrontShell>
      <div className="mb-3"><Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Stores", href: "/near-me" }, { label: seller.name }]} /></div>

      {/* ------------------------------------------------ store hero */}
      <section className="rm2-store-hero rm2-fade-in" aria-labelledby="store-name">
        <div className="rm2-store-cover" aria-hidden="true" />
        <div className="rm2-store-body">
          <span className="rm2-store-avatar">
            {seller.imageUrl ? <img src={seller.imageUrl} alt={`${seller.name} logo`} /> : getInitials(seller.name)}
          </span>
          <div className="rm2-store-id">
            <h1 id="store-name" className="rm2-store-title">
              <span className="min-w-0">{seller.name}</span>
              {seller.verified && <BadgeCheck aria-label="Verified seller" />}
            </h1>
            <div className="rm2-store-stats">
              <span><Package aria-hidden="true" />{seller.productCount.toLocaleString("en-NG")} products</span>
              <a href="#seller-reviews"><Star aria-hidden="true" className="fill-[#f5a524] text-[#f5a524]" />{seller.reviewCount > 0 ? `${seller.averageRating.toFixed(1)} (${seller.reviewCount.toLocaleString("en-NG")})` : "No reviews yet"}</a>
              {seller.location?.area && <span><MapPin aria-hidden="true" />{seller.location.area}</span>}
              <StatusPill tone={seller.availability === "AVAILABLE" ? "success" : seller.availability === "UNAVAILABLE" ? "neutral" : "warning"}>
                {seller.availability === "AVAILABLE" ? "Open for orders" : getAvailabilityLabel(seller.availability)}
              </StatusPill>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <SellerLevelBadge level={seller.performanceLevel} />
              <FollowStoreButton businessId={seller.id} />
            </div>
          </div>
          <div className="rm2-store-actions">
            <a href="#seller-contact" className="rm2-btn rm2-btn-primary"><MessageCircle className="h-4 w-4" aria-hidden="true" />Contact</a>
            {directionsUrl !== "#" && (
              <button type="button" onClick={openDirections} disabled={directionsLoading} className="rm2-btn rm2-btn-ghost">
                {directionsLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" aria-hidden="true" />}Directions
              </button>
            )}
            <button type="button" onClick={() => void shareSeller()} aria-label="Share store" className="rm2-btn rm2-btn-ghost"><Share2 className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Share</span></button>
          </div>
        </div>
      </section>

      <nav className="rm2-store-nav" aria-label="Store sections">
        <div className="rm2-tabs">
          <a href="#seller-products" aria-current={activeSection === "seller-products" ? "page" : undefined}>Products <span className="rm2-tab-count">{seller.productCount}</span></a>
          <a href="#seller-reviews" aria-current={activeSection === "seller-reviews" ? "page" : undefined}>Reviews <span className="rm2-tab-count">{seller.reviewCount}</span></a>
          <a href="#seller-about" aria-current={activeSection === "seller-about" ? "page" : undefined}>About</a>
        </div>
      </nav>

      {shareNotice && <div className="mb-3"><Notice tone="info" onDismiss={() => setShareNotice("")}>{shareNotice}</Notice></div>}

      <div className="rm2-store-layout">
        <div className="min-w-0">
          {/* --------------------------------------------- products */}
          <section id="seller-products" className="scroll-mt-40" aria-labelledby="store-products-heading">
            <h2 id="store-products-heading" className="sr-only">Products</h2>
            {seller.products.length > 0 && (
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <label className="rm2-input-wrap min-w-0 flex-1 sm:max-w-[360px]">
                  <Search aria-hidden="true" />
                  <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder={`Search ${seller.name}`} aria-label="Search this store" className="rm2-input" type="search" />
                </label>
                <span className="text-[12.5px] text-[var(--rm2-muted)] sm:ml-auto">
                  {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"}
                  {(productSearch || activeProductCategory !== "All") && (
                    <button type="button" onClick={resetProductFilters} className="ml-2 font-bold text-[var(--rm2-orange-700)]">Reset</button>
                  )}
                </span>
              </div>
            )}
            {productCategories.length > 1 && (
              <div className="rm2-subcats" role="group" aria-label="Filter by category">
                <button type="button" className="rm2-chip" data-active={activeProductCategory === "All" || undefined} onClick={() => setActiveProductCategory("All")}>All</button>
                {productCategories.map((category) => {
                  const key = categoryKey(category);
                  return (
                    <button key={key} type="button" className="rm2-chip" data-active={activeProductCategory === key || undefined} onClick={() => setActiveProductCategory(key)}>
                      {categoryLabel(category)}
                    </button>
                  );
                })}
              </div>
            )}

            {seller.products.length === 0 ? (
              <EmptyState icon={<Package />} title="No products listed yet" body="Contact ReMarket to ask about this business’s current stock." />
            ) : filteredProducts.length === 0 ? (
              <EmptyState icon={<Search />} title="No matching products" body="Try another search or category." action={<button type="button" onClick={resetProductFilters} className="rm2-btn rm2-btn-ghost">Reset filters</button>} />
            ) : (
              <ProductGrid products={cardProducts} priorityCount={5} />
            )}
          </section>

          {/* ---------------------------------------------- reviews */}
          <section id="seller-reviews" className="rm2-section scroll-mt-40" aria-labelledby="store-reviews-heading">
            <div className="rm2-section-head">
              <div>
                <h2 id="store-reviews-heading" className="rm2-section-title">Ratings &amp; reviews</h2>
                <p className="rm2-section-sub">From ReMarket buyers</p>
              </div>
            </div>
            <div className="rm2-stack">
              {reviewSuccess && <Notice tone="success" onDismiss={() => setReviewSuccess("")}>{reviewSuccess}</Notice>}
              {reviewError && <Notice tone="error" onDismiss={() => setReviewError("")}>{reviewError}</Notice>}

              <div className="rm2-panel rm2-panel--pad">
                <div className="rm2-rating-summary">
                  <div className="text-center md:text-left">
                    <p className="rm2-rating-big">{seller.reviewCount > 0 ? seller.averageRating.toFixed(1) : "—"}</p>
                    <div className="mt-2"><RatingStars rating={seller.averageRating} size={17} /></div>
                    <p className="mt-1 text-[12.5px] text-[var(--rm2-muted)]">{seller.reviewCount} {seller.reviewCount === 1 ? "review" : "reviews"}</p>
                  </div>
                  <div className="rm2-bars">
                    {([5, 4, 3, 2, 1] as const).map((rating) => {
                      const count = ratingBreakdown[rating];
                      const percent = seller.reviewCount > 0 ? Math.min(100, Math.round((count / seller.reviewCount) * 100)) : 0;
                      return (
                        <div key={rating} className="rm2-bar-row">
                          <span>{rating}</span><Star aria-hidden="true" />
                          <span className="rm2-bar"><span style={{ width: `${percent}%` }} /></span>
                          <span className="text-right">{count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rm2-panel rm2-panel--pad">
                {currentUserLoading ? (
                  <p className="flex items-center justify-center gap-2 py-4 text-[13px] text-[var(--rm2-muted)]"><LoaderCircle className="h-4 w-4 animate-spin" />Checking your account…</p>
                ) : currentUserRole === "BUYER" ? (
                  <form onSubmit={submitReview}>
                    <h3 className="rm2-panel-title">Rate this store</h3>
                    <p className="mt-0.5 text-[12.5px] text-[var(--rm2-muted)]">How was your experience with {seller.name}?</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <div className="rm2-star-input" role="radiogroup" aria-label="Your rating">
                        {[1, 2, 3, 4, 5].map((rating) => (
                          <button key={rating} type="button" role="radio" aria-label={`Rate ${rating} out of 5`} aria-checked={reviewRating === rating} onClick={() => setReviewRating(rating)}>
                            <Star data-on={rating <= reviewRating} />
                          </button>
                        ))}
                      </div>
                      <span className="text-[13px] font-semibold text-[var(--rm2-muted)]"><RatingLabel rating={reviewRating} /></span>
                    </div>
                    <textarea aria-label="Write your business review" value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} rows={3} maxLength={2000} placeholder="Tell other buyers what it was like…" className="rm2-textarea mt-3" />
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <span className="text-[11.5px] text-[var(--rm2-muted)]">{reviewComment.length}/2000</span>
                      <button type="submit" disabled={reviewSubmitting} className="rm2-btn rm2-btn-primary">
                        {reviewSubmitting ? <><LoaderCircle className="h-4 w-4 animate-spin" />Submitting…</> : "Post review"}
                      </button>
                    </div>
                  </form>
                ) : currentUserRole === null ? (
                  <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="rm2-panel-title">Bought from this store?</h3>
                      <p className="text-[12.5px] text-[var(--rm2-muted)]">Sign in with a buyer account to leave a review.</p>
                    </div>
                    <div className="flex gap-2">
                      <Link href={`/buyer/login?callbackUrl=${encodeURIComponent(`/seller/${id}#seller-reviews`)}`} className="rm2-btn rm2-btn-primary rm2-btn-sm">Sign in</Link>
                      <Link href="/buyer/signup" className="rm2-btn rm2-btn-ghost rm2-btn-sm">Create account</Link>
                    </div>
                  </div>
                ) : (
                  <p className="text-[13px] text-[var(--rm2-muted)]">Only buyer accounts can review businesses.</p>
                )}
              </div>

              <div className="rm2-panel rm2-panel--pad">
                {reviewsLoading ? (
                  <p className="flex items-center justify-center gap-2 py-6 text-[13px] text-[var(--rm2-muted)]"><LoaderCircle className="h-4 w-4 animate-spin" />Loading reviews…</p>
                ) : reviews.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-[var(--rm2-muted)]">No reviews yet. Be the first to rate this business.</p>
                ) : (
                  reviews.map((review) => {
                    const own = currentUserRole === "BUYER" && review.isOwnReview;
                    const editing = editingReviewId === review.id;
                    return (
                      <article key={review.id} className="rm2-review">
                        <div className="flex items-start gap-3">
                          <span className="rm2-avatar">{initials(review.user.name)}</span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="text-[13.5px] font-bold text-[var(--rm2-ink)]">{review.user.name}{own && <span className="ml-2 text-[11.5px] font-semibold text-[var(--rm2-orange-700)]">You</span>}</p>
                                <p className="text-[11.5px] text-[var(--rm2-muted)]">{formatReviewDate(review.createdAt)}{review.updatedAt !== review.createdAt ? " · Edited" : ""}</p>
                              </div>
                              {own && !editing && (
                                <div className="flex gap-1">
                                  <button type="button" onClick={() => beginEditReview(review)} className="rm2-btn rm2-btn-quiet rm2-btn-sm"><Pencil className="h-3.5 w-3.5" />Edit</button>
                                  <button type="button" onClick={() => void deleteReview(review.id)} disabled={reviewDeletingId === review.id} className="rm2-btn rm2-btn-quiet rm2-btn-sm text-[#b42318]">
                                    {reviewDeletingId === review.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}Delete
                                  </button>
                                </div>
                              )}
                            </div>
                            {!editing ? (
                              <>
                                <div className="mt-1.5"><RatingStars rating={review.rating} size={13} /></div>
                                {review.comment && <p className="mt-1.5 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--rm2-text)]">{review.comment}</p>}
                              </>
                            ) : (
                              <div className="mt-2">
                                <div className="flex items-center gap-2">
                                  <div className="rm2-star-input">
                                    {[1, 2, 3, 4, 5].map((rating) => (
                                      <button key={rating} type="button" aria-label={`Change rating to ${rating}`} onClick={() => setEditingRating(rating)}><Star data-on={rating <= editingRating} /></button>
                                    ))}
                                  </div>
                                  <span className="text-[12.5px] text-[var(--rm2-muted)]"><RatingLabel rating={editingRating} /></span>
                                </div>
                                <textarea aria-label={`Edit review by ${review.user.name}`} value={editingComment} onChange={(event) => setEditingComment(event.target.value)} maxLength={2000} rows={3} className="rm2-textarea mt-2" />
                                <div className="mt-2 flex justify-end gap-2">
                                  <button type="button" onClick={cancelEditReview} disabled={reviewUpdatingId === review.id} className="rm2-btn rm2-btn-ghost rm2-btn-sm">Cancel</button>
                                  <button type="button" onClick={() => void updateReview(review.id)} disabled={reviewUpdatingId === review.id} className="rm2-btn rm2-btn-primary rm2-btn-sm">{reviewUpdatingId === review.id ? "Saving…" : "Save changes"}</button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
                {reviewsHasMore && !reviewsLoading && (
                  <div className="mt-3 flex justify-center">
                    <button type="button" onClick={() => void loadMoreReviews()} disabled={reviewsLoadingMore} className="rm2-btn rm2-btn-ghost rm2-btn-sm">
                      {reviewsLoadingMore ? <><LoaderCircle className="h-4 w-4 animate-spin" />Loading…</> : "Show more reviews"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* ------------------------------------------------- about */}
          <section id="seller-about" className="rm2-section scroll-mt-40" aria-labelledby="store-about-heading">
            <div className="rm2-panel rm2-panel--pad">
              <h2 id="store-about-heading" className="rm2-panel-title">About {seller.name}</h2>
              {seller.ownerName && <p className="mt-0.5 text-[12.5px] text-[var(--rm2-muted)]">Run by {seller.ownerName}</p>}
              <p className="rm2-prose mt-3">{seller.description || "Explore products from this local business. Contact ReMarket for help confirming current offers and availability."}</p>
              {(seller.businessCategories.length > 0 || seller.categories.length > 0) && (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {seller.businessCategories.length > 0
                    ? seller.businessCategories.map((category) => (
                        <Link key={category.id ?? categoryLabel(category)} href={categoryHref(category)} className="rm2-chip">{categoryLabel(category)}</Link>
                      ))
                    : seller.categories.map((category) => <span key={category} className="rm2-chip">{category}</span>)}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ------------------------------------------------- contact */}
        <aside className="rm2-store-aside min-w-0">
          <section id="seller-contact" className="rm2-panel rm2-panel--pad scroll-mt-40" aria-labelledby="store-contact-heading">
            <h2 id="store-contact-heading" className="rm2-panel-title">Contact ReMarket</h2>
            <p className="mt-0.5 text-[12.5px] text-[var(--rm2-muted)]">Our team helps you reach this business.</p>
            <div className="mt-3 flex flex-col gap-2">
              {seller.publicContacts.length > 0 ? (
                seller.publicContacts.map((contact) => (
                  <div key={contact.id} className="rm2-contact">
                    <div className="min-w-0">
                      <p className="rm2-contact-label truncate">{contact.label}</p>
                      <a href={`tel:${contact.phone}`} onClick={() => trackContact("PHONE")} className="rm2-contact-phone">{contact.phone}</a>
                    </div>
                    <div className="rm2-contact-actions">
                      <a href={`tel:${contact.phone}`} onClick={() => trackContact("PHONE")} className="rm2-icon-btn" aria-label={`Call ${contact.label}`}><Phone aria-hidden="true" /></a>
                      {contact.whatsappEnabled && (
                        <a href={`https://wa.me/${contact.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" onClick={() => trackContact("WHATSAPP")} className="rm2-icon-btn" style={{ background: "#e7f6ee", color: "var(--rm2-green)" }} aria-label={`WhatsApp ${contact.label}`}>
                          <MessageCircle aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <p className="rounded-xl bg-[#f8f9fa] px-3 py-3 text-[12.5px] text-[var(--rm2-muted)]">No public contact numbers have been set up yet.</p>
              )}
              {directionsUrl !== "#" && (
                <button type="button" onClick={openDirections} disabled={directionsLoading} className="rm2-btn rm2-btn-ghost rm2-btn-block justify-between">
                  <span className="inline-flex items-center gap-2"><MapPin className="h-4 w-4" />{directionsLoading ? "Opening directions…" : "Get directions"}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {locationText && (
              <p className="mt-3 flex items-start gap-2 rounded-xl bg-[#f8f9fa] p-3 text-[12.5px] font-semibold leading-relaxed text-[var(--rm2-text)]">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm2-orange)]" aria-hidden="true" />{locationText}
              </p>
            )}
            <p className="mt-3 text-[11.5px] text-[var(--rm2-muted)]">Public numbers are managed by ReMarket administrators.</p>
          </section>
        </aside>
      </div>
    </StorefrontShell>
  );
}

/** Rendered by the server page app/seller/[id]/page.tsx (metadata, JSON-LD, slug redirect). */
export default function SellerStorefrontClient({ id }: { id: string }) {
  return <SellerPageContent key={id} id={id} />;
}
