import type { Metadata } from "next";
import { notFound } from "next/navigation";

import CategoryLanding from "@/components/seo/CategoryLanding";
import JsonLd from "@/components/seo/JsonLd";
import { categoryLandingJsonLd, categoryLandingMetadata, loadCategoryLanding } from "@/lib/category-landing";

type Props = { params: Promise<{ category: string }> };

export const revalidate = 600;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category } = await params;
  const data = await loadCategoryLanding(category).catch(() => null);
  if (!data) return { title: "Category not found", robots: { index: false, follow: true } };
  return categoryLandingMetadata(data);
}

export default async function CategoryPage({ params }: Props) {
  const { category } = await params;
  const data = await loadCategoryLanding(category).catch(() => null);
  if (!data) notFound();
  return (
    <>
      <JsonLd data={categoryLandingJsonLd(data)} />
      <CategoryLanding
        category={data.category}
        area={null}
        listings={data.listings}
        total={data.total}
        areas={data.areas}
        subcategories={data.subcategories}
      />
    </>
  );
}
