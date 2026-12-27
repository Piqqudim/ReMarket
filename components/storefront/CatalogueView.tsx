"use client";

import { trackSearchClick } from "@/components/product/useEngagement";
import { idFromSlugParam } from "@/lib/seo";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  LayoutGrid,
  MapPin,
  PackageCheck,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Tag,
  X,
} from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";
import AreaAutocomplete, { type AreaSelection } from "@/components/filters/AreaAutocomplete";
import { ProductGrid } from "@/components/storefront/ProductCard";
import { EmptyState, ErrorState, Notice, Pager, Sheet, Breadcrumbs } from "@/components/storefront/ui";
import {
  cleanString,
  isRecord,
  parseOptionalNumber,
  type Availability,
  type StorefrontProduct,
} from "@/components/storefront/product-model";
import { mergeCategories, type ApiCategory, type ReMarketCategory } from "@/lib/categories";

/* -------------------------------------------------------------------------- */
/* Shared catalogue for /shop and /search.                                     */
/* Both routes call GET /api/search with the same query parameters, so they    */
/* share one view. Filters live in the URL; this component only reads it.      */
/* -------------------------------------------------------------------------- */

export type SortMode = "relevance" | "newest" | "price-asc" | "price-desc";

export type CatalogueFilters = {
  query: string;
  category: string;
  categoryId: string;
  state: string;
  lga: string;
  area: string;
  minPrice: string;
  maxPrice: string;
  availability: Availability | "";
  verified: boolean;
  sort: SortMode;
};

type CatalogueCategory = ReMarketCategory & {
  parentId: string | null;
  imageUrl: string | null;
  sortOrder: number;
  children: CatalogueCategory[];
};
type LocationLgaGroup = { lga: string; areas: string[] };
type LocationStateGroup = { state: string; groups: LocationLgaGroup[] };
type RawCategory = {
  id: string;
  name: string;
  iconKey: string | null;
  isActive: boolean;
  sortOrder: number;
  parentId: string | null;
  imageUrl: string | null;
};

export const CATALOGUE_PAGE_SIZE = 28; // 4 full rows at 7 per row
const PRODUCT_REFRESH_INTERVAL_MS = 30_000;
const MAX_PRICE_VALUE = 1_000_000_000;

const SORT_LABELS: Record<SortMode, string> = {
  relevance: "Best match",
  newest: "Newest",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
};

const PRICE_PRESETS: Array<{ label: string; min: string; max: string }> = [
  { label: "Under ₦5k", min: "", max: "5000" },
  { label: "₦5k – ₦20k", min: "5000", max: "20000" },
  { label: "₦20k – ₦100k", min: "20000", max: "100000" },
  { label: "₦100k+", min: "100000", max: "" },
];

/* ------------------------------------------------------------ URL parsing */

export function parseSortMode(value: string | null, fallback: SortMode): SortMode {
  return value === "relevance" || value === "price-asc" || value === "price-desc" || value === "newest" ? value : fallback;
}
function parseAvailabilityFilter(value: string | null): Availability | "" {
  return value === "AVAILABLE" || value === "ASK_SELLER" || value === "UNAVAILABLE" ? value : "";
}
export function parsePage(value: string | null): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, 100_000) : 1;
}

export function readCatalogueFilters(params: URLSearchParams, defaultSort: SortMode): CatalogueFilters {
  return {
    query: params.get("q") ?? "",
    category: params.get("category") ?? "",
    categoryId: params.get("categoryId") ?? "",
    state: params.get("state") ?? "",
    lga: params.get("lga") ?? "",
    area: params.get("area") ?? params.get("location") ?? "",
    minPrice: params.get("minPrice") ?? "",
    maxPrice: params.get("maxPrice") ?? "",
    availability: parseAvailabilityFilter(params.get("availability")),
    verified: params.get("verified") === "true",
    sort: parseSortMode(params.get("sort"), defaultSort),
  };
}

function buildApiParams(filters: CatalogueFilters, page: number): URLSearchParams {
  const params = new URLSearchParams({ type: "product", pageSize: String(CATALOGUE_PAGE_SIZE), sort: filters.sort, page: String(page) });
  const fields: Array<[string, string]> = [
    ["q", filters.query], ["category", filters.category], ["categoryId", filters.categoryId],
    ["state", filters.state], ["lga", filters.lga], ["area", filters.area],
    ["minPrice", filters.minPrice], ["maxPrice", filters.maxPrice], ["availability", filters.availability],
  ];
  fields.forEach(([key, value]) => { if (value.trim()) params.set(key, value.trim()); });
  if (filters.verified) params.set("verified", "true");
  return params;
}

