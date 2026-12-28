# Growth & trust release + inner-pages UI (branch `combined`)

## Combined branch (Dec 20, 2026)

`combined` = `HomePage` @ `6bb94f9` + the inner-pages UI redesign (from the "Website pages UI design"
chat, `remarket-pages-redesign-files.zip`) + this growth release. Where both touched a file, the new
design was kept and the growth features were re-added into it:

| File | Resolution |
| --- | --- |
| `components/product/ProductDetailsClient.tsx` | New design + server-rendered data, item specifics panel, seller level badge, follow store, make an offer / group buy, Buyer Protection, view tracking, optimised images |
| `app/shop/page.tsx`, `app/search/page.tsx` | Server wrappers (SEO metadata) render the new `CatalogueView` pages, now in `components/shop/ShopPageClient.tsx` and `components/search/SearchPageClient.tsx`; search clicks tracked in `CatalogueView` |
| `app/seller/[id]/page.tsx` | Server wrapper (metadata, JSON-LD, slug redirect) renders the new store design, now `components/seller/SellerStorefrontClient.tsx`, plus level badge and follow button |
| `app/checkout/page.tsx` | New summary design + discount code field and discount line |
| `app/orders/[orderId]/page.tsx` | New design + "Report a problem" panel and auto-complete notice |
| `app/page.tsx`, `app/saved/page.tsx`, `components/cart/CartItem.tsx`, `components/storefront/ProductCard.tsx` | New design + readable product links, optimised images, recently viewed rail |
| `components/seo/CategoryLanding.tsx` | Now uses the shared `StorefrontShell` from the redesign |

Checked after combining: `tsc` clean, production build passes, and the storefront pages, robots and sitemap respond.

---

# Growth & trust release (originally branch `seo-growth`)

Based on `HomePage` @ `6bb94f9`. Implements the four phases of the ReMarket growth playbook
(eBay + Temu research, December 2026). All database changes are **additive** — no existing
column, table or row is changed or removed.

## Deploy checklist

1. `npx prisma migrate deploy` — applies `20261220090000_growth_trust_release`.
2. `npx prisma generate` (runs on `npm install`).
3. Set the new environment variables below (all optional; features switch off safely without them).
4. Schedule the new cron routes (same `Authorization: Bearer $CRON_SECRET` as the existing crons).
5. After deploy: submit `https://remarket.com.ng/sitemap.xml` in Google Search Console and create a
   Google Merchant Center account for Nigeria (free listings).

### New environment variables

| Variable | Purpose | Default |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Canonical site URL for SEO (already used) | `https://remarket.com.ng` |
| `GOOGLE_SITE_VERIFICATION` | Search Console verification meta tag | off |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Google Analytics 4 (`G-XXXX`) | off |
| `AUTO_CONFIRM_DELIVERY_DAYS` | Days after delivery before an order completes automatically | `3` |
| `LATE_DELIVERY_CREDIT_ENABLED` | `true` to give ReMarket-funded late-delivery credit | off |
| `LATE_DELIVERY_CREDIT_NAIRA` | Credit amount | `500` |
| `DOJAH_APP_ID`, `DOJAH_SECRET_KEY` | Instant CAC verification (Dojah). Without them, CAC numbers are saved for manual review | off |
| `DOJAH_BASE_URL` | Sandbox/production base URL | `https://api.dojah.io` |

### New cron routes

| Route | Suggested schedule | Does |
| --- | --- | --- |
| `/api/cron/auto-confirm-delivery` | every 30 min | Completes delivered orders after the buyer window (no open dispute) and releases seller payouts |
| `/api/cron/growth-maintenance` | hourly | Expires offers and group-buy teams, recomputes seller levels, issues late-delivery credit |

## Phase 1 — Google visibility

| Change | Files |
| --- | --- |
| Product pages render on the server with full data (client refreshes only on retry) | `app/product/[id]/page.tsx`, `components/product/ProductDetailsClient.tsx`, new `lib/product-details.ts` (logic moved from the API route, unchanged) |
| Per-page `<title>`, description, canonical, Open Graph/Twitter image | product, seller, category, shop, search pages |
| Structured data: Product + Offer (NGN price, stock, condition), AggregateRating, Brand, item specifics, BreadcrumbList, Store, ItemList, Organization, WebSite search box | `components/seo/JsonLd.tsx`, pages above, `app/layout.tsx` |
| Readable URLs `/product/ladies-bag--<id>`, `/seller/<name>--<id>`; old id-only links 308-redirect | `lib/seo.ts`, link sites across the storefront |
| Category landing pages `/c/<category>` and `/c/<category>/<area>` (server-rendered, ranked, indexable only with ≥4 listings per area) | `app/c/**`, `lib/catalog.ts`, `lib/category-landing.ts`, `components/seo/CategoryLanding.tsx` |
| Header mega-menu and homepage categories link to `/c/...` | `components/layout/SiteHeader.tsx`, `app/page.tsx` |
| `sitemap.xml`, product sitemaps (10k per file), `robots.txt` (private pages blocked) | `app/sitemap.ts`, `app/product/sitemap.ts`, `app/robots.ts`, `lib/sitemap-data.ts` |
| Installable app manifest (PWA) | `app/manifest.ts` |
| Cloudinary images served as WebP/AVIF at the right width | `lib/image-url.ts`, `ProductCard`, product page |
| Shop/search wrappers for metadata (UI moved unchanged) | `app/shop/page.tsx` → `components/shop/ShopPageClient.tsx`; `app/search/page.tsx` → `components/search/SearchPageClient.tsx`; `app/seller/[id]/page.tsx` → `components/seller/SellerStorefrontClient.tsx` |

