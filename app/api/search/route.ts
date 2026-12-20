import {
  Availability,
  BusinessStatus,
  Prisma,
  VerificationStatus,
} from "@prisma/client";
import { getEngagementTotals } from "@/lib/catalog";
import { getProductRatingSummaries } from "@/lib/product-ratings";
import { rankingScore } from "@/lib/ranking";
import { synonymsFor } from "@/lib/search-synonyms";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

const MAX_SEARCH_LENGTH = 100;
const MAX_CATEGORY_LENGTH = 100;
const MAX_CATEGORY_ID_LENGTH = 100;
const MAX_STATE_LENGTH = 100;
const MAX_LGA_LENGTH = 100;
const MAX_AREA_LENGTH = 100;
const MAX_PRICE_VALUE = 1_000_000_000;
const MAX_SEARCH_RESULTS = 240;
// Candidates loaded before Best Match ranking (relevance + quality + behaviour).
const CANDIDATE_POOL = 400;
const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 48;
const PRODUCT_IMAGE_LIMIT = 1;

type SortMode = "relevance" | "newest" | "price-asc" | "price-desc";

type SearchFilters = {
  query: string;
  category: string;
  categoryIds: string[];
  state: string;
  lga: string;
  area: string;
  minPrice: number | null;
  maxPrice: number | null;
  availability: Availability | null;
  verified: boolean;
};

type InlineBudget = {
  query: string;
  minPrice: number | null;
  maxPrice: number | null;
};

type ParsedValue<T> = {
  value: T | null;
  error?: string;
};

type ParsedPrice = ParsedValue<number>;

type ResolvedCategory = {
  id: string;
  name: string;
  isActive: boolean;
  parentId: string | null;
  children: Array<{ id: string }>;
};

const ALLOWED_AVAILABILITY = new Set<Availability>([
  Availability.AVAILABLE,
  Availability.ASK_SELLER,
  Availability.UNAVAILABLE,
]);

const ALLOWED_SORTS = new Set<SortMode>([
  "relevance",
  "newest",
  "price-asc",
  "price-desc",
]);

/* -------------------------------------------------------------------------- */
/* DATABASE SELECT                                                            */
/* -------------------------------------------------------------------------- */

/*
 * This selection is intentionally limited to fields that exist in the
 * ReMarket Prisma schema. Exact latitude/longitude are never returned.
 */
const productSearchSelect = {
  id: true,
  name: true,
  description: true,
  price: true,
  originalPrice: true,
  stockQuantity: true,

  // Shipping measurements used to determine delivery eligibility.
  shippingWeightKg: true,
  shippingLengthCm: true,
  shippingWidthCm: true,
  shippingHeightCm: true,

  availability: true,
  imageUrl: true,
  keywords: true,
  updatedAt: true,

  category: {
    select: {
      id: true,
      name: true,
      iconKey: true,
      isActive: true,
      sortOrder: true,
    },
  },

  images: {
    select: {
      id: true,
      url: true,
      publicId: true,
      sortOrder: true,
    },
    orderBy: {
      sortOrder: "asc",
    },
    take: PRODUCT_IMAGE_LIMIT,
  },

  business: {
    select: {
      id: true,
      name: true,
      verification: true,
      performanceScore: true,
      location: {
        select: {
          area: true,
          street: true,
          lga: true,
          state: true,
        },
      },
    },
  },
  createdAt: true,
  attributes: true,
  _count: { select: { images: true } },
} satisfies Prisma.ProductSelect;

type SearchProduct = Prisma.ProductGetPayload<{
  select: typeof productSearchSelect;
}>;

/* -------------------------------------------------------------------------- */
/* RESPONSE HELPERS                                                           */
/* -------------------------------------------------------------------------- */

function noStoreHeaders(baseHeaders?: HeadersInit): Headers {
  const headers = new Headers(baseHeaders);

  headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");

  return headers;
}

function jsonError(
  message: string,
  status: number,
  baseHeaders?: HeadersInit,
) {
  return NextResponse.json(
    {
      products: [],
      services: [],
      listings: [],
      error: message,
    },
    {
      status,
      headers: noStoreHeaders(baseHeaders),
    },
  );
}

