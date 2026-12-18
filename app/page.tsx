"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  Flame,
  MapPin,
  Package,
  Share2,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
} from "lucide-react";

import SiteHeader from "@/components/layout/SiteHeader";
import MobileBottomNav from "@/components/layout/MobileBottomNav";
import HomeCartSidebar from "@/components/cart/HomeCartSideBar";
import Toaster from "@/components/storefront/Toaster";
import {
  ProductGrid,
  ProductRail,
} from "@/components/storefront/ProductCard";
import {
  cleanString,
  formatNaira,
  getDiscountPercentage,
  isRecord,
  parseStorefrontProducts,
  type StorefrontProduct,
} from "@/components/storefront/product-model";
import {
  mergeCategories,
  type ApiCategory,
  type ReMarketCategory,
} from "@/lib/categories";

/* ========================================================================== */
/* Types & parsing                                                             */
/* ========================================================================== */

type DynamicHomeSection = {
  id: string;
  title: string;
  description: string | null;
  type: string;
  campaignId: string | null;
  products: StorefrontProduct[];
};

type ActiveCampaignBanner = {
  id: string;
  name: string;
  description: string | null;
  bannerImageUrl: string | null;
  startsAt: string;
  endsAt: string;
};

type HomeCategory = ReMarketCategory & {
  parentId: string | null;
  imageUrl: string | null;
  sortOrder: number;
};
type HomeCategoryNode = HomeCategory & { children: HomeCategoryNode[] };

type CategoryRecord = {
  id: string;
  name: string;
  iconKey: string | null;
  isActive: boolean;
  sortOrder: number;
  parentId: string | null;
  imageUrl: string | null;
};

/** 4 full rows of 7 on desktop, ~9 rows of 3 on mobile per page. */
const FEED_PAGE_SIZE = 28;
const MAX_HOME_CATEGORIES = 12;
const MAX_FEED_PAGES = 12;

function parseHomeCategoryRecords(value: unknown): CategoryRecord[] {
  const records: CategoryRecord[] = [];

  function visit(items: unknown[], inheritedParentId: string | null = null) {
    for (const item of items) {
      if (!isRecord(item) || typeof item.id !== "string" || typeof item.name !== "string") continue;
      const id = item.id.trim();
      const name = item.name.trim();
      if (!id || !name) continue;

      records.push({
        id,
        name,
        iconKey: cleanString(item.iconKey),
        isActive: typeof item.isActive === "boolean" ? item.isActive : true,
        sortOrder:
          typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder) ? item.sortOrder : 0,
        parentId: inheritedParentId ?? cleanString(item.parentId),
        imageUrl: cleanString(item.imageUrl),
      });

      if (Array.isArray(item.children)) visit(item.children, id);
    }
  }

  if (Array.isArray(value)) visit(value);
  return records;
}

function sortHomeCategoryNodes(nodes: HomeCategoryNode[]) {
  nodes.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  for (const node of nodes) sortHomeCategoryNodes(node.children);
}

function parseHomeCategories(value: unknown): HomeCategoryNode[] {
  const records = parseHomeCategoryRecords(value);
  const apiCategories: ApiCategory[] = records.map((item) => ({
    id: item.id,
    name: item.name,
    iconKey: item.iconKey,
    isActive: item.isActive,
    sortOrder: item.sortOrder,
  }));

  const merged = mergeCategories(apiCategories);
  const mergedById = new Map(merged.map((category) => [category.id, category]));
  const nodes = new Map<string, HomeCategoryNode>();

  for (const item of records) {
    const display = mergedById.get(item.id);
    if (!display) continue;
    nodes.set(item.id, {
      ...display,
      parentId: item.parentId,
      imageUrl: item.imageUrl,
      sortOrder: item.sortOrder,
      children: [],
    });
  }

  const roots: HomeCategoryNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }

  sortHomeCategoryNodes(roots);
  return roots;
}