## Phase 2 — Trust and conversion

| Change | Files |
| --- | --- |
| Auto-confirm delivery after N days (sellers always get paid) | `lib/auto-confirm.ts`, `app/api/cron/auto-confirm-delivery` |
| Delivery confirmation logic moved to a shared library (unchanged), plus dispute hold | `lib/delivery-confirmation.ts`, `confirm-delivery/route.ts` |
| Buyer "Report a problem" (disputes) — holds payout until resolved; seller response; admin resolution with audit log | `lib/disputes.ts`, `app/api/orders/.../dispute`, `app/api/seller/disputes`, `app/api/admin/disputes`, `components/orders/DisputePanel.tsx`, `app/seller/disputes`, `app/admin/disputes` |
| Buyer Protection message on product page and category pages | `ProductDetailsClient.tsx`, `CategoryLanding.tsx` |
| CAC verification via Dojah (strong name match = instant Verified badge; weak match = admin review) | `lib/kyc.ts`, `app/api/seller/verification`, `app/seller/verification` |
| Item condition (incl. Tokunbo) + item specifics (Brand, Size…) with suggestions per category; shown on product page and in Google data | `lib/item-specifics*.ts`, `components/product/ItemSpecificsEditor.tsx`, seller product form + APIs |

## Phase 3 — Search ranking and discovery

| Change | Files |
| --- | --- |
| "Best Match" ranking: relevance + listing quality + stock + Bayesian rating + seller level + views/carts/orders + freshness | `lib/ranking.ts`, `app/api/search/route.ts`, `lib/catalog.ts` |
| Nigerian synonyms (okrika/thrift, tokunbo/foreign used, ankara…) | `lib/search-synonyms.ts` |
| Engagement tracking: views (beacon), search clicks, add-to-cart, paid orders | `lib/engagement.ts`, `app/api/engagement`, `components/product/useEngagement.ts`, cart + payment hooks |
| Seller levels (New / Standard / Trusted / Top Rated / Below standard) from 90-day on-time dispatch, cancellations, disputes | `lib/seller-performance.ts`, `components/seller/SellerLevelBadge.tsx` |
| Follow a store + new-listing notifications | `app/api/stores/[businessId]/follow`, `lib/store-followers.ts`, `components/seller/FollowStoreButton.tsx` |
| Recently viewed rail (device only) | `lib/recently-viewed.ts`, `components/storefront/RecentlyViewedRail.tsx` |
| "What buyers can't find" (zero-result searches) for sellers/admins | `lib/search-insights.ts`, `app/api/insights/unmet-searches`, seller Promotions page |

## Phase 4 — Growth loops

| Change | Files |
| --- | --- |
| Coupon engine (seller-funded vs ReMarket-funded), applied inside the checkout transaction, reserved/released/confirmed with the order | `lib/coupons.ts`, `app/api/checkout/route.ts`, `lib/checkout-expiry.ts`, `lib/paystack-payment-confirmation.ts` |
| Settlement deducts seller-funded discounts; 5% commission on the discounted amount | `lib/seller-settlement.ts` |
| Invoices show the discount line | `lib/invoices.ts`, `lib/invoice-pdf.ts`, `app/invoices/[invoiceId]` |
| Checkout discount-code field | `components/checkout/CouponField.tsx`, `app/checkout/page.tsx` |
| Seller store coupons | `app/api/seller/coupons`, `app/seller/promotions` |
| Make an offer / counter / accept → personal code | `lib/offers.ts`, `app/api/products/[id]/offers`, `app/api/offers/[offerId]`, `app/api/seller/offers`, `app/seller/offers`, `components/product/ProductBuyerActions.tsx` |
| Group buy ("buy together, pay less") with WhatsApp sharing | `lib/group-buy.ts`, `app/api/group-buy/**`, `app/api/products/[id]/group-buy`, `app/api/seller/group-buys` |
| Late-delivery credit (opt-in, ReMarket-funded) | `lib/late-delivery.ts`, `app/api/cron/growth-maintenance` |
| Bulk CSV upload and export (uses the normal add-product API row by row) | `app/seller/bulk-upload`, `lib/csv.ts` |

## Verified

- `tsc --noEmit`: clean.
- `next build --webpack`: succeeds (built with a local copy of Public Sans because the sandbox blocks Google Fonts; the committed `layout.tsx` still uses `next/font/google`).
- All 42 migrations replayed on Postgres (PGlite); Prisma schema vs database: 0 differences.
- Raw SQL (coupon reservation guard, unmet-search report) run against Postgres.
- 19 logic tests: coupon rules and fund split, offer scaling, ranking, slugs, JSON-LD escaping, item specifics, CAC matching, seller levels, CSV.
- Smoke test of the built app: `robots.txt`, `sitemap.xml`, `manifest.webmanifest`, `/shop` metadata, site JSON-LD.

## Not done / needs a decision

- **Product variants (size/colour with separate stock).** Touches cart, checkout, stock reservation and Shipbubble packaging; needs testing against the real database. Item specifics cover filtering and Google data meanwhile.
- **Automated refunds.** Disputes resolved for the buyer hold the seller payout; finance refunds in the Paystack dashboard (no refund API integration exists yet).
- **Daily check-in rewards / prize games.** Left out: the draft FCCPC Sales Promotion Regulations (Sept 2026) would require registering prize promotions.
- **Not tested against live data:** pages were never rendered with real products (no database access here). Test on a staging database before merging into `HomePage`.
- Existing lint rule `react-hooks/set-state-in-effect` fails across the codebase (pre-existing pattern); new seller/admin pages follow the same pattern.
