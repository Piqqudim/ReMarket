"use client";

import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";

import CatalogueView, { parsePage, readCatalogueFilters, type SortMode } from "@/components/storefront/CatalogueView";
import StorefrontShell from "@/components/layout/StorefrontShell";
import { ProductGrid } from "@/components/storefront/ProductCard";

const BASE_PATH = "/search" as const;
const DEFAULT_SORT: SortMode = "relevance";

function SearchPageContent() {
  const params = useSearchParams();
  const key = params.toString();
  // Memoised on the query string so the product request only re-runs when the URL changes.
  const applied = useMemo(() => readCatalogueFilters(new URLSearchParams(key), DEFAULT_SORT), [key]);
  const page = parsePage(params.get("page"));
  return <CatalogueView basePath={BASE_PATH} defaultSort={DEFAULT_SORT} applied={applied} page={page} />;
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <StorefrontShell>
          <div className="rm2-catalog-banner"><div><span className="rm2-shimmer block h-6 w-44 rounded-lg" /><span className="rm2-shimmer mt-2 block h-4 w-28 rounded-lg" /></div></div>
          <ProductGrid products={[]} loading skeletonCount={14} />
        </StorefrontShell>
      }
    >
      <SearchPageContent />
    </Suspense>
  );
}