function getCategoryHref(category: { id: string; name: string }): string {
  const params = new URLSearchParams({ type: "product", categoryId: category.id, category: category.name });
  return `/search?${params.toString()}`;
}

/* ========================================================================== */
/* Data hooks                                                                  */
/* ========================================================================== */

/**
 * Paginated "Just for you" feed backed by /api/recent-products.
 * Loads the next page when the sentinel approaches the viewport, dedupes
 * by id, and stops on the last page or after MAX_FEED_PAGES (then a button).
 */
function useProductFeed() {
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [initialised, setInitialised] = useState(false);
  const inFlight = useRef(false);
  const seen = useRef(new Set<string>());

  const loadNext = useCallback(async () => {
    if (inFlight.current || !hasMore) return;
    inFlight.current = true;
    setLoading(true);
    setFailed(false);

    const nextPage = page + 1;
    try {
      const response = await fetch(
        `/api/recent-products?page=${nextPage}&pageSize=${FEED_PAGE_SIZE}`,
        { cache: "no-store", credentials: "same-origin", headers: { Accept: "application/json" } },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: unknown = await response.json();
      if (!isRecord(data)) throw new Error("Invalid feed response");

      const fresh = parseStorefrontProducts(data.products).filter((product) => {
        if (seen.current.has(product.id)) return false;
        seen.current.add(product.id);
        return true;
      });

      setProducts((current) => [...current, ...fresh]);
      setPage(nextPage);
      setHasMore(data.hasNextPage === true && fresh.length > 0);
    } catch (error) {
      console.error("Failed to load products:", error);
      setFailed(true);
    } finally {
      inFlight.current = false;
      setLoading(false);
      setInitialised(true);
    }
  }, [hasMore, page]);

  return { products, page, hasMore, loading, failed, initialised, loadNext };
}

/* ========================================================================== */
/* Sections                                                                    */
/* ========================================================================== */

function SectionHeading({
  icon,
  title,
  subtitle,
  href,
  linkLabel = "See all",
  id,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string | null;
  href?: string;
  linkLabel?: string;
  id?: string;
}) {
  return (
    <div className="rm2-section-head">
      <div className="min-w-0">
        <h2 id={id} className="rm2-section-title">
          {icon}
          {title}
        </h2>
        {subtitle && <p className="rm2-section-sub">{subtitle}</p>}
      </div>
      {href && (
        <Link href={href} className="rm2-pill-link shrink-0">
          {linkLabel}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

function CampaignCarousel({ campaigns, sections }: { campaigns: ActiveCampaignBanner[]; sections: DynamicHomeSection[] }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const goTo = useCallback((next: number) => {
    const track = trackRef.current;
    if (!track) return;
    const count = campaigns.length;
    const target = ((next % count) + count) % count;
    track.scrollTo({ left: target * track.clientWidth, behavior: "smooth" });
  }, [campaigns.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const onScroll = () => setIndex(Math.round(track.scrollLeft / Math.max(1, track.clientWidth)));
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => track.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (campaigns.length < 2 || paused) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => goTo(index + 1), 6000);
    return () => window.clearInterval(timer);
  }, [campaigns.length, goTo, index, paused]);

  return (
    <div
      className="rm2-carousel"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={() => setPaused(true)}
      aria-roledescription="carousel"
      aria-label="ReMarket campaigns"
    >
      <div ref={trackRef} className="rm2-carousel-track">
        {campaigns.map((campaign, slide) => {
          const section = sections.find((item) => item.type === "CAMPAIGN" && item.campaignId === campaign.id);
          return (
            <article key={campaign.id} className="rm2-slide" aria-roledescription="slide" aria-label={`${slide + 1} of ${campaigns.length}`}>
              {campaign.bannerImageUrl ? (
                <img src={campaign.bannerImageUrl} alt="" loading={slide === 0 ? "eager" : "lazy"} className="rm2-slide-img" />
              ) : (
                <span className="rm2-slide-fallback" aria-hidden="true" />
              )}
              <div className="rm2-slide-scrim" aria-hidden="true" />
              <div className="rm2-slide-copy">
                <span className="rm2-slide-kicker">Live campaign</span>
                <h2>{campaign.name}</h2>
                {campaign.description && <p>{campaign.description}</p>}
                <a href={section ? `#homepage-section-${section.id}` : "#just-for-you"} className="rm2-slide-cta">
                  Shop now <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </article>
          );
        })}
      </div>
      {campaigns.length > 1 && (
        <>
          <button type="button" className="rm2-carousel-nav" data-dir="prev" aria-label="Previous campaign" onClick={() => goTo(index - 1)}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" className="rm2-carousel-nav" data-dir="next" aria-label="Next campaign" onClick={() => goTo(index + 1)}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="rm2-dots">
            {campaigns.map((campaign, dot) => (
              <button key={campaign.id} type="button" aria-label={`Go to campaign ${dot + 1}`} aria-current={dot === index || undefined} onClick={() => goTo(dot)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Hero right side when no campaign is running: a live mosaic of real listings. */
function ProductMosaic({ products }: { products: StorefrontProduct[] }) {
  const picks = products.filter((product) => product.imageUrl).slice(0, 4);
  if (picks.length < 2) {
    return (
      <div className="rm2-mosaic rm2-mosaic--empty" aria-hidden="true">
        <Store className="h-14 w-14" />
      </div>
    );
  }

  return (
    <div className="rm2-mosaic">
      {picks.map((product, index) => (
        <Link
          key={product.id}
          href={`/product/${encodeURIComponent(product.id)}`}
          className="rm2-mosaic-tile"
          style={{ animationDelay: `${index * 90}ms` }}
          prefetch={false}
        >
          <img src={product.imageUrl ?? ""} alt={product.name} loading="eager" decoding="async" />
          {product.price !== null && (
            <span className="rm2-mosaic-price">{formatNaira(product.price)}</span>
          )}
          {product.area && (
            <span className="rm2-mosaic-area">
              <MapPin className="h-3 w-3" aria-hidden="true" />
              {product.area}
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}

function CategoryRail({ categories, loading }: { categories: HomeCategoryNode[]; loading: boolean }) {
  if (loading) {
    return (
      <div className="rm2-cat-rail" aria-hidden="true">
        {Array.from({ length: 10 }).map((_, index) => (
          <div key={index} className="rm2-cat">
            <span className="rm2-cat-icon rm2-shimmer" />
            <span className="rm2-sk-line rm2-shimmer" style={{ width: 52 }} />
          </div>
        ))}
      </div>
    );
  }

  if (categories.length === 0) return null;

  return (
    <nav aria-label="Shop by category" className="rm2-cat-rail">
      {categories.map((category) => {
        const Icon = category.icon;
        return (
          <Link key={category.id} href={getCategoryHref(category)} className="rm2-cat">
            <span className="rm2-cat-icon" style={{ backgroundColor: category.bg }}>
              {category.imageUrl ? (
                <img src={category.imageUrl} alt="" loading="lazy" />
              ) : (
                <Icon aria-hidden="true" />
              )}
            </span>
            <span className="rm2-cat-name">{category.name}</span>
          </Link>
        );
      })}
      <Link href="/shop" className="rm2-cat">
        <span className="rm2-cat-icon rm2-cat-icon--all">
          <ArrowRight aria-hidden="true" />
        </span>
        <span className="rm2-cat-name">See all</span>
      </Link>
    </nav>
  );
}

/* ========================================================================== */
/* Page                                                                        */
/* ========================================================================== */

export default function HomePage() {
  const feed = useProductFeed();
  const { loadNext } = feed;
  const [homepageSections, setHomepageSections] = useState<DynamicHomeSection[]>([]);
  const [activeCampaigns, setActiveCampaigns] = useState<ActiveCampaignBanner[]>([]);
  const [categories, setCategories] = useState<HomeCategoryNode[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [shareFeedback, setShareFeedback] = useState("");
  const [showBackToTop, setShowBackToTop] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  /* First page of the feed */
  useEffect(() => {
    void loadNext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Infinite scroll: prefetch well before the shopper reaches the end. */
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !feed.hasMore || feed.failed || feed.page >= MAX_FEED_PAGES) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadNext();
      },
      { rootMargin: "900px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [feed.hasMore, feed.failed, feed.page, loadNext]);

  /* Admin-configured sections and campaigns */
  useEffect(() => {
    const controller = new AbortController();
    async function loadConfiguredHomepage() {
      try {
        const response = await fetch("/api/homepage/sections", { cache: "no-store", signal: controller.signal });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok || !isRecord(data)) throw new Error("Unable to load configured homepage sections.");

        const rawSections = Array.isArray(data.sections) ? data.sections : [];
        const parsedSections: DynamicHomeSection[] = rawSections.flatMap((raw) => {
          if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.title !== "string") return [];
          const items = parseStorefrontProducts(raw.products);
          return items.length
            ? [{
                id: raw.id,
                title: raw.title,
                description: cleanString(raw.description),
                type: cleanString(raw.type) ?? "CUSTOM",
                campaignId: cleanString(raw.campaignId),
                products: items,
              }]
            : [];
        });

        const parsedCampaigns: ActiveCampaignBanner[] = (Array.isArray(data.campaigns) ? data.campaigns : []).flatMap((raw) => {
          if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.name !== "string" || typeof raw.startsAt !== "string" || typeof raw.endsAt !== "string") return [];
          return [{
            id: raw.id,
            name: raw.name,
            description: cleanString(raw.description),
            bannerImageUrl: cleanString(raw.bannerImageUrl),
            startsAt: raw.startsAt,
            endsAt: raw.endsAt,
          }];
        });

        if (!controller.signal.aborted) {
          setHomepageSections(parsedSections);
          setActiveCampaigns(parsedCampaigns);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Unable to load configured homepage content:", error);
          setHomepageSections([]);
          setActiveCampaigns([]);
        }
      }
    }
    void loadConfiguredHomepage();
    return () => controller.abort();
  }, []);

  /* Categories */
  useEffect(() => {
    const controller = new AbortController();
    async function loadCategories() {
      try {
        const response = await fetch("/api/categories?type=product", {
          cache: "no-store",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Unable to load categories.");
        const data: unknown = await response.json();
        if (!isRecord(data)) throw new Error("Invalid categories response.");
        const navigationCategories =
          Array.isArray(data.navigationCategories) && data.navigationCategories.length > 0
            ? data.navigationCategories
            : data.categories;
        if (!controller.signal.aborted) {
          setCategories(parseHomeCategories(navigationCategories).slice(0, MAX_HOME_CATEGORIES));
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Unable to load homepage categories:", error);
          setCategories([]);
        }
      } finally {
        if (!controller.signal.aborted) setCategoriesLoading(false);
      }
    }
    void loadCategories();
    return () => controller.abort();
  }, []);

  /* Back-to-top visibility */
  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        ticking = false;
        setShowBackToTop(window.scrollY > 1400);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /* Top discounts rail is derived from real data; hidden if there aren't enough. */
  const deals = useMemo(() => {
    const pool = [...feed.products, ...homepageSections.flatMap((section) => section.products)];
    const unique = new Map(pool.map((product) => [product.id, product]));
    return [...unique.values()]
      .map((product) => ({ product, discount: getDiscountPercentage(product) ?? 0 }))
      .filter((item) => item.discount > 0)
      .sort((a, b) => b.discount - a.discount)
      .slice(0, 14)
      .map((item) => item.product);
  }, [feed.products, homepageSections]);

  async function handleShareReMarket() {
    const shareUrl = "https://remarket.com.ng";
    const shareData = {
      title: "ReMarket — Find it nearby",
      text: "Discover products available around you on ReMarket.",
      url: shareUrl,
    };
    setShareFeedback("");

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share(shareData);
        setShareFeedback("Thanks for sharing ReMarket.");
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareFeedback("ReMarket link copied. Share it with someone.");
        return;
      }
    } catch (error) {
      console.error("Unable to copy ReMarket link:", error);
    }
    setShareFeedback(`Copy this website address to share: ${shareUrl}`);
  }

  const feedEmpty = feed.initialised && !feed.loading && !feed.failed && feed.products.length === 0;
  const reachedPageCap = feed.page >= MAX_FEED_PAGES && feed.hasMore;

  return (
    <div className="rm-storefront rm2-page min-h-dvh">
      <SiteHeader searchMode="PRODUCTS" />

      <main id="main-content" className="rm2-main">
        <div className="rm-container">
          {/* ---------------------------------------------------------- Hero */}
          <section className="rm2-hero" aria-labelledby="hero-title">
            <div className="rm2-hero-copy">
              <span className="rm2-hero-kicker">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Naija&apos;s local marketplace
              </span>
              <h1 id="hero-title" className="rm2-hero-title">
                Find it nearby.
                <br />
                <span>Get it today.</span>
              </h1>
              <p className="rm2-hero-sub">
                Shop products from verified businesses around you — fashion, gadgets, groceries, beauty and more.
              </p>
              <div className="rm2-hero-ctas">
                <a href="#just-for-you" className="rm2-btn rm2-btn-primary">
                  Start shopping <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <Link href="/near-me" className="rm2-btn rm2-btn-ghost">
                  <MapPin className="h-4 w-4" aria-hidden="true" /> Shops near me
                </Link>
              </div>
              <ul className="rm2-trust" role="list">
                <li><BadgeCheck aria-hidden="true" /> Verified sellers</li>
                <li><ShieldCheck aria-hidden="true" /> Secure checkout</li>
                <li><Truck aria-hidden="true" /> Local delivery &amp; pickup</li>
              </ul>
            </div>

            <div className="rm2-hero-visual">
              {activeCampaigns.length > 0 ? (
                <CampaignCarousel campaigns={activeCampaigns} sections={homepageSections} />
              ) : !feed.initialised ? (
                <div className="rm2-mosaic">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <span key={index} className="rm2-mosaic-tile rm2-shimmer" />
                  ))}
                </div>
              ) : (
                <ProductMosaic products={feed.products} />
              )}
            </div>
          </section>

          {/* ---------------------------------------------------- Categories */}
          <section className="rm2-section rm2-section--tight" aria-label="Categories">
            <CategoryRail categories={categories} loading={categoriesLoading} />
          </section>

          {/* --------------------------------------------------------- Deals */}
          {deals.length >= 3 && (
            <section className="rm2-section rm2-deals" aria-labelledby="deals-heading">
              <SectionHeading
                id="deals-heading"
                icon={<Flame className="rm2-title-icon" aria-hidden="true" />}
                title="Top deals near you"
                subtitle="Biggest price drops from local sellers right now"
                href="/shop"
              />
              <ProductRail products={deals} />
            </section>
          )}

          {/* ---------------------------------------- Admin-curated sections */}
          {homepageSections.map((section) => (
            <section
              key={section.id}
              id={`homepage-section-${section.id}`}
              aria-labelledby={`homepage-section-heading-${section.id}`}
              className="rm2-section scroll-mt-32"
            >
              <SectionHeading
                id={`homepage-section-heading-${section.id}`}
                title={section.title}
                subtitle={section.description}
                href="/shop"
              />
              {section.products.length <= 7 ? (
                <ProductRail products={section.products} />
              ) : (
                <ProductGrid products={section.products} priorityCount={0} />
              )}
            </section>
          ))}

          {/* ---------------------------------------- Infinite product feed */}
          <section id="just-for-you" className="rm2-section scroll-mt-32" aria-labelledby="feed-heading">
            <SectionHeading
              id="feed-heading"
              title="Just for you"
              subtitle="Fresh listings from businesses across Nigeria"
              href="/shop"
              linkLabel="Browse all"
            />

            {feed.products.length > 0 || feed.loading ? (
              <ProductGrid
                products={feed.products}
                loading={feed.loading}
                skeletonCount={feed.products.length === 0 ? 21 : 7}
              />
            ) : null}

            {feed.failed && (
              <div className="rm2-callout" role="alert">
                <p className="font-semibold text-[#9F2D18]">We couldn&apos;t load more products.</p>
                <p>Your connection may be slow. Try again.</p>
                <button type="button" onClick={() => void feed.loadNext()} className="rm2-btn rm2-btn-primary mt-3">
                  Try again
                </button>
              </div>
            )}

            {feedEmpty && (
              <div className="rm2-callout">
                <span className="rm2-callout-icon"><Package className="h-6 w-6" aria-hidden="true" /></span>
                <p className="font-semibold text-[#111827]">No products to show yet</p>
                <p>New products appear here as soon as sellers publish them.</p>
                <Link href="/shop" className="rm2-btn rm2-btn-primary mt-3">Explore products</Link>
              </div>
            )}

            <div ref={sentinelRef} className="h-px w-full" aria-hidden="true" />

            {reachedPageCap && !feed.loading && (
              <div className="mt-6 flex justify-center">
                <Link href="/shop" className="rm2-btn rm2-btn-ghost">
                  Keep exploring in the full catalogue <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            )}

            {!feed.hasMore && feed.products.length > 0 && (
              <p className="rm2-end-note">You&apos;re all caught up · <Link href="/shop">browse the full catalogue</Link></p>
            )}
          </section>

          {/* ------------------------------------------------------- Seller CTA */}
          <section className="rm2-sell-cta" aria-labelledby="sell-heading">
            <div>
              <p className="rm2-eyebrow text-white/80">For businesses</p>
              <h2 id="sell-heading">Sell to shoppers in your area</h2>
              <p>List your products in minutes and get discovered by buyers nearby.</p>
            </div>
            <Link href="/seller/signup" className="rm2-btn rm2-btn-light">
              Start selling <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </section>

          {/* ----------------------------------------------------------- Footer */}
          <footer className="rm2-footer">
            <div className="rm2-footer-brand">
              <p className="text-base font-extrabold tracking-tight text-[#9F2D18]">ReMarket</p>
              <p>Find it nearby.</p>
              <button type="button" onClick={() => void handleShareReMarket()} className="rm2-pill-link mt-3">
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" /> Share ReMarket
              </button>
              {shareFeedback && <p role="status" className="mt-2 text-xs text-[#667085]">{shareFeedback}</p>}
            </div>
            <nav aria-label="Shop" className="rm2-footer-col">
              <p>Shop</p>
              <Link href="/shop">All products</Link>
              <Link href="/near-me">Near me</Link>
              <Link href="/services">Services</Link>
              <Link href="/request">Request a product</Link>
            </nav>
            <nav aria-label="Account" className="rm2-footer-col">
              <p>Account</p>
              <Link href="/orders">My orders</Link>
              <Link href="/saved">Saved</Link>
              <Link href="/profile">Profile</Link>
            </nav>
            <nav aria-label="Sell" className="rm2-footer-col">
              <p>Sell</p>
              <Link href="/seller/signup">Become a seller</Link>
              <Link href="/seller/login">Seller login</Link>
            </nav>
          </footer>
        </div>
      </main>

      <button
        type="button"
        className="rm2-backtotop"
        data-visible={showBackToTop}
        aria-label="Back to top"
        tabIndex={showBackToTop ? 0 : -1}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      >
        <ArrowUp className="h-5 w-5" aria-hidden="true" />
      </button>

      <MobileBottomNav />
      <HomeCartSidebar />
      <Toaster />
    </div>
  );
}