function clean(value: string | null): string {
  return value?.trim() ?? "";
}

/* -------------------------------------------------------------------------- */
/* INPUT VALIDATION                                                           */
/* -------------------------------------------------------------------------- */

function parseBoundedInteger(
  rawValue: string | null,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): ParsedValue<number> {
  const raw = rawValue?.trim() ?? "";

  if (!raw) {
    return { value: fallback };
  }

  if (!/^\d+$/.test(raw)) {
    return {
      value: null,
      error: `${label} must be a whole number.`,
    };
  }

  const value = Number(raw);

  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    return {
      value: null,
      error: `${label} must be between ${minimum} and ${maximum}.`,
    };
  }

  return { value };
}

function parsePriceParameter(
  value: string | null,
  label: string,
): ParsedPrice {
  const raw = value?.trim() ?? "";

  if (!raw) {
    return { value: null };
  }

  const normalized = raw.replace(/,/g, "");

  if (!/^\d+$/.test(normalized)) {
    return {
      value: null,
      error: `${label} must be a whole-number price.`,
    };
  }

  const parsed = Number(normalized);

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 0 ||
    parsed > MAX_PRICE_VALUE
  ) {
    return {
      value: null,
      error: `${label} is outside the permitted range.`,
    };
  }

  return { value: parsed };
}

/* -------------------------------------------------------------------------- */
/* INLINE PRICE SEARCH                                                        */
/* -------------------------------------------------------------------------- */

function parseMoneyAmount(input: string): number | null {
  const normalized = input
    .trim()
    .replace(/[₦,\s]/g, "")
    .toLowerCase();

  const match = normalized.match(/^(\d+(?:\.\d+)?)(k)?$/);

  if (!match) {
    return null;
  }

  const amount = Math.round(
    Number(match[1]) * (match[2] === "k" ? 1000 : 1),
  );

  return Number.isSafeInteger(amount) &&
    amount >= 0 &&
    amount <= MAX_PRICE_VALUE
    ? amount
    : null;
}

function parseInlineBudget(rawQuery: string): InlineBudget {
  let query = rawQuery.trim();
  let minPrice: number | null = null;
  let maxPrice: number | null = null;

  const betweenPattern =
    /\bbetween\s+(?:₦\s*)?([\d,]+(?:\.\d+)?\s*k?)\s+and\s+(?:₦\s*)?([\d,]+(?:\.\d+)?\s*k?)\b/i;

  const betweenMatch = query.match(betweenPattern);

  if (betweenMatch) {
    const lower = parseMoneyAmount(betweenMatch[1]);
    const upper = parseMoneyAmount(betweenMatch[2]);

    if (lower !== null && upper !== null) {
      minPrice = lower;
      maxPrice = upper;

      query = query
        .replace(betweenMatch[0], " ")
        .replace(/\s+/g, " ")
        .trim();

      return { query, minPrice, maxPrice };
    }
  }

  const maximumPattern =
    /\b(?:under|below|less\s+than|up\s+to|at\s+most|max(?:imum)?)\s+(?:₦\s*)?([\d,]+(?:\.\d+)?\s*k?)\b/i;

  const maximumMatch = query.match(maximumPattern);

  if (maximumMatch) {
    const amount = parseMoneyAmount(maximumMatch[1]);

    if (amount !== null) {
      maxPrice = amount;

      query = query
        .replace(maximumMatch[0], " ")
        .replace(/\s+/g, " ")
        .trim();
    }
  } else {
    const minimumPattern =
      /\b(?:over|above|more\s+than|at\s+least|min(?:imum)?)\s+(?:₦\s*)?([\d,]+(?:\.\d+)?\s*k?)\b/i;

    const minimumMatch = query.match(minimumPattern);

    if (minimumMatch) {
      const amount = parseMoneyAmount(minimumMatch[1]);

      if (amount !== null) {
        minPrice = amount;

        query = query
          .replace(minimumMatch[0], " ")
          .replace(/\s+/g, " ")
          .trim();
      }
    }
  }

  return { query, minPrice, maxPrice };
}

