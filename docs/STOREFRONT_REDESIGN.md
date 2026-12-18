# Storefront redesign (rm2)

Branch: `redesign/storefront-ui` (based on `HomePage`).
Scope: buyer-facing UI only. No API, Prisma schema, auth or checkout logic changed. Logo and white/orange brand kept.

## What changed
| Area | File | Summary |
|---|---|---|
| Product card | `components/storefront/ProductCard.tsx` | Compact Temu-style card: square image with fade-in + shimmer, -% badge, save heart (uses existing `lib/saved`), round quick-add (+) instead of a full-width button, price → title → verified/area/rating row, "Only N left" / "Sold out" states. Also exports `ProductGrid`, `ProductRail`, `ProductCardSkeleton`. |
| Grid density | `app/globals.css` (`.rm2-grid`) | 3 per row on phones → 4 → 5 → 6 → **7 per row ≥1280px**. |
| Motion | `useScrollFocus.ts` + CSS | Desktop: lift + image zoom on hover. Touch: cards that pause in the middle of the screen lift slightly (one shared IntersectionObserver). Respects reduced-motion. Transform/opacity only — no layout shift. |
| Feedback | `components/storefront/Toaster.tsx` | Lightweight toasts ("Added to cart · View cart", "Sign in") instead of inline text that broke dense grids. |
| Data | `components/storefront/product-model.ts` | Shared parsing + cart rules (moved out of `app/page.tsx`) so `/shop` and `/search` can reuse the card next. |
| Header | `components/layout/SiteHeader.tsx` | eBay-style: logo + "Find it nearby", "Shop near" pill, pill search with category scope, account / saved / notifications / cart. Second row: **All Categories** two-pane mega-menu, Nearby deals, category dropdowns, "Sell on ReMarket". Mobile: search row + scrollable chips with sub-category sheet; logo row tucks away while scrolling down. |
| Bottom nav | `components/layout/MobileBottomNav.tsx` | 5 tabs: Home, Categories, Nearby, Cart (live badge, opens drawer), Account. Hidden on checkout. |
| Cart | `components/cart/HomeCartSideBar.tsx` | No longer a permanent 300px column. Floating total pill (desktop) + slide-over drawer on every screen size, Esc/backdrop to close, scroll lock. Same cart API calls. |
| Homepage | `app/page.tsx` | Hero (campaign carousel if any are active, otherwise a mosaic of real listings), category rail, "Top deals near you" rail (only shown when ≥3 discounted items exist), admin homepage sections, infinite "Just for you" feed (28 per page, prefetches early, retry on failure, capped at 12 pages), seller CTA, footer, back-to-top. |

## Next steps
1. Swap `/shop` and `/search` card markup to `ProductCard` / `ProductGrid` for a consistent catalogue.
2. Hook the header "Shop near" pill to the saved area from `/near-me` once that's stored client-side.
3. Consider `next/image` with a Cloudinary loader for automatic resizing on slow networks.
