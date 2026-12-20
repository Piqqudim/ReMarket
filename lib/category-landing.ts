import { cache } from "react";
import type { Metadata } from "next";

import {
  categoryProductWhere,
  countListings,
  findCategoryBySlug,
  getActiveCategories,
  getCategoryAreas,
  getRankedListings,
} from "@/lib/catalog";
import { absoluteUrl, categoryPath, productPath, slugify, SITE_NAME } from "@/lib/seo";

/** Minimum live listings before an area page is indexable (avoids thin pages). */
export const MIN_AREA_LISTINGS = 4;

export const loadCategoryLanding = cache(async (categorySlug: string, areaSlug?: string | null) => {
  const category = await findCategoryBySlug(categorySlug);
  if (!category) return null;

  const areas = await getCategoryAreas(category, 1, 60);
  let area: string | null = null;
  if (areaSlug) {
    const match = areas.find((item) => item.slug === slugify(areaSlug));
    if (!match) return { category, area: null, missingArea: true as const, listings: [], total: 0, areas: [], subcategories: [] };
    area = match.area;
  }

  const where = categoryProductWhere(category, area);
  const [listings, total, all] = await Promise.all([getRankedListings(where, 48), countListings(where), getActiveCategories()]);
  const subcategories = all.filter((item) => item.parentId === category.id);

  return {
    category,
    area,
    missingArea: false as const,
    listings,
    total,
    areas: areas.filter((item) => item.count >= MIN_AREA_LISTINGS).slice(0, 24),
    subcategories,
  };
});

export type CategoryLandingData = NonNullable<Awaited<ReturnType<typeof loadCategoryLanding>>>;

export function categoryLandingMetadata(data: CategoryLandingData): Metadata {
  const { category, area, total } = data;
  const canonical = categoryPath(category.slug, area);
  const title = area ? `${category.name} in ${area} — prices & sellers` : `${category.name} for sale in Nigeria — best prices`;
  const description = area
    ? `Shop ${total} ${category.name.toLowerCase()} listings from sellers in ${area}. Compare prices, see ratings, pay safely on ${SITE_NAME}.`
    : `Buy ${category.name.toLowerCase()} from local sellers across Nigeria. ${total} listings, verified sellers, buyer protection on ${SITE_NAME}.`;
  const thin = total < (area ? MIN_AREA_LISTINGS : 1);
  const image = data.listings.find((item) => item.imageUrl)?.imageUrl ?? category.imageUrl ?? null;
  return {
    title,
    description,
    alternates: { canonical },
    robots: thin ? { index: false, follow: true } : undefined,
    openGraph: { type: "website", url: canonical, title, description, siteName: SITE_NAME, ...(image ? { images: [{ url: image }] } : {}) },
  };
}

export function categoryLandingJsonLd(data: CategoryLandingData) {
  const { category, area, listings } = data;
  const url = absoluteUrl(categoryPath(category.slug, area));
  const crumbs = [
    { name: "Home", item: absoluteUrl("/") },
    ...(category.parentName && category.parentSlug ? [{ name: category.parentName, item: absoluteUrl(categoryPath(category.parentSlug)) }] : []),
    { name: category.name, item: absoluteUrl(categoryPath(category.slug)) },
    ...(area ? [{ name: area, item: url }] : []),
  ];
  return [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: area ? `${category.name} in ${area}` : category.name,
      url,
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: listings.length,
        itemListElement: listings.map((item, index) => ({
          "@type": "ListItem",
          position: index + 1,
          url: absoluteUrl(productPath(item.id, item.name)),
          name: item.name,
        })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name, item: crumb.item })),
    },
  ];
}
