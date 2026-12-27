import { prisma } from "@/lib/prisma";

/** Products per sitemap file (Google allows 50,000; smaller files regenerate faster). */
export const PRODUCTS_PER_SITEMAP = 10_000;

export const publicProductSitemapWhere = {
  status: "ACTIVE" as const,
  deletedAt: null,
  availability: { not: "UNAVAILABLE" as const },
  business: { is: { status: "ACTIVE" as const, deletedAt: null } },
};

export async function countProductSitemaps(): Promise<number> {
  try {
    const total = await prisma.product.count({ where: publicProductSitemapWhere });
    return Math.max(1, Math.ceil(total / PRODUCTS_PER_SITEMAP));
  } catch (error) {
    console.error("Sitemap count error:", error);
    return 1;
  }
}
