import Link from "next/link";
import { ChevronRight, MapPin, ShieldCheck } from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";
import { ProductGrid } from "@/components/storefront/ProductCard";
import type { CatalogCategory, CatalogListing } from "@/lib/catalog";
import { categoryPath } from "@/lib/seo";

type AreaLink = { area: string; slug: string; count: number };

/**
 * Server-rendered category / "category in area" landing page.
 * Real HTML with real product links, so search engines can index it, while
 * the cards stay interactive (save, quick add) on the client.
 */
export default function CategoryLanding({
  category,
  area,
  listings,
  total,
  areas,
  subcategories,
}: {
  category: CatalogCategory;
  area: string | null;
  listings: CatalogListing[];
  total: number;
  areas: AreaLink[];
  subcategories: CatalogCategory[];
}) {
  const heading = area ? `${category.name} in ${area}` : `${category.name} for sale in Nigeria`;
  const shopHref = `/shop?category=${encodeURIComponent(category.name)}&categoryId=${encodeURIComponent(category.id)}`;

  return (
    <StorefrontShell>
        <div>
          <nav aria-label="Breadcrumb" className="mb-3 mt-4 flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[var(--rm-muted)]">
            <Link href="/" className="hover:text-[var(--rm-coral-dark)]">Home</Link>
            {category.parentName && category.parentSlug && (
              <>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
                <Link href={categoryPath(category.parentSlug)} className="hover:text-[var(--rm-coral-dark)]">{category.parentName}</Link>
              </>
            )}
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            {area ? (
              <Link href={categoryPath(category.slug)} className="hover:text-[var(--rm-coral-dark)]">{category.name}</Link>
            ) : (
              <span aria-current="page" className="text-[var(--rm-ink)]">{category.name}</span>
            )}
            {area && (
              <>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
                <span aria-current="page" className="text-[var(--rm-ink)]">{area}</span>
              </>
            )}
          </nav>

          <header className="mb-4">
            <h1 className="text-xl font-black text-[var(--rm-ink)] sm:text-2xl">{heading}</h1>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--rm-muted)] sm:text-sm">
              {total > 0
                ? `${total.toLocaleString("en-NG")} listing${total === 1 ? "" : "s"} from local sellers${area ? ` in ${area}` : ""}. Compare prices, check ratings and pay safely — the seller is paid only after you confirm delivery.`
                : `No ${category.name.toLowerCase()} listed${area ? ` in ${area}` : ""} yet. Check nearby areas or tell sellers what you need.`}
            </p>
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--rm-coral-soft)] px-3 py-1 text-[11px] font-bold text-[var(--rm-coral-dark)]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> ReMarket Buyer Protection on every order
            </p>
          </header>

          {subcategories.length > 0 && (
            <ul className="mb-4 flex flex-wrap gap-2" aria-label={`${category.name} categories`}>
              {subcategories.map((child) => (
                <li key={child.id}>
                  <Link href={categoryPath(child.slug, area)} className="rm2-pill-link">{child.name}</Link>
                </li>
              ))}
            </ul>
          )}

          {listings.length > 0 ? (
            <ProductGrid products={listings} />
          ) : (
            <div className="rounded-2xl border border-[var(--rm-border)] bg-white p-6 text-center">
              <p className="text-sm font-bold text-[var(--rm-ink)]">Nothing here yet</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <Link href="/request" className="rm-button rm-button-primary">Request this item</Link>
                <Link href={shopHref} className="rm-button rm-button-secondary">Browse all {category.name}</Link>
              </div>
            </div>
          )}

          {listings.length > 0 && total > listings.length && (
            <div className="mt-5 text-center">
              <Link href={shopHref} className="rm-button rm-button-secondary">See all {total.toLocaleString("en-NG")} {category.name}</Link>
            </div>
          )}

          {areas.length > 0 && (
            <section className="mt-8" aria-labelledby="areas-title">
              <h2 id="areas-title" className="mb-2 text-sm font-extrabold text-[var(--rm-ink)]">
                Shop {category.name.toLowerCase()} by area
              </h2>
              <ul className="flex flex-wrap gap-2">
                {areas.map((item) => (
                  <li key={item.slug}>
                    <Link
                      href={categoryPath(category.slug, item.area)}
                      aria-current={area?.toLowerCase() === item.area.toLowerCase() ? "page" : undefined}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--rm-border)] bg-white px-3 py-1.5 text-[11px] font-semibold text-[var(--rm-ink)] hover:border-[var(--rm-coral)]"
                    >
                      <MapPin className="h-3 w-3" aria-hidden="true" /> {item.area}
                      <span className="text-[var(--rm-muted)]">({item.count})</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
    </StorefrontShell>
  );
}