function buildPageUrl(basePath: string, filters: CatalogueFilters, page: number, defaultSort: SortMode): string {
  const params = new URLSearchParams({ type: "product" });
  const fields: Array<[string, string]> = [
    ["q", filters.query], ["category", filters.category], ["categoryId", filters.categoryId],
    ["state", filters.state], ["lga", filters.lga], ["area", filters.area],
    ["minPrice", filters.minPrice], ["maxPrice", filters.maxPrice], ["availability", filters.availability],
  ];
  fields.forEach(([key, value]) => { if (value.trim()) params.set(key, value.trim()); });
  if (filters.verified) params.set("verified", "true");
  if (filters.sort !== defaultSort) params.set("sort", filters.sort);
  if (page > 1) params.set("page", String(page));
  return `${basePath}?${params.toString()}`;
}

/* ------------------------------------------------------- data parsing */

function parseCategoryRows(payload: unknown): RawCategory[] {
  if (!isRecord(payload)) return [];
  const source = Array.isArray(payload.navigationCategories) && payload.navigationCategories.length ? payload.navigationCategories : payload.categories;
  if (!Array.isArray(source)) return [];
  const rows: RawCategory[] = [];
  const visited = new Set<string>();
  const visit = (items: unknown[], inheritedParentId: string | null) => {
    for (const value of items) {
      if (!isRecord(value)) continue;
      const id = cleanString(value.id);
      const name = cleanString(value.name);
      if (!id || !name || visited.has(id)) continue;
      visited.add(id);
      rows.push({
        id,
        name,
        iconKey: cleanString(value.iconKey),
        isActive: value.isActive !== false,
        sortOrder: typeof value.sortOrder === "number" && Number.isFinite(value.sortOrder) ? value.sortOrder : 0,
        parentId: cleanString(value.parentId) ?? inheritedParentId,
        imageUrl: cleanString(value.imageUrl),
      });
      if (Array.isArray(value.children)) visit(value.children, id);
    }
  };
  visit(source, null);
  return rows;
}

function sortCategoryTree(items: CatalogueCategory[]): CatalogueCategory[] {
  return [...items]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((item) => ({ ...item, children: sortCategoryTree(item.children) }));
}