/* -------------------------------------------------------------------------- */
/* TEXT SEARCH HELPERS                                                        */
/* -------------------------------------------------------------------------- */

function normalizeText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stemToken(token: string): string {
  if (token.length < 4) return token;

  if (token.endsWith("ies") && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }

  if (token.endsWith("ing") && token.length > 5) {
    return token.slice(0, -3);
  }

  if (token.endsWith("ed") && token.length > 4) {
    return token.slice(0, -2);
  }

  if (token.endsWith("es") && token.length > 4) {
    return token.slice(0, -2);
  }

  if (
    token.endsWith("s") &&
    !token.endsWith("ss") &&
    token.length > 3
  ) {
    return token.slice(0, -1);
  }

  return token;
}

/*
 * Each query word becomes one group of equivalent terms. For example,
 * "shoes" becomes ["shoes", "shoe"]. The database query requires a match
 * for each original query word, but accepts either spelling in its group.
 * This avoids the old behaviour that required both variants simultaneously.
 */
function getSearchTermGroups(query: string): string[][] {
  const tokens = Array.from(
    new Set(normalizeText(query).split(" ").filter(Boolean)),
  );

  // Each word matches itself, its stem, or a Nigerian-market synonym
  // ("okrika" ~ "thrift", "tokunbo" ~ "foreign used").
  return tokens.map((token) =>
    Array.from(new Set([token, stemToken(token), ...synonymsFor(token), ...synonymsFor(stemToken(token))])),
  );
}

function getSearchTerms(query: string): string[] {
  return Array.from(new Set(getSearchTermGroups(query).flat()));
}

/* -------------------------------------------------------------------------- */
/* CATEGORY HIERARCHY RESOLUTION                                              */
/* -------------------------------------------------------------------------- */

/*
 * ReMarket's current category hierarchy is two levels:
 * - Parent category: itself plus its active direct subcategories.
 * - Subcategory: the selected subcategory only.
 *
 * categoryId is preferred. category remains supported for older URLs.
 */
