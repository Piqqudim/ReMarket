import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import CategoryLanding from "@/components/seo/CategoryLanding";
import JsonLd from "@/components/seo/JsonLd";
import { categoryLandingJsonLd, categoryLandingMetadata, loadCategoryLanding } from "@/lib/category-landing";
import { categoryPath } from "@/lib/seo";

type Props = { params: Promise<{ category: string; area: string }> };

export const revalidate = 600;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category, area } = await params;
  const data = await loadCategoryLanding(category, area).catch(() => null);
  if (!data || data.missingArea) return { title: "Not found", robots: { index: false, follow: true } };
  return categoryLandingMetadata(data);
}

export default async function CategoryAreaPage({ params }: Props) {
  const { category, area } = await params;
  const data = await loadCategoryLanding(category, area).catch(() => null);
  if (!data) notFound();
  // Unknown area for this category: send buyers to the category page instead of a dead end.
  if (data.missingArea) permanentRedirect(categoryPath(data.category.slug));
  return (
    <>
      <JsonLd data={categoryLandingJsonLd(data)} />
      <CategoryLanding
        category={data.category}
        area={data.area}
        listings={data.listings}
        total={data.total}
        areas={data.areas}
        subcategories={data.subcategories}
      />
    </>
  );
}