function parseCategoryTree(payload: unknown): CatalogueCategory[] {
  const rows = parseCategoryRows(payload).filter((item) => item.isActive);
  if (!rows.length) return [];
  const apiCategories: ApiCategory[] = rows.map((item) => ({ id: item.id, name: item.name, iconKey: item.iconKey, isActive: item.isActive, sortOrder: item.sortOrder }));
  const merged = mergeCategories(apiCategories);
  const displayById = new Map<string, ReMarketCategory>(merged.map((item) => [item.id, item]));
  const nodes: CatalogueCategory[] = rows.flatMap((item) => {
    const display = displayById.get(item.id);
    return display ? [{ ...display, parentId: item.parentId, imageUrl: item.imageUrl, sortOrder: item.sortOrder, children: [] }] : [];
  });
  const byId = new Map(nodes.map((item) => [item.id, item]));
  const roots: CatalogueCategory[] = [];
  for (const node of nodes) {
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const attached = new Set<string>();
  const mark = (items: CatalogueCategory[], trail = new Set<string>()) => {
    for (const item of items) {
      if (trail.has(item.id) || attached.has(item.id)) continue;
      attached.add(item.id);
      const next = new Set(trail);
      next.add(item.id);
      mark(item.children, next);
    }
  };
  mark(roots);
  const orphans = nodes.filter((item) => !attached.has(item.id));
  orphans.forEach((item) => { item.parentId = null; item.children = []; });
  return sortCategoryTree([...roots, ...orphans]);
}

function findCategoryById(categories: CatalogueCategory[], id: string): CatalogueCategory | null {
  for (const category of categories) {
    if (category.id === id) return category;
    const child = findCategoryById(category.children, id);
    if (child) return child;
  }
  return null;
}
function findCategoryByName(categories: CatalogueCategory[], name: string): CatalogueCategory | null {
  const target = name.trim().toLocaleLowerCase();
  if (!target) return null;
  for (const category of categories) {
    if (category.name.trim().toLocaleLowerCase() === target) return category;
    const child = findCategoryByName(category.children, name);
    if (child) return child;
  }
  return null;
}
function findParent(categories: CatalogueCategory[], child: CatalogueCategory | null): CatalogueCategory | null {
  if (!child?.parentId) return null;
  return findCategoryById(categories, child.parentId);
}

function parseLocationGroups(data: unknown): LocationStateGroup[] {
  if (!isRecord(data)) return [];
  const fromStateGroups = (Array.isArray(data.stateGroups) ? data.stateGroups : []).flatMap((raw): LocationStateGroup[] => {
    if (!isRecord(raw)) return [];
    const state = cleanString(raw.state) ?? cleanString(raw.name);
    const rawGroups = Array.isArray(raw.lgas) ? raw.lgas : Array.isArray(raw.groups) ? raw.groups : [];
    if (!state) return [];
    const groups = rawGroups.flatMap((item): LocationLgaGroup[] => {
      if (!isRecord(item) || typeof item.lga !== "string" || !Array.isArray(item.areas)) return [];
      const lga = item.lga.trim();
      const areas = Array.from(new Set(item.areas.flatMap((area) => (typeof area === "string" && area.trim() ? [area.trim()] : []))));
      return lga ? [{ lga, areas }] : [];
    });
    return groups.length ? [{ state, groups }] : [];
  });
  if (fromStateGroups.length) return fromStateGroups;

  if (isRecord(data.lgasByState)) {
    const parsed = Object.entries(data.lgasByState).flatMap(([stateName, rawLgas]) => {
      const groups = Array.isArray(rawLgas)
        ? rawLgas.flatMap((raw): LocationLgaGroup[] => {
            const lgaName = typeof raw === "string" ? raw.trim() : isRecord(raw) ? cleanString(raw.lga) ?? cleanString(raw.name) ?? "" : "";
            return lgaName ? [{ lga: lgaName, areas: [] }] : [];
          })
        : [];
      return stateName.trim() ? [{ state: stateName.trim(), groups }] : [];
    });
    if (parsed.length) return parsed;
  }

  if (Array.isArray(data.groups)) {
    const groups = data.groups.flatMap((item): LocationLgaGroup[] => {
      if (!isRecord(item) || typeof item.lga !== "string" || !Array.isArray(item.areas)) return [];
      const lga = item.lga.trim();
      const areas = item.areas.flatMap((area) => (typeof area === "string" && area.trim() ? [area.trim()] : []));
      return lga && areas.length ? [{ lga, areas }] : [];
    });
    if (groups.length) return [{ state: "Lagos", groups }];
  }

  if (Array.isArray(data.states)) {
    return data.states.flatMap((raw): LocationStateGroup[] => {
      const name = typeof raw === "string" ? raw.trim() : isRecord(raw) ? cleanString(raw.state) ?? cleanString(raw.name) ?? "" : "";
      return name ? [{ state: name, groups: [] }] : [];
    });
  }
  return [];
}

/** /api/search product → shared card model. */
function parseSearchProduct(value: unknown): StorefrontProduct | null {
  if (!isRecord(value)) return null;
  const seller = isRecord(value.seller) ? value.seller : null;
  const id = cleanString(value.id);
  const name = cleanString(value.name);
  if (!id || !name) return null;

  const images = (Array.isArray(value.images) ? value.images : [])
    .filter(isRecord)
    .map((image) => ({ url: cleanString(image.url), sortOrder: typeof image.sortOrder === "number" ? image.sortOrder : 0 }))
    .filter((image): image is { url: string; sortOrder: number } => Boolean(image.url))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const price = parseOptionalNumber(value.price);
  const originalCandidate = parseOptionalNumber(value.originalPrice);
  const rating = parseOptionalNumber(value.rating);
  const location = seller && isRecord(seller.location) ? seller.location : null;
  const category = isRecord(value.category) ? cleanString(value.category.name) : cleanString(value.category);
  const verification = seller ? cleanString(seller.verification) : null;

  return {
    id,
    name,
    description: cleanString(value.description),
    price,
    originalPrice: price !== null && originalCandidate !== null && originalCandidate > price ? originalCandidate : null,
    rating: rating !== null && rating <= 5 ? rating : null,
    reviewCount: Math.max(0, Math.floor(parseOptionalNumber(value.reviewCount) ?? 0)),
    stockQuantity: parseOptionalNumber(value.stockQuantity),
    hasShippingMeasurements: value.hasShippingMeasurements === true,
    availability: value.availability === "AVAILABLE" || value.availability === "UNAVAILABLE" ? value.availability : "ASK_SELLER",
    imageUrl: cleanString(value.imageUrl) ?? images[0]?.url ?? null,
    category,
    area: location ? cleanString(location.area) : null,
    businessId: seller ? cleanString(seller.id) : null,
    businessName: seller ? cleanString(seller.name) : null,
    verified: seller?.verified === true || verification === "VERIFIED",
  };
}

function formatShortNaira(value: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  if (amount >= 1_000_000) return `₦${(amount / 1_000_000).toLocaleString("en-NG", { maximumFractionDigits: 1 })}m`;
  if (amount >= 1_000) return `₦${(amount / 1_000).toLocaleString("en-NG", { maximumFractionDigits: 1 })}k`;
  return `₦${amount.toLocaleString("en-NG")}`;
}

function priceLabel(min: string, max: string): string {
  if (min && max) return `${formatShortNaira(min)} – ${formatShortNaira(max)}`;
  if (min) return `From ${formatShortNaira(min)}`;
  return `Up to ${formatShortNaira(max)}`;
}

/* ------------------------------------------------------------------ view */

type CatalogueViewProps = {
  basePath: "/shop" | "/search";
  defaultSort: SortMode;
  applied: CatalogueFilters;
  page: number;
};

export default function CatalogueView({ basePath, defaultSort, applied, page: requestedPage }: CatalogueViewProps) {
  const router = useRouter();

  /* Draft filter values edited inside the filter sheet. */
  const [draft, setDraft] = useState<CatalogueFilters>(applied);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [validationError, setValidationError] = useState("");

  const [categories, setCategories] = useState<CatalogueCategory[]>([]);
  const [locationGroups, setLocationGroups] = useState<LocationStateGroup[]>([]);

  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [totalProducts, setTotalProducts] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [maxResults, setMaxResults] = useState(120);
  const [truncated, setTruncated] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const lastSearchKeyRef = useRef<string | null>(null);
  const lastRefreshAtRef = useRef(0);

  /* Categories + supported locations for the filter sheet */
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const [categoryResult, locationResult] = await Promise.allSettled([
        fetch("/api/categories?type=product&includeEmpty=true", { cache: "no-store", headers: { Accept: "application/json" }, signal: controller.signal }),
        fetch("/api/areas", { cache: "force-cache", headers: { Accept: "application/json" }, signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      if (categoryResult.status === "fulfilled" && categoryResult.value.ok) {
        setCategories(parseCategoryTree(await categoryResult.value.json().catch(() => null)));
      }
      if (locationResult.status === "fulfilled" && locationResult.value.ok) {
        setLocationGroups(parseLocationGroups(await locationResult.value.json().catch(() => null)));
      }
    })();
    return () => controller.abort();
  }, []);

  /* Products */
  useEffect(() => {
    const controller = new AbortController();
    const searchKey = buildApiParams(applied, requestedPage).toString();
    const isSameSearch = lastSearchKeyRef.current === searchKey;

    void (async () => {
      // Keep the grid on screen during background refreshes; skeleton only for new searches.
      if (!isSameSearch) setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/search?${searchKey}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(isRecord(data) ? cleanString(data.error) ?? "Unable to load products." : "Unable to load products.");
        }
        if (!isRecord(data)) throw new Error("The search API returned an invalid response.");
        if (controller.signal.aborted) return;

        const parsed = (Array.isArray(data.products) ? data.products : [])
          .map(parseSearchProduct)
          .filter((item): item is StorefrontProduct => item !== null);
        const meta = isRecord(data.resultMeta) ? data.resultMeta : {};
        const readInt = (key: string, fallback: number, minimum = 0) =>
          typeof meta[key] === "number" && Number.isSafeInteger(meta[key]) && (meta[key] as number) >= minimum ? (meta[key] as number) : fallback;
        const reportedTotal = readInt("totalProducts", parsed.length);
        const pageSize = readInt("pageSize", CATALOGUE_PAGE_SIZE, 1);
        const cap = readInt("maxResults", 120, 1);

        lastSearchKeyRef.current = searchKey;
        setProducts(parsed);
        setTotalProducts(reportedTotal);
        setTotalPages(Math.max(1, readInt("totalPages", Math.max(1, Math.ceil(Math.min(reportedTotal, cap) / pageSize)), 1)));
        setHasMore(meta.hasMore === true);
        setMaxResults(cap);
        setTruncated(meta.truncated === true || reportedTotal > cap);
      } catch (loadError) {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        console.error("Catalogue loading error:", loadError);
        // A failed background refresh should not wipe products already on screen.
        if (!isSameSearch) {
          setProducts([]);
          setTotalProducts(0);
          setTotalPages(1);
          setHasMore(false);
          setTruncated(false);
          setError(loadError instanceof Error ? loadError.message : "Unable to load products. Please try again.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [applied, requestedPage, refreshKey]);

  /* Refresh eligibility when the shopper returns to the tab, and periodically while visible. */
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRefreshAtRef.current < 1_500) return;
      lastRefreshAtRef.current = now;
      setRefreshKey((value) => value + 1);
    };
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    const onStorage = (event: StorageEvent) => { if (event.key === "remarket-products-updated" && event.newValue) refresh(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", onStorage);
    window.addEventListener("remarket-products-changed", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    const interval = window.setInterval(refresh, PRODUCT_REFRESH_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("remarket-products-changed", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  /* --------------------------------------------------------- derived */

  const selectedCategory = useMemo(
    () => (applied.categoryId ? findCategoryById(categories, applied.categoryId) : null) ?? findCategoryByName(categories, applied.category),
    [categories, applied.categoryId, applied.category],
  );
  const parentCategory = useMemo(() => findParent(categories, selectedCategory), [categories, selectedCategory]);
  const siblingCategories = selectedCategory?.children.length ? selectedCategory.children : parentCategory?.children ?? [];

  const draftCategory = useMemo(
    () => (draft.categoryId ? findCategoryById(categories, draft.categoryId) : null) ?? findCategoryByName(categories, draft.category),
    [categories, draft.categoryId, draft.category],
  );
  const draftRoot = draftCategory?.parentId ? findParent(categories, draftCategory) ?? draftCategory : draftCategory;

  const availableLgas = useMemo(() => {
    const selected = draft.state.trim().toLocaleLowerCase();
    if (!selected) return [];
    return locationGroups.find((item) => item.state.trim().toLocaleLowerCase() === selected)?.groups.map((item) => item.lga) ?? [];
  }, [locationGroups, draft.state]);

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: Partial<CatalogueFilters> }> = [];
    if (applied.categoryId || applied.category) {
      chips.push({ key: "category", label: selectedCategory?.name ?? applied.category, clear: { category: "", categoryId: "" } });
    }
    const place = [applied.area, applied.lga, applied.state].filter(Boolean)[0];
    if (place) chips.push({ key: "location", label: place, clear: { state: "", lga: "", area: "" } });
    if (applied.minPrice || applied.maxPrice) chips.push({ key: "price", label: priceLabel(applied.minPrice, applied.maxPrice), clear: { minPrice: "", maxPrice: "" } });
    if (applied.availability) {
      chips.push({
        key: "availability",
        label: applied.availability === "AVAILABLE" ? "In stock" : applied.availability === "ASK_SELLER" ? "Ask seller" : "Unavailable",
        clear: { availability: "" },
      });
    }
    if (applied.verified) chips.push({ key: "verified", label: "Verified sellers", clear: { verified: false } });
    return chips;
  }, [applied, selectedCategory]);

  const currentPage = Math.min(Math.max(1, requestedPage), totalPages);
  const resultStart = products.length ? (currentPage - 1) * CATALOGUE_PAGE_SIZE + 1 : 0;
  const resultEnd = resultStart ? resultStart + products.length - 1 : 0;
  const title = applied.query ? `“${applied.query}”` : selectedCategory?.name ?? (applied.category || "All products");

  /* --------------------------------------------------------- actions */

  function navigate(next: CatalogueFilters, page = 1) {
    router.push(buildPageUrl(basePath, next, page, defaultSort), { scroll: false });
    if (page === 1) window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function patchApplied(patch: Partial<CatalogueFilters>) {
    navigate({ ...applied, ...patch });
  }
  function openSheet() {
    setDraft(applied);
    setValidationError("");
    setSheetOpen(true);
  }
  function applyDraft() {
    const min = draft.minPrice.trim() ? Number(draft.minPrice) : null;
    const max = draft.maxPrice.trim() ? Number(draft.maxPrice) : null;
    if (min !== null && (!Number.isSafeInteger(min) || min < 0 || min > MAX_PRICE_VALUE)) return setValidationError("Minimum price must be a whole number between ₦0 and ₦1,000,000,000.");
    if (max !== null && (!Number.isSafeInteger(max) || max < 0 || max > MAX_PRICE_VALUE)) return setValidationError("Maximum price must be a whole number between ₦0 and ₦1,000,000,000.");
    if (min !== null && max !== null && min > max) return setValidationError("Minimum price cannot be greater than maximum price.");
    setValidationError("");
    setSheetOpen(false);
    navigate(draft);
  }
  function clearAll() {
    setSheetOpen(false);
    navigate({ ...applied, category: "", categoryId: "", state: "", lga: "", area: "", minPrice: "", maxPrice: "", availability: "", verified: false });
  }
  function setDraftCategory(category: CatalogueCategory | null) {
    setDraft((current) => ({ ...current, category: category?.name ?? "", categoryId: category?.id ?? "" }));
  }
  function goToPage(page: number) {
    if (page < 1 || page > totalPages || page === currentPage) return;
    navigate(applied, page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const crumbs = [
    { label: "Home", href: "/" },
    { label: basePath === "/search" ? "Search" : "Shop", href: basePath },
    ...(parentCategory ? [{ label: parentCategory.name, href: buildPageUrl(basePath, { ...applied, category: parentCategory.name, categoryId: parentCategory.id }, 1, defaultSort) }] : []),
    ...(selectedCategory ? [{ label: selectedCategory.name }] : []),
  ];

  /* ------------------------------------------------------------ UI */

  return (
    <StorefrontShell>
      <div className="mb-3"><Breadcrumbs items={crumbs} /></div>

      <section className="rm2-catalog-banner" aria-live="polite">
        <div className="min-w-0">
          <h1>{applied.query ? <>Results for {title}</> : title}</h1>
          <p>
            {loading
              ? "Finding products…"
              : error
                ? "Products could not be loaded"
                : `${totalProducts.toLocaleString("en-NG")} ${totalProducts === 1 ? "product" : "products"}${applied.area || applied.lga || applied.state ? ` in ${applied.area || applied.lga || applied.state}` : ""}`}
          </p>
        </div>
        <span className="rm2-catalog-banner-icon" aria-hidden="true">
          {applied.query ? <Search /> : <LayoutGrid />}
        </span>
      </section>

      {siblingCategories.length > 0 && (
        <nav className="rm2-subcats" aria-label="Sub-categories">
          {parentCategory && (
            <button type="button" className="rm2-chip" onClick={() => patchApplied({ category: parentCategory.name, categoryId: parentCategory.id })}>
              All {parentCategory.name}
            </button>
          )}
          {siblingCategories.map((child) => (
            <button
              key={child.id}
              type="button"
              className="rm2-chip"
              data-active={child.id === selectedCategory?.id || undefined}
              onClick={() => patchApplied({ category: child.name, categoryId: child.id })}
            >
              {child.name}
            </button>
          ))}
        </nav>
      )}

      {/* Sticky filter + sort toolbar */}
      <div className="rm2-toolbar" role="toolbar" aria-label="Filter and sort products">
        <div className="rm2-toolbar-scroll">
          <button type="button" className="rm2-fbtn rm2-fbtn--primary" onClick={openSheet} aria-haspopup="dialog">
            <SlidersHorizontal aria-hidden="true" />
            Filters
            {activeChips.length > 0 && <span className="rm2-fbtn-count">{activeChips.length}</span>}
          </button>
          <button type="button" className="rm2-fbtn" onClick={openSheet} data-active={Boolean(applied.categoryId || applied.category)}>
            <LayoutGrid aria-hidden="true" /> Category
          </button>
          <button type="button" className="rm2-fbtn" onClick={openSheet} data-active={Boolean(applied.state || applied.lga || applied.area)}>
            <MapPin aria-hidden="true" /> Location
          </button>
          <button type="button" className="rm2-fbtn" onClick={openSheet} data-active={Boolean(applied.minPrice || applied.maxPrice)}>
            <Tag aria-hidden="true" /> Price
          </button>
          <button
            type="button"
            className="rm2-fbtn"
            aria-pressed={applied.availability === "AVAILABLE"}
            data-active={applied.availability === "AVAILABLE"}
            onClick={() => patchApplied({ availability: applied.availability === "AVAILABLE" ? "" : "AVAILABLE" })}
          >
            <PackageCheck aria-hidden="true" /> In stock
          </button>
          <button
            type="button"
            className="rm2-fbtn"
            aria-pressed={applied.verified}
            data-active={applied.verified}
            onClick={() => patchApplied({ verified: !applied.verified })}
          >
            <BadgeCheck aria-hidden="true" /> Verified
          </button>
        </div>
        <label className="rm2-sort">
          <span className="sr-only">Sort products</span>
          <select value={applied.sort} onChange={(event) => patchApplied({ sort: parseSortMode(event.target.value, defaultSort) })}>
            {(Object.keys(SORT_LABELS) as SortMode[]).map((mode) => (
              <option key={mode} value={mode}>{SORT_LABELS[mode]}</option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
      </div>

      {activeChips.length > 0 && (
        <div className="rm2-active-filters" aria-label="Active filters">
          {activeChips.map((chip) => (
            <span key={chip.key} className="rm2-fchip">
              {chip.label}
              <button type="button" aria-label={`Remove ${chip.label} filter`} onClick={() => patchApplied(chip.clear)}>
                <X aria-hidden="true" />
              </button>
            </span>
          ))}
          <button type="button" className="rm2-fchip-clear" onClick={clearAll}>Clear all</button>
        </div>
      )}

      {/* Results */}
      <section aria-label="Product results" aria-busy={loading}>
        {error && !loading ? (
          <ErrorState title="We couldn’t load products" message={error} onRetry={() => { lastSearchKeyRef.current = null; setRefreshKey((value) => value + 1); }} />
        ) : !loading && products.length === 0 ? (
          <EmptyState
            icon={<Search />}
            title="No products found"
            body={applied.query ? "Check the spelling, try a shorter search, or remove a filter." : "Try a different category, location or price range."}
            action={
              activeChips.length > 0 ? (
                <button type="button" onClick={clearAll} className="rm2-btn rm2-btn-primary">
                  <RotateCcw className="h-4 w-4" aria-hidden="true" /> Clear filters
                </button>
              ) : (
                <button type="button" onClick={() => router.push("/shop")} className="rm2-btn rm2-btn-primary">
                  Browse all products <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )
            }
          />
        ) : (
          <>
            {/* Clicks from search results feed the "Best Match" ranking (lib/engagement). */}
            <div
              onClickCapture={(event) => {
                if (basePath !== "/search") return;
                const link = (event.target as HTMLElement).closest?.("a[href^='/product/']");
                const href = link?.getAttribute("href");
                if (href) trackSearchClick(idFromSlugParam(href.slice("/product/".length).split(/[?#]/)[0]));
              }}
            >
              <ProductGrid products={loading ? [] : products} loading={loading} skeletonCount={CATALOGUE_PAGE_SIZE} />
            </div>
            {!loading && truncated && (
              <div className="mt-4">
                <Notice tone="warning">
                  Showing the first {maxResults.toLocaleString("en-NG")} matches. Add a location, category or price filter to narrow things down.
                </Notice>
              </div>
            )}
            {!loading && (
              <Pager
                page={currentPage}
                totalPages={totalPages}
                canNext={hasMore || currentPage < totalPages}
                onPage={goToPage}
                summary={
                  <>
                    Showing <strong>{resultStart.toLocaleString("en-NG")}–{resultEnd.toLocaleString("en-NG")}</strong>{" "}
                    {truncated ? `of the first ${maxResults.toLocaleString("en-NG")}` : `of ${totalProducts.toLocaleString("en-NG")}`}
                  </>
                }
              />
            )}
          </>
        )}
      </section>

      {/* Filter sheet: bottom sheet on phones, side panel on larger screens */}
      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        side="right"
        title="Filters"
        description="Narrow down by category, location and price."
        footer={
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button type="button" onClick={clearAll} className="rm2-btn rm2-btn-ghost">
              <RotateCcw className="h-4 w-4" aria-hidden="true" /> Clear
            </button>
            <button type="button" onClick={applyDraft} className="rm2-btn rm2-btn-primary">
              Show results <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        }
      >
        <div className="rm2-filter-group">
          <h3 className="rm2-filter-title">Category</h3>
          <div className="rm2-cat-pills">
            <button type="button" aria-pressed={!draftCategory} onClick={() => setDraftCategory(null)}>All</button>
            {categories.map((root) => (
              <button key={root.id} type="button" aria-pressed={draftRoot?.id === root.id} onClick={() => setDraftCategory(root)}>
                {root.name}
              </button>
            ))}
          </div>
          {draftRoot && draftRoot.children.length > 0 && (
            <div className="rm2-cat-pills rm2-cat-pills--sub">
              <button type="button" aria-pressed={draftCategory?.id === draftRoot.id} onClick={() => setDraftCategory(draftRoot)}>
                All {draftRoot.name}
              </button>
              {draftRoot.children.map((child) => (
                <button key={child.id} type="button" aria-pressed={draftCategory?.id === child.id} onClick={() => setDraftCategory(child)}>
                  {child.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rm2-filter-group">
          <h3 className="rm2-filter-title">Location</h3>
          <div className="rm2-form-grid">
            <div className="rm2-field">
              <label htmlFor="catalogue-area" className="rm2-label">Area or neighbourhood</label>
              <AreaAutocomplete
                id="catalogue-area"
                value={draft.area}
                state={draft.state || undefined}
                lga={draft.lga || undefined}
                onChange={(value) => setDraft((current) => ({ ...current, area: value }))}
                onSelect={(selected: AreaSelection) => setDraft((current) => ({ ...current, state: selected.state, lga: selected.lga, area: selected.area }))}
                placeholder="e.g. Yaba, Wuse, GRA"
              />
            </div>
            <div className="rm2-form-grid rm2-form-grid--2">
              <div className="rm2-field">
                <label htmlFor="catalogue-state" className="rm2-label">State</label>
                <select
                  id="catalogue-state"
                  className="rm2-select"
                  value={draft.state}
                  onChange={(event) => setDraft((current) => ({ ...current, state: event.target.value, lga: "", area: "" }))}
                >
                  <option value="">All states</option>
                  {locationGroups.map((item) => <option key={item.state} value={item.state}>{item.state}</option>)}
                </select>
              </div>
              <div className="rm2-field">
                <label htmlFor="catalogue-lga" className="rm2-label">LGA</label>
                <select
                  id="catalogue-lga"
                  className="rm2-select"
                  value={draft.lga}
                  disabled={!draft.state}
                  onChange={(event) => setDraft((current) => ({ ...current, lga: event.target.value, area: "" }))}
                >
                  <option value="">{draft.state ? "All LGAs" : "Pick a state first"}</option>
                  {availableLgas.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="rm2-filter-group">
          <h3 className="rm2-filter-title">Price</h3>
          <div className="rm2-segment mb-3">
            {PRICE_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                aria-pressed={draft.minPrice === preset.min && draft.maxPrice === preset.max}
                onClick={() => setDraft((current) => ({ ...current, minPrice: preset.min, maxPrice: preset.max }))}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="rm2-form-grid rm2-form-grid--2" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <div className="rm2-field">
              <label htmlFor="catalogue-min" className="rm2-label">Min (₦)</label>
              <input id="catalogue-min" className="rm2-input" type="number" inputMode="numeric" min="0" step="1" placeholder="0" value={draft.minPrice} onChange={(event) => setDraft((current) => ({ ...current, minPrice: event.target.value }))} />
            </div>
            <div className="rm2-field">
              <label htmlFor="catalogue-max" className="rm2-label">Max (₦)</label>
              <input id="catalogue-max" className="rm2-input" type="number" inputMode="numeric" min="0" step="1" placeholder="Any" value={draft.maxPrice} onChange={(event) => setDraft((current) => ({ ...current, maxPrice: event.target.value }))} />
            </div>
          </div>
          {validationError && <div className="mt-3"><Notice tone="error">{validationError}</Notice></div>}
        </div>

        <div className="rm2-filter-group">
          <h3 className="rm2-filter-title">Availability</h3>
          <div className="rm2-segment">
            {([["", "Any"], ["AVAILABLE", "In stock"], ["ASK_SELLER", "Ask seller"], ["UNAVAILABLE", "Unavailable"]] as const).map(([value, label]) => (
              <button key={label} type="button" aria-pressed={draft.availability === value} onClick={() => setDraft((current) => ({ ...current, availability: value }))}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rm2-filter-group">
          <label className="rm2-check">
            <input type="checkbox" checked={draft.verified} onChange={(event) => setDraft((current) => ({ ...current, verified: event.target.checked }))} />
            <span>
              <span className="rm2-check-title">Verified sellers only</span>
              <span className="rm2-check-desc">Businesses ReMarket has checked and verified.</span>
            </span>
          </label>
        </div>
      </Sheet>
    </StorefrontShell>
  );
}
