import type { Metadata } from "next";

import SearchPageClient from "@/components/search/SearchPageClient";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = await searchParams;
  const raw = Array.isArray(params.q) ? params.q[0] : params.q;
  const query = raw?.trim().slice(0, 80) ?? "";
  return {
    title: query ? `“${query}” — search results` : "Search products and sellers",
    // Internal search results are thin/duplicate content for Google.
    robots: { index: false, follow: true },
  };
}

export default function SearchPage() {
  return <SearchPageClient />;
}
