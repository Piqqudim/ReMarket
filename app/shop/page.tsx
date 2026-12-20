import type { Metadata } from "next";

import ShopPageClient from "@/components/shop/ShopPageClient";
import { findCategoryBySlug, getActiveCategories } from "@/lib/catalog";
import { categoryPath } from "@/lib/seo";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = await searchParams;
  const categoryId = first(params.categoryId);
  const categoryName = first(params.category);

  if (categoryId || categoryName) {
    try {
      const categories = await getActiveCategories();
      const category =
        categories.find((item) => item.id === categoryId) ??
        (categoryName ? await findCategoryBySlug(categoryName) : null);
      if (category) {
        // The crawlable /c/<slug> page is the canonical version of this filter.
        return {
          title: `${category.name} — shop all listings`,
          description: `Browse ${category.name.toLowerCase()} from local sellers across Nigeria on ReMarket.`,
          alternates: { canonical: categoryPath(category.slug) },
        };
      }
    } catch {
      // fall through to the generic metadata
    }
  }

  const filtered = Object.keys(params).length > 0;
  return {
    title: "Shop all products",
    description: "Shop products from trusted local sellers across Nigeria. Filter by category, price and area.",
    alternates: { canonical: "/shop" },
    // Filter/sort combinations are duplicates of /shop; keep them out of the index.
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default function ShopPage() {
  return <ShopPageClient />;
}
