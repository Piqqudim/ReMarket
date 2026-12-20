import type { MetadataRoute } from "next";

import { getActiveCategories, getCategoryAreas } from "@/lib/catalog";
import { MIN_AREA_LISTINGS } from "@/lib/category-landing";
import { prisma } from "@/lib/prisma";
import { absoluteUrl, categoryPath, sellerPath } from "@/lib/seo";

// Pages, categories, category-in-area pages and seller stores.
// Products live in /product/sitemap/[n].xml (see app/product/sitemap.ts).
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/shop"), lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: absoluteUrl("/near-me"), lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: absoluteUrl("/services"), lastModified: now, changeFrequency: "weekly", priority: 0.5 },
    { url: absoluteUrl("/request"), changeFrequency: "monthly", priority: 0.4 },
  ];

  try {
    const categories = await getActiveCategories();
    for (const category of categories) {
      entries.push({ url: absoluteUrl(categoryPath(category.slug)), lastModified: now, changeFrequency: "daily", priority: 0.8 });
    }
    // Category × area pages only where there is enough stock to be useful.
    const areaLists = await Promise.all(
      categories.map(async (category) => ({ category, areas: await getCategoryAreas(category, MIN_AREA_LISTINGS, 30) })),
    );
    for (const { category, areas } of areaLists) {
      for (const area of areas) {
        entries.push({ url: absoluteUrl(categoryPath(category.slug, area.area)), lastModified: now, changeFrequency: "daily", priority: 0.7 });
      }
    }

    const sellers = await prisma.business.findMany({
      where: { status: "ACTIVE", deletedAt: null, products: { some: { status: "ACTIVE", deletedAt: null } } },
      select: { id: true, name: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 20_000,
    });
    for (const seller of sellers) {
      entries.push({ url: absoluteUrl(sellerPath(seller.id, seller.name)), lastModified: seller.updatedAt, changeFrequency: "weekly", priority: 0.6 });
    }
  } catch (error) {
    console.error("Sitemap build error:", error);
  }

  return entries;
}