async function resolveCategorySelection(
  categoryId: string,
  categoryName: string,
): Promise<{
  category: ResolvedCategory | null;
  categoryIds: string[];
}> {
  if (!categoryId && !categoryName) {
    return { category: null, categoryIds: [] };
  }

  const select = {
    id: true,
    name: true,
    isActive: true,
    parentId: true,
    children: {
      where: { isActive: true },
      select: { id: true },
    },
  } satisfies Prisma.CategorySelect;

  let selectedCategory: ResolvedCategory | null = null;

  if (categoryId) {
    selectedCategory = await prisma.category.findUnique({
      where: { id: categoryId },
      select,
    });
  } else {
    selectedCategory = await prisma.category.findFirst({
      where: {
        name: {
          equals: categoryName,
          mode: "insensitive",
        },
        isActive: true,
      },
      select,
    });
  }

  if (!selectedCategory || !selectedCategory.isActive) {
    return { category: null, categoryIds: [] };
  }

  if (selectedCategory.parentId !== null) {
    return {
      category: selectedCategory,
      categoryIds: [selectedCategory.id],
    };
  }

  return {
    category: selectedCategory,
    categoryIds: [
      selectedCategory.id,
      ...selectedCategory.children.map((child) => child.id),
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* PRODUCT FILTERS                                                            */
/* -------------------------------------------------------------------------- */

function buildProductPriceConditions(
  filters: SearchFilters,
): Prisma.ProductWhereInput[] {
  const { minPrice, maxPrice } = filters;

  if (minPrice === null && maxPrice === null) {
    return [];
  }

  if (minPrice !== null && maxPrice !== null) {
    return [
      {
        price: {
          gte: minPrice,
          lte: maxPrice,
        },
      },
    ];
  }

  if (minPrice !== null) {
    return [{ price: { gte: minPrice } }];
  }

  return [{ price: { lte: maxPrice! } }];
}

function productTextConditions(
  termGroups: string[][],
): Prisma.ProductWhereInput[] {
  return termGroups.map((alternatives) => ({
    OR: alternatives.flatMap((term) => [
      {
        name: {
          contains: term,
          mode: "insensitive" as const,
        },
      },
      {
        description: {
          contains: term,
          mode: "insensitive" as const,
        },
      },
      { keywords: { has: term } },
      {
        category: {
          is: {
            isActive: true,
            name: {
              contains: term,
              mode: "insensitive" as const,
            },
          },
        },
      },
    ]),
  }));
}

/* -------------------------------------------------------------------------- */
/* LOCATION FILTERING                                                         */
/* -------------------------------------------------------------------------- */

/*
 * State and LGA are exact case-insensitive matches.
 * Area is a partial case-insensitive match against area, street or address.
 * If multiple location values are supplied, all are applied together.
 */
function buildLocationWhere(
  filters: Pick<SearchFilters, "state" | "lga" | "area">,
): Prisma.LocationWhereInput {
  const conditions: Prisma.LocationWhereInput[] = [];

  if (filters.state) {
    conditions.push({
      state: {
        equals: filters.state,
        mode: "insensitive",
      },
    });
  }

  if (filters.lga) {
    conditions.push({
      lga: {
        equals: filters.lga,
        mode: "insensitive",
      },
    });
  }

  if (filters.area) {
    conditions.push({
      OR: [
        {
          area: {
            contains: filters.area,
            mode: "insensitive",
          },
        },
        {
          street: {
            contains: filters.area,
            mode: "insensitive",
          },
        },
        {
          address: {
            contains: filters.area,
            mode: "insensitive",
          },
        },
      ],
    });
  }

  return conditions.length > 0 ? { AND: conditions } : {};
}

/* -------------------------------------------------------------------------- */
/* PRODUCT WHERE CLAUSE                                                       */
/* -------------------------------------------------------------------------- */

function buildProductWhere(
  filters: SearchFilters,
  termGroups: string[][],
): Prisma.ProductWhereInput {
  const locationFilter = Boolean(
    filters.state || filters.lga || filters.area,
  );

  const conditions: Prisma.ProductWhereInput[] = [
    {
      status: BusinessStatus.ACTIVE,
      deletedAt: null,
    },
    {
      business: {
        is: {
          status: BusinessStatus.ACTIVE,
          deletedAt: null,
          ...(filters.verified
            ? { verification: VerificationStatus.VERIFIED }
            : {}),
          ...(locationFilter
            ? {
                location: {
                  is: buildLocationWhere(filters),
                },
              }
            : {}),
        },
      },
    },
  ];

  if (termGroups.length > 0) {
    conditions.push(...productTextConditions(termGroups));
  }

  if (filters.categoryIds.length > 0) {
    conditions.push({
      category: {
        is: {
          isActive: true,
          id: { in: filters.categoryIds },
        },
      },
    });
  } else if (filters.category) {
    /* Legacy name filter for older category URLs. */
    conditions.push({
      category: {
        is: {
          isActive: true,
          name: {
            equals: filters.category,
            mode: "insensitive",
          },
        },
      },
    });
  }

  if (filters.availability) {
    conditions.push({ availability: filters.availability });
  }

  conditions.push(...buildProductPriceConditions(filters));

  return { AND: conditions };
}

/* -------------------------------------------------------------------------- */
/* RELEVANCE SCORING                                                          */
/* -------------------------------------------------------------------------- */

function scoreText(
  query: string,
  values: Array<string | null | undefined>,
): number {
  const normalizedQuery = normalizeText(query);

  if (!normalizedQuery) {
    return 0;
  }

  let score = 0;
  const queryTerms = getSearchTerms(query);

  for (const value of values) {
    if (!value) continue;

    const normalizedValue = normalizeText(value);

    if (normalizedValue === normalizedQuery) {
      score = Math.max(score, 120);
      continue;
    }

    if (normalizedValue.includes(normalizedQuery)) {
      score = Math.max(score, 80);
    }

    const valueTokens = normalizedValue.split(" ");

    for (const term of queryTerms) {
      if (valueTokens.includes(term)) {
        score += 10;
      } else if (normalizedValue.includes(term)) {
        score += 5;
      }
    }
  }

  return score;
}

function scoreProduct(query: string, product: SearchProduct): number {
  const attributeValues = product.attributes && typeof product.attributes === "object" && !Array.isArray(product.attributes)
    ? Object.values(product.attributes as Record<string, unknown>).filter((value): value is string => typeof value === "string")
    : [];
  return (
    scoreText(query, [product.name]) * 2 +
    scoreText(query, [product.description]) +
    scoreText(query, [
      ...product.keywords,
      ...attributeValues,
      product.category?.isActive ? product.category.name : "",
    ])
  );
}

type BehaviourSignals = {
  ratings: Map<string, { rating: number | null; reviewCount: number }>;
  engagement: Map<string, { views: number; carts: number; orders: number }>;
};

function hasPackage(product: SearchProduct): boolean {
  return [product.shippingWeightKg, product.shippingLengthCm, product.shippingWidthCm, product.shippingHeightCm].every(
    (value) => typeof value === "number" && Number.isFinite(value) && value > 0,
  );
}

/**
 * "Best Match": text relevance blended with listing quality, stock,
 * ratings, seller reliability and real buyer behaviour (lib/ranking.ts).
 */
function bestMatchScore(product: SearchProduct, matchScore: number, topScore: number, signals: BehaviourSignals): number {
  const rating = signals.ratings.get(product.id);
  const counts = signals.engagement.get(product.id);
  return rankingScore({
    relevance: topScore > 0 ? matchScore / topScore : 1,
    availability: product.availability,
    stockQuantity: product.stockQuantity,
    price: product.price,
    originalPrice: product.originalPrice,
    imageCount: product._count.images || (product.imageUrl ? 1 : 0),
    descriptionLength: product.description?.length ?? 0,
    hasShippingMeasurements: hasPackage(product),
    rating: rating?.rating ?? null,
    reviewCount: rating?.reviewCount ?? 0,
    sellerVerified: product.business.verification === "VERIFIED",
    sellerScore: product.business.performanceScore,
    views30d: counts?.views,
    carts30d: counts?.carts,
    orders30d: counts?.orders,
    createdAt: product.createdAt,
  });
}

/* -------------------------------------------------------------------------- */
/* SORTING                                                                    */
/* -------------------------------------------------------------------------- */

function comparePrice(
  a: SearchProduct,
  b: SearchProduct,
  direction: "asc" | "desc",
): number {
  const aPrice = a.price;
  const bPrice = b.price;

  if (aPrice === null && bPrice === null) return 0;
  if (aPrice === null) return 1;
  if (bPrice === null) return -1;

  return direction === "asc"
    ? aPrice - bPrice
    : bPrice - aPrice;
}

function sortProducts(
  products: SearchProduct[],
  query: string,
  sort: SortMode,
  signals: BehaviourSignals,
): Array<{ product: SearchProduct; matchScore: number }> {
  const textScored = products.map((product) => ({ product, text: scoreProduct(query, product) }));
  const topScore = textScored.reduce((max, item) => Math.max(max, item.text), 0);
  // matchScore stays on the old text scale for API compatibility; rank is the blended score.
  const scored = textScored.map(({ product, text }) => ({
    product,
    matchScore: text,
    rank: bestMatchScore(product, text, topScore, signals),
  }));

  scored.sort((a, b) => {
    if (sort === "price-asc") {
      return (
        comparePrice(a.product, b.product, "asc") ||
        b.product.updatedAt.getTime() - a.product.updatedAt.getTime()
      );
    }

    if (sort === "price-desc") {
      return (
        comparePrice(a.product, b.product, "desc") ||
        b.product.updatedAt.getTime() - a.product.updatedAt.getTime()
      );
    }

    if (sort === "newest") {
      return (
        b.product.updatedAt.getTime() - a.product.updatedAt.getTime()
      );
    }

    return (
      b.rank - a.rank ||
      b.matchScore - a.matchScore ||
      b.product.updatedAt.getTime() - a.product.updatedAt.getTime()
    );
  });

  return scored.map(({ product, matchScore }) => ({ product, matchScore }));
}

function getCandidateOrderBy(
  sort: SortMode,
): Prisma.ProductOrderByWithRelationInput[] {
  if (sort === "price-asc") {
    return [
      { price: { sort: "asc", nulls: "last" } },
      { updatedAt: "desc" },
    ];
  }

  if (sort === "price-desc") {
    return [
      { price: { sort: "desc", nulls: "last" } },
      { updatedAt: "desc" },
    ];
  }

  return [{ updatedAt: "desc" }];
}

/* -------------------------------------------------------------------------- */
/* PUBLIC PRODUCT FORMAT                                                      */
/* -------------------------------------------------------------------------- */

function formatProduct(product: SearchProduct, matchScore: number) {
  const currentPrice =
    product.price === null ? null : Number(product.price);

  const previousPrice =
    product.originalPrice === null
      ? null
      : Number(product.originalPrice);

  // A product is delivery-ready only when all four saved measurements
  // contain finite, positive values. Null, zero, negative and invalid values
  // must not enable Add to cart.
  const hasShippingMeasurements = [
    product.shippingWeightKg,
    product.shippingLengthCm,
    product.shippingWidthCm,
    product.shippingHeightCm,
  ].every(
    (value) =>
      typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0,
  );

  return {
    id: product.id,
    type: "PRODUCT" as const,
    name: product.name,
    description: product.description,
    price: currentPrice,
    originalPrice:
      currentPrice !== null &&
      previousPrice !== null &&
      previousPrice > currentPrice
        ? previousPrice
        : null,
    stockQuantity: product.stockQuantity,
    availability: product.availability,
    hasShippingMeasurements,
    imageUrl: product.imageUrl,
    keywords: product.keywords,
    category: product.category?.isActive ? product.category : null,
    images: product.images,
    seller: {
      id: product.business.id,
      name: product.business.name,
      verification: product.business.verification,
      verified:
        product.business.verification === VerificationStatus.VERIFIED,
      location: product.business.location
        ? {
            area: product.business.location.area,
            street: product.business.location.street,
            lga: product.business.location.lga,
            state: product.business.location.state,
          }
        : null,
    },
    matchScore,
  };
}

/* -------------------------------------------------------------------------- */
/* SEARCH API                                                                 */
/* -------------------------------------------------------------------------- */

export async function GET(request: NextRequest) {
  const rateLimit = checkPublicRateLimit(request, "search");

  if (!rateLimit.allowed) {
    return jsonError(
      "Too many searches. Please try again shortly.",
      429,
      rateLimit.headers,
    );
  }

  try {
    const searchParams = request.nextUrl.searchParams;

    const rawQuery = clean(searchParams.get("q"));
    const category = clean(searchParams.get("category"));
    const categoryId = clean(searchParams.get("categoryId"));
    const state = clean(searchParams.get("state"));
    const lga = clean(searchParams.get("lga"));
    const area =
      clean(searchParams.get("area")) ||
      clean(searchParams.get("location"));

    /* Search type */
    const rawType = clean(searchParams.get("type")).toLowerCase();

    if (rawType && !["all", "product", "service"].includes(rawType)) {
      return jsonError(
        "Search type must be all, product or service.",
        400,
        rateLimit.headers,
      );
    }

    /* Service search is paused; this route currently searches products. */
    if (rawType === "service") {
      return NextResponse.json(
        {
          products: [],
          services: [],
          listings: [],
          error: "Service search is coming soon.",
          feature: "service-search",
        },
        {
          status: 503,
          headers: noStoreHeaders(rateLimit.headers),
        },
      );
    }

    /* Text and filter validation */
    if (rawQuery.length > MAX_SEARCH_LENGTH) {
      return jsonError(
        `Search text must not exceed ${MAX_SEARCH_LENGTH} characters.`,
        400,
        rateLimit.headers,
      );
    }

    if (category.length > MAX_CATEGORY_LENGTH) {
      return jsonError(
        `Category must not exceed ${MAX_CATEGORY_LENGTH} characters.`,
        400,
        rateLimit.headers,
      );
    }

    if (categoryId.length > MAX_CATEGORY_ID_LENGTH) {
      return jsonError(
        `Category ID must not exceed ${MAX_CATEGORY_ID_LENGTH} characters.`,
        400,
        rateLimit.headers,
      );
    }

    if (state.length > MAX_STATE_LENGTH) {
      return jsonError(
        `State must not exceed ${MAX_STATE_LENGTH} characters.`,
        400,
        rateLimit.headers,
      );
    }

    if (lga.length > MAX_LGA_LENGTH) {
      return jsonError(
        `LGA must not exceed ${MAX_LGA_LENGTH} characters.`,
        400,
        rateLimit.headers,
      );
    }

    if (area.length > MAX_AREA_LENGTH) {
      return jsonError(
        `Area must not exceed ${MAX_AREA_LENGTH} characters.`,
        400,
        rateLimit.headers,
      );
    }

    /* Pagination */
    const pageInput = parseBoundedInteger(
      searchParams.get("page"),
      1,
      1,
      100_000,
      "Page",
    );

    if (pageInput.error || pageInput.value === null) {
      return jsonError(
        pageInput.error ?? "Page is invalid.",
        400,
        rateLimit.headers,
      );
    }

    const pageSizeInput = parseBoundedInteger(
      searchParams.get("pageSize"),
      DEFAULT_PAGE_SIZE,
      1,
      MAX_PAGE_SIZE,
      "Page size",
    );

    if (pageSizeInput.error || pageSizeInput.value === null) {
      return jsonError(
        pageSizeInput.error ?? "Page size is invalid.",
        400,
        rateLimit.headers,
      );
    }

    /* Sort validation */
    const rawSort = clean(searchParams.get("sort")).toLowerCase();

    if (rawSort && !ALLOWED_SORTS.has(rawSort as SortMode)) {
      return jsonError(
        "Sort must be relevance, newest, price-asc or price-desc.",
        400,
        rateLimit.headers,
      );
    }

    const sort: SortMode = rawSort
      ? (rawSort as SortMode)
      : "relevance";

    /* Price validation */
    const minimumPriceInput = parsePriceParameter(
      searchParams.get("minPrice"),
      "Minimum price",
    );

    if (minimumPriceInput.error) {
      return jsonError(
        minimumPriceInput.error,
        400,
        rateLimit.headers,
      );
    }

    const maximumPriceInput = parsePriceParameter(
      searchParams.get("maxPrice"),
      "Maximum price",
    );

    if (maximumPriceInput.error) {
      return jsonError(
        maximumPriceInput.error,
        400,
        rateLimit.headers,
      );
    }

    /* Availability validation */
    const availabilityRaw = clean(
      searchParams.get("availability"),
    );

    if (
      availabilityRaw &&
      !ALLOWED_AVAILABILITY.has(availabilityRaw as Availability)
    ) {
      return jsonError(
        "Availability filter is invalid.",
        400,
        rateLimit.headers,
      );
    }

    /* Verification validation */
    const verifiedRaw = clean(searchParams.get("verified"));

    if (
      verifiedRaw &&
      verifiedRaw !== "true" &&
      verifiedRaw !== "false"
    ) {
      return jsonError(
        "Verification filter must be true or false.",
        400,
        rateLimit.headers,
      );
    }

    /* Category hierarchy resolution */
    const resolvedCategory = await resolveCategorySelection(
      categoryId,
      category,
    );

    if (categoryId && !resolvedCategory.category) {
      return jsonError(
        "The selected category does not exist or is inactive.",
        404,
        rateLimit.headers,
      );
    }

    const resolvedCategoryName =
      resolvedCategory.category?.name ?? category;
    const categoryIds = resolvedCategory.categoryIds;

    /* Build normalized filters, including inline price expressions. */
    const inlineBudget = parseInlineBudget(rawQuery);

    const filters: SearchFilters = {
      query: inlineBudget.query,
      category: resolvedCategoryName,
      categoryIds,
      state,
      lga,
      area,
      minPrice:
        minimumPriceInput.value ?? inlineBudget.minPrice,
      maxPrice:
        maximumPriceInput.value ?? inlineBudget.maxPrice,
      availability: availabilityRaw
        ? (availabilityRaw as Availability)
        : null,
      verified: verifiedRaw === "true",
    };

    if (
      filters.minPrice !== null &&
      filters.maxPrice !== null &&
      filters.minPrice > filters.maxPrice
    ) {
      return jsonError(
        "Minimum price cannot be greater than maximum price.",
        400,
        rateLimit.headers,
      );
    }

    /* Build the Prisma where clause. */
    const termGroups = getSearchTermGroups(filters.query);
    const productWhere = buildProductWhere(filters, termGroups);

    /*
     * Fetch a bounded candidate set. Price sorts are applied by the database
     * before the cap so the cheapest/highest-priced candidates are not simply
     * chosen from the newest 120 products. Relevance is ranked in memory
     * within the newest 120 matching candidates.
     */
    const [totalProducts, matchedProducts] = await Promise.all([
      prisma.product.count({ where: productWhere }),
      prisma.product.findMany({
        where: productWhere,
        select: productSearchSelect,
        orderBy: getCandidateOrderBy(sort),
        take: sort === "relevance" ? CANDIDATE_POOL : MAX_SEARCH_RESULTS,
      }),
    ]);

    const candidateIds = matchedProducts.map((product) => product.id);
    const [ratings, engagement] = await Promise.all([
      getProductRatingSummaries(candidateIds).catch(() => new Map()),
      getEngagementTotals(candidateIds).catch(() => new Map()),
    ]);

    const sortedProducts = sortProducts(
      matchedProducts,
      filters.query,
      sort,
      { ratings, engagement },
    ).slice(0, MAX_SEARCH_RESULTS);

    /* Pagination is applied after sorting the capped candidate set. */
    const offset = (pageInput.value - 1) * pageSizeInput.value;
    const pageProducts = sortedProducts.slice(
      offset,
      offset + pageSizeInput.value,
    );

    const products = pageProducts.map(({ product, matchScore }) =>
      formatProduct(product, matchScore),
    );

    /* Best-effort search analytics; tracking must not fail the search. */
    try {
      await prisma.searchEvent.create({
        data: {
          query: rawQuery,
          category: resolvedCategoryName || null,
          resultCount: totalProducts,
          location: area || lga || state || null,
          minPrice: filters.minPrice,
          maxPrice: filters.maxPrice,
        },
      });
    } catch (trackingError) {
      console.error("Search event tracking error:", trackingError);
    }

    /* Result metadata */
    const cappedTotal = Math.min(totalProducts, MAX_SEARCH_RESULTS);
    const totalPages = Math.ceil(cappedTotal / pageSizeInput.value);
    const hasMore = offset + products.length < cappedTotal;

    return NextResponse.json(
      {
        products,
        services: [],
        listings: products,
        resultMeta: {
          type: "product",
          totalProducts,
          totalServices: 0,
          totalResults: totalProducts,
          returnedResults: products.length,
          page: pageInput.value,
          pageSize: pageSizeInput.value,
          totalPages,
          hasMore,
          maxResults: MAX_SEARCH_RESULTS,
          truncated: totalProducts > MAX_SEARCH_RESULTS,
          sort,
          filters: {
            category: resolvedCategoryName || null,
            categoryId: resolvedCategory.category?.id ?? null,
            state: state || null,
            lga: lga || null,
            area: area || null,
          },
        },
      },
      {
        headers: noStoreHeaders(rateLimit.headers),
      },
    );
  } catch (error) {
    console.error("Product search API error:", error);

    return jsonError(
      "Unable to complete search. Please try again.",
      500,
      rateLimit.headers,
    );
  }
}
