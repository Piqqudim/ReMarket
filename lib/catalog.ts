import { cache } from "react";
import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { getProductRatingSummaries } from "@/lib/product-ratings";
import { rankBy } from "@/lib/ranking";
import { slugify } from "@/lib/seo";

/**
 * Server-side catalogue queries for crawlable landing pages (/c/...) and
 * sitemaps. Categories have unique names, so their URL slug is derived from
 * the name; no schema change is needed.
 */

export type CatalogCategory = {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  parentId: string | null;
  parentName: string | null;
  parentSlug: string | null;
  childIds: string[];
};

export const getActiveCategories = cache(async (): Promise<CatalogCategory[]> => {
  const rows = await prisma.category.findMany({
    where: { isActive: true },
    select: { id: true, name: true, imageUrl: true, parentId: true, parent: { select: { name: true, isActive: true } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const childIds = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.parentId) continue;
    childIds.set(row.parentId, [...(childIds.get(row.parentId) ?? []), row.id]);
  }
  return rows.map((row) => {
    const parentActive = Boolean(row.parent?.isActive);
    return {
      id: row.id,
      name: row.name,
      slug: slugify(row.name) || row.id,
      imageUrl: row.imageUrl,
      parentId: parentActive ? row.parentId : null,
      parentName: parentActive ? row.parent?.name ?? null : null,
      parentSlug: parentActive && row.parent ? slugify(row.parent.name) : null,
      childIds: childIds.get(row.id) ?? [],
    };
  });
});

export async function findCategoryBySlug(slug: string): Promise<CatalogCategory | null> {
  const categories = await getActiveCategories();
  const wanted = slugify(slug);
  return categories.find((category) => category.slug === wanted || category.id === slug) ?? null;
}

const publicProductWhere: Prisma.ProductWhereInput = {
  status: "ACTIVE",
  deletedAt: null,
  business: { is: { status: "ACTIVE", deletedAt: null } },
};

export function categoryProductWhere(category: CatalogCategory, area?: string | null): Prisma.ProductWhereInput {
  return {
    ...publicProductWhere,
    categoryId: { in: [category.id, ...category.childIds] },
    ...(area
      ? { business: { is: { status: "ACTIVE", deletedAt: null, location: { is: { area: { equals: area, mode: "insensitive" } } } } } }
      : {}),
  };
}

const listingSelect = {
  id: true,
  name: true,
  description: true,
  price: true,
  originalPrice: true,
  stockQuantity: true,
  availability: true,
  imageUrl: true,
  createdAt: true,
  shippingWeightKg: true,
  shippingLengthCm: true,
  shippingWidthCm: true,
  shippingHeightCm: true,
  category: { select: { name: true } },
  images: { select: { url: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 3 },
  business: { select: { id: true, name: true, verification: true, location: { select: { area: true } } } },
} satisfies Prisma.ProductSelect;

type ListingRow = Prisma.ProductGetPayload<{ select: typeof listingSelect }>;

/** Same shape as StorefrontProduct (components/storefront/product-model.ts). */
export type CatalogListing = {
  id: string;
  name: string;
  description: string | null;
  price: number | null;
  originalPrice: number | null;
  rating: number | null;
  reviewCount: number;
  stockQuantity: number | null;
  hasShippingMeasurements: boolean;
  availability: "AVAILABLE" | "ASK_SELLER" | "UNAVAILABLE";
  imageUrl: string | null;
  category: string | null;
  area: string | null;
  businessId: string | null;
  businessName: string | null;
  verified: boolean;
};

function hasMeasurements(row: ListingRow): boolean {
  return [row.shippingWeightKg, row.shippingLengthCm, row.shippingWidthCm, row.shippingHeightCm].every(
    (value) => typeof value === "number" && Number.isFinite(value) && value > 0,
  );
}

/**
 * Loads a bounded candidate pool, then orders it with the shared ranking so
 * landing pages lead with complete, in-stock, well-rated listings.
 */
export async function getRankedListings(where: Prisma.ProductWhereInput, limit = 48): Promise<CatalogListing[]> {
  const rows = await prisma.product.findMany({
    where,
    select: listingSelect,
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: Math.min(300, Math.max(limit * 4, 60)),
  });
  const ratings = await getProductRatingSummaries(rows.map((row) => row.id));

  let engagement = new Map<string, { views: number; carts: number; orders: number }>();
  try {
    engagement = await getEngagementTotals(rows.map((row) => row.id));
  } catch {
    // Engagement table may not exist before the migration runs; rank without it.
  }

  const ranked = rankBy(rows, (row) => {
    const rating = ratings.get(row.id);
    const counts = engagement.get(row.id);
    return {
      relevance: 1,
      availability: row.availability,
      stockQuantity: row.stockQuantity,
      price: row.price,
      originalPrice: row.originalPrice,
      imageCount: row.images.length || (row.imageUrl ? 1 : 0),
      descriptionLength: row.description?.length ?? 0,
      hasShippingMeasurements: hasMeasurements(row),
      rating: rating?.rating ?? null,
      reviewCount: rating?.reviewCount ?? 0,
      sellerVerified: row.business.verification === "VERIFIED",
      views30d: counts?.views,
      carts30d: counts?.carts,
      orders30d: counts?.orders,
      createdAt: row.createdAt,
    };
  });

  return ranked.slice(0, limit).map((row) => {
    const rating = ratings.get(row.id);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      price: row.price,
      originalPrice: row.price !== null && row.originalPrice !== null && row.originalPrice > row.price ? row.originalPrice : null,
      rating: rating?.rating ?? null,
      reviewCount: rating?.reviewCount ?? 0,
      stockQuantity: row.stockQuantity,
      hasShippingMeasurements: hasMeasurements(row),
      availability: row.availability,
      imageUrl: row.imageUrl ?? row.images[0]?.url ?? null,
      category: row.category?.name ?? null,
      area: row.business.location?.area ?? null,
      businessId: row.business.id,
      businessName: row.business.name,
      verified: row.business.verification === "VERIFIED",
    };
  });
}

/** 30-day engagement totals per product (views, add-to-cart, orders). */
export async function getEngagementTotals(productIds: string[]) {
  const ids = Array.from(new Set(productIds));
  const totals = new Map<string, { views: number; carts: number; orders: number }>();
  if (!ids.length) return totals;
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await prisma.productEngagementDaily.groupBy({
    by: ["productId"],
    where: { productId: { in: ids }, day: { gte: since } },
    _sum: { views: true, carts: true, orders: true },
  });
  for (const row of rows) {
    totals.set(row.productId, { views: row._sum.views ?? 0, carts: row._sum.carts ?? 0, orders: row._sum.orders ?? 0 });
  }
  return totals;
}

/** Areas with at least `minProducts` live listings in this category, busiest first. */
export async function getCategoryAreas(category: CatalogCategory, minProducts = 4, limit = 24) {
  const rows = await prisma.product.findMany({
    where: categoryProductWhere(category),
    select: { business: { select: { location: { select: { area: true } } } } },
    take: 5000,
  });
  const counts = new Map<string, number>();
  for (const row of rows) {
    const area = row.business.location?.area?.trim();
    if (!area) continue;
    counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, count]) => count >= minProducts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([area, count]) => ({ area, slug: slugify(area), count }));
}

export async function countListings(where: Prisma.ProductWhereInput): Promise<number> {
  return prisma.product.count({ where });
}
