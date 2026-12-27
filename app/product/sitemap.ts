import type { MetadataRoute } from "next";

import { prisma } from "@/lib/prisma";
import { absoluteUrl, productPath } from "@/lib/seo";
import { countProductSitemaps, PRODUCTS_PER_SITEMAP, publicProductSitemapWhere } from "@/lib/sitemap-data";

export const revalidate = 3600;

export async function generateSitemaps() {
  const count = await countProductSitemaps();
  return Array.from({ length: count }, (_, id) => ({ id }));
}

export default async function sitemap(props: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const page = Math.max(0, Number(await props.id) || 0);
  try {
    const products = await prisma.product.findMany({
      where: publicProductSitemapWhere,
      select: { id: true, name: true, updatedAt: true, imageUrl: true, images: { select: { url: true }, orderBy: { sortOrder: "asc" }, take: 3 } },
      orderBy: { id: "asc" },
      skip: page * PRODUCTS_PER_SITEMAP,
      take: PRODUCTS_PER_SITEMAP,
    });
    return products.map((product) => {
      const images = product.images.length ? product.images.map((image) => image.url) : product.imageUrl ? [product.imageUrl] : [];
      return {
        url: absoluteUrl(productPath(product.id, product.name)),
        lastModified: product.updatedAt,
        changeFrequency: "daily" as const,
        priority: 0.7,
        ...(images.length ? { images } : {}),
      };
    });
  } catch (error) {
    console.error("Product sitemap error:", error);
    return [];
  }
}
