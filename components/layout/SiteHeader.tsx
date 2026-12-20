"use client";

import { categoryPath, slugify } from "@/lib/seo";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "@/lib/client-auth";
import { getSession } from "next-auth/react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Heart,
  LayoutGrid,
  Menu,
  Tag,
  Loader2,
  LogOut,
  LockKeyhole,
  MapPin,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  UserCircle,
  Wallet,
} from "lucide-react";

import NotificationBell from "@/components/NotificationBell";
import { requestCartDrawer } from "@/components/storefront/product-model";

type AccountRole = "ADMIN" | "BUYER" | "SELLER";
type DiscoveryMode = "ALL" | "PRODUCTS" | "SERVICES";
type SiteHeaderProps = { searchMode?: DiscoveryMode };

type HeaderAccount = {
  id: string | null;
  name: string | null;
  email: string | null;
  role: AccountRole | null;
};

type HeaderCategory = {
  id: string;
  name: string;
  iconKey?: string;
  imageUrl?: string | null;
  parentId?: string | null;
  sortOrder?: number;
  children: HeaderCategory[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAccountRole(value: unknown): AccountRole | null {
  return value === "ADMIN" || value === "BUYER" || value === "SELLER"
    ? value
    : null;
}

function parseCartCount(value: unknown): number {
  if (!isRecord(value)) return 0;
  const count = value.itemCount;
  return typeof count === "number" && Number.isFinite(count)
    ? Math.max(0, Math.floor(count))
    : 0;
}

function parseHeaderCategory(value: unknown): HeaderCategory | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }

  const children = Array.isArray(value.children)
    ? value.children
        .map(parseHeaderCategory)
        .filter((item): item is HeaderCategory => item !== null)
    : [];

  return {
    id: value.id,
    name: value.name,
    iconKey: typeof value.iconKey === "string" ? value.iconKey : undefined,
    imageUrl: typeof value.imageUrl === "string" ? value.imageUrl : null,
    parentId: typeof value.parentId === "string" ? value.parentId : null,
    sortOrder: typeof value.sortOrder === "number" ? value.sortOrder : 0,
    children,
  };
}

function sortCategoryTree(categories: HeaderCategory[]): HeaderCategory[] {
  return [...categories]
    .sort((a, b) => {
      const difference = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      return difference || a.name.localeCompare(b.name);
    })
    .map((category) => ({
      ...category,
      children: sortCategoryTree(category.children),
    }));
}

function buildCategoryTree(payload: unknown): HeaderCategory[] {
  if (!isRecord(payload)) return [];

  if (Array.isArray(payload.navigationCategories)) {
    const nested = payload.navigationCategories
      .map(parseHeaderCategory)
      .filter((item): item is HeaderCategory => item !== null);

    if (nested.length > 0) return sortCategoryTree(nested);
  }

  if (!Array.isArray(payload.categories)) return [];

  const flat = payload.categories
    .map(parseHeaderCategory)
    .filter((item): item is HeaderCategory => item !== null);

  const byId = new Map<string, HeaderCategory>(
    flat.map((category) => [category.id, { ...category, children: [] }]),
  );
  const roots: HeaderCategory[] = [];

  for (const source of flat) {
    const current = byId.get(source.id);
    if (!current) continue;

    const parent = current.parentId ? byId.get(current.parentId) : undefined;
    if (parent && parent.id !== current.id) {
      parent.children.push(current);
    } else {
      roots.push(current);
    }
  }

  return sortCategoryTree(roots.length > 0 ? roots : flat);
}

function categorySearchHref(category: HeaderCategory): string {
  // Crawlable, server-rendered category landing page (see app/c/[category]).
  return categoryPath(slugify(category.name) || category.id);
}

export default function SiteHeader(_props: SiteHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [searchQuery, setSearchQuery] = useState("");
  const [account, setAccount] = useState<HeaderAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountMenuError, setAccountMenuError] = useState("");
  const [cartCount, setCartCount] = useState(0);
  const [categories, setCategories] = useState<HeaderCategory[]>([]);
  const [openCategoryId, setOpenCategoryId] = useState<string | null>(null);
  const [mobileCategoryId, setMobileCategoryId] = useState<string | null>(null);
  const [megaOpen, setMegaOpen] = useState(false);
  const [megaRootId, setMegaRootId] = useState<string | null>(null);
  const [searchCategoryId, setSearchCategoryId] = useState("");
  const [compact, setCompact] = useState(false);

  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const requestVersionRef = useRef(0);
  const headerRef = useRef<HTMLElement | null>(null);

  /*
   * Publish the header's visible height as --rm2-sticky-top so page-level
   * sticky bars (filters, store tabs, buy boxes) dock right underneath it,
   * including when the mobile logo row tucks away on scroll.
   */
  useEffect(() => {
    const node = headerRef.current;
    if (!node) return;
    const root = document.documentElement;
    const update = () => {
      const tucked = compact && window.matchMedia("(max-width: 1023px)").matches;
      const topRow = parseFloat(getComputedStyle(node).getPropertyValue("--rm2-top-row")) || 60;
      const visible = Math.max(0, node.offsetHeight - (tucked ? topRow : 0));
      root.style.setProperty("--rm2-sticky-top", `${visible}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [compact]);

  useEffect(() => {
    let cancelled = false;

    async function refreshAccount() {
      const requestVersion = ++requestVersionRef.current;
      try {
        const session = await getSession();
        if (cancelled || requestVersion !== requestVersionRef.current) return;

        const rawUser = session?.user as
          | { id?: unknown; name?: unknown; email?: unknown; role?: unknown }
          | undefined;

        if (!rawUser) {
          setAccount(null);
          setSessionError(false);
          return;
        }

        setAccount({
          id: typeof rawUser.id === "string" ? rawUser.id : null,
          name: typeof rawUser.name === "string" ? rawUser.name : null,
          email: typeof rawUser.email === "string" ? rawUser.email : null,
          role: parseAccountRole(rawUser.role),
        });
        setSessionError(false);
      } catch (error) {
        console.error("Header session error:", error);
        if (!cancelled) setSessionError(true);
      } finally {
        if (!cancelled && requestVersion === requestVersionRef.current) {
          setAccountLoading(false);
        }
      }
    }

    const handleWindowFocus = () => void refreshAccount();
    void refreshAccount();
    window.addEventListener("focus", handleWindowFocus);

    return () => {
      cancelled = true;
      requestVersionRef.current += 1;
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadCategories() {
      try {
        const response = await fetch(
          "/api/categories?type=product&includeEmpty=true",
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
            signal: controller.signal,
          },
        );

        if (!response.ok) {
          throw new Error(`Category request failed (${response.status}).`);
        }

        const data: unknown = await response.json();
        if (!controller.signal.aborted) setCategories(buildCategoryTree(data));
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        console.error("Header category navigation error:", error);
      }
    }

    void loadCategories();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (account?.role !== "BUYER") {
      setCartCount(0);
      return;
    }

    let cancelled = false;

    async function refreshCartCount() {
      try {
        const response = await fetch("/api/cart", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
        });

        if (response.status === 401 || response.status === 403) {
          if (!cancelled) setCartCount(0);
          return;
        }
        if (!response.ok) throw new Error(`Cart request failed (${response.status}).`);

        const data: unknown = await response.json();
        if (!cancelled) setCartCount(parseCartCount(data));
      } catch (error) {
        console.error("Header cart count error:", error);
      }
    }

    const handleCartChanged = () => void refreshCartCount();
    window.addEventListener("remarket-cart-changed", handleCartChanged);
    window.addEventListener("focus", handleCartChanged);
    void refreshCartCount();

    return () => {
      cancelled = true;
      window.removeEventListener("remarket-cart-changed", handleCartChanged);
      window.removeEventListener("focus", handleCartChanged);
    };
  }, [account?.role]);

  useEffect(() => {
    if (!accountMenuOpen) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        accountMenuRef.current &&
        !accountMenuRef.current.contains(target)
      ) {
        setAccountMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setAccountMenuOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    setAccountMenuOpen(false);
    setAccountMenuError("");
    setOpenCategoryId(null);
    setMobileCategoryId(null);
    setMegaOpen(false);
  }, [pathname]);

  // Mobile: tuck the logo row away while scrolling down so search + category
  // chips stay in reach without eating the small screen. rAF-throttled and
  // passive so it never blocks scrolling.
  useEffect(() => {
    let lastY = window.scrollY;
    let ticking = false;

    function update() {
      ticking = false;
      const y = window.scrollY;
      const delta = y - lastY;
      if (y < 120) setCompact(false);
      else if (delta > 8) setCompact(true);
      else if (delta < -8) setCompact(false);
      if (Math.abs(delta) > 8) lastY = y;
    }

    function onScroll() {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function closeAccountMenu() {
    setAccountMenuOpen(false);
    setAccountMenuError("");
  }

  function closeCategoryMenus() {
    setOpenCategoryId(null);
    setMobileCategoryId(null);
    setMegaOpen(false);
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;

    const params = new URLSearchParams({ q: query, type: "product" });
    const scoped = categories.find((category) => category.id === searchCategoryId);
    if (scoped) {
      params.set("categoryId", scoped.id);
      params.set("category", scoped.name);
    }
    closeAccountMenu();
    closeCategoryMenus();
    router.push(`/search?${params.toString()}`);
  }

  function renderSearchForm(variant: "desktop" | "mobile") {
    return (
      <form onSubmit={handleSearch} role="search" className="rm2-search" data-variant={variant}>
        {variant === "desktop" && categories.length > 0 && (
          <label className="rm2-search-scope">
            <span className="sr-only">Search in category</span>
            <select
              value={searchCategoryId}
              onChange={(event) => setSearchCategoryId(event.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </label>
        )}
        <Search className="rm2-search-icon" aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder={variant === "desktop" ? "Search products, local shops and deals in Nigeria…" : "Search products nearby…"}
          aria-label="Search products"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={100}
        />
        <button type="submit" aria-label="Search" disabled={!searchQuery.trim()}>
          <Search className="h-[18px] w-[18px]" aria-hidden="true" />
          <span className="rm2-search-label">Search</span>
        </button>
      </form>
    );
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setAccountMenuError("");

    try {
      await signOut({ redirect: false, callbackUrl: "/" });
      setAccount(null);
      setSessionError(false);
      setAccountMenuOpen(false);
      router.replace("/");
      router.refresh();
    } catch (error) {
      console.error("Logout failed:", error);
      setAccountMenuError("We couldn't log you out. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }

  const megaRoot =
    categories.find((category) => category.id === megaRootId) ??
    categories.find((category) => category.children.length > 0) ??
    categories[0] ??
    null;
  const activeCategory = categories.find((category) => category.id === openCategoryId);
  const barCategories = categories.slice(0, 7);
  const firstName = account?.name?.trim().split(/\s+/)[0] ?? null;
  const sellHref =
    account?.role === "SELLER" ? "/seller" : account?.role === "BUYER" ? "/profile#seller-onboarding" : "/seller/signup";

  function handleCartClick(event: MouseEvent<HTMLAnchorElement>) {
    if (requestCartDrawer()) event.preventDefault();
  }

  const accountMenuContent = (
    <div
      role="group"
      aria-label="Account options"
      className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[var(--rm-shadow-popover)]"
    >
      {accountLoading ? (
        <div role="status" className="flex items-center gap-2 p-4 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin text-coral" aria-hidden="true" />
          Checking your account...
        </div>
      ) : account ? (
        <>
          <div className="border-b border-border bg-page p-4">
            <p className="truncate text-sm font-bold text-ink">
              {account.name || account.email || "My account"}
            </p>
            {account.name && account.email && (
              <p className="mt-0.5 truncate text-xs text-muted">{account.email}</p>
            )}
            <span className="mt-2 inline-flex rounded-full bg-coral-light px-2.5 py-1 text-[10px] font-bold text-coral-dark">
              {account.role === "ADMIN"
                ? "Administrator"
                : account.role === "SELLER"
                  ? "Seller account"
                  : account.role === "BUYER"
                    ? "Buyer account"
                    : "Account"}
            </span>
            {account.role === null && (
              <p className="mt-2 text-[11px] leading-4 text-muted">
                Your account role could not be identified.
              </p>
            )}
          </div>

          {account.role === "ADMIN" ? (
            <Link href="/admin" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm font-semibold text-ink transition hover:bg-page hover:text-coral-dark">
              <Store className="h-4 w-4 text-coral" aria-hidden="true" />
              Admin dashboard
            </Link>
          ) : account.role === "SELLER" ? (
            <>
              <Link href="/seller" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm font-semibold text-ink transition hover:bg-page hover:text-coral-dark">
                <Store className="h-4 w-4 text-coral" aria-hidden="true" />
                Seller dashboard
              </Link>
              <Link href="/seller/profile" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm text-ink transition hover:bg-page hover:text-coral-dark">
                <UserCircle className="h-4 w-4 text-muted" aria-hidden="true" />
                Seller profile
              </Link>
              <Link href="/seller/payout-settings" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm text-ink transition hover:bg-page hover:text-coral-dark">
                <Wallet className="h-4 w-4 text-muted" aria-hidden="true" />
                Payments & payouts
              </Link>
            </>
          ) : (
            <Link href="/profile" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm font-semibold text-ink transition hover:bg-page hover:text-coral-dark">
              <UserCircle className="h-4 w-4 text-coral" aria-hidden="true" />
              My profile
            </Link>
          )}


          {account.role !== "ADMIN" && (
            <Link href="/settings/security" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm text-ink transition hover:bg-page hover:text-coral-dark">
              <LockKeyhole className="h-4 w-4 text-muted" aria-hidden="true" />
              Password & security
            </Link>
          )}

          {account.role === "BUYER" && (
            <div className="border-t border-border p-3">
              <Link href="/profile#seller-onboarding" onClick={closeAccountMenu} className="flex items-center justify-between gap-3 rounded-xl bg-cream-deep p-3 transition hover:bg-coral-light">
                <span>
                  <span className="block text-xs font-bold text-coral-dark">Sell on ReMarket</span>
                  <span className="mt-1 block text-[11px] text-muted">Start listing your products.</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-coral-dark" aria-hidden="true" />
              </Link>
            </div>
          )}

          <div className="border-t border-border p-2">
            <button type="button" disabled={loggingOut} onClick={() => void handleLogout()} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold text-coral-dark transition hover:bg-cream-deep disabled:cursor-not-allowed disabled:opacity-60">
              {loggingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
              {loggingOut ? "Logging out..." : "Log out"}
            </button>
            {accountMenuError && (
              <p role="alert" className="px-3 pb-2 text-xs leading-5 text-red-600">{accountMenuError}</p>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="border-b border-border bg-page p-4">
            <p className="text-sm font-bold text-ink">Welcome to ReMarket</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              Sign in to access your account and saved products.
            </p>
            {sessionError && (
              <p role="alert" className="mt-2 text-[11px] leading-4 text-coral-dark">
                We could not verify your session. Refresh the page if you have already signed in.
              </p>
            )}
          </div>
          <Link href="/buyer/login" onClick={closeAccountMenu} className="flex items-center gap-3 px-4 py-3 text-sm font-semibold text-ink transition hover:bg-page">
            <UserCircle className="h-4 w-4 text-coral" aria-hidden="true" />
            Sign in
          </Link>
          <div className="border-t border-border p-3">
            <Link href="/buyer/signup" onClick={closeAccountMenu} className="flex min-h-10 items-center justify-center rounded-xl bg-coral-dark px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#842513]">
              Create an account
            </Link>
            <Link href="/seller/signup" onClick={closeAccountMenu} className="mt-2 flex min-h-10 items-center justify-center rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-coral-dark transition hover:bg-cream">
              Register as a seller
            </Link>
          </div>
        </>
      )}
    </div>
  );

  return (
    <header ref={headerRef} className="rm2-header" data-compact={compact}>
      {/* ---------- Row 1: brand · location · search · actions ---------- */}
      <div className="rm2-header-top">
        <div className="rm-container rm2-header-row">
          <Link href="/" aria-label="ReMarket home" className="rm-brand rm2-brand text-coral-dark">
            <span className="rm-brand-mark">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="rm2-brand-text">
              <span className="truncate">ReMarket</span>
              <span className="rm2-brand-tag">Find it nearby</span>
            </span>
          </Link>

          <Link href="/near-me" className="rm2-location" aria-label="Shop from sellers near you">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span className="min-w-0">
              <span className="rm2-location-kicker">Shop near</span>
              <span className="rm2-location-value">Your area</span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          </Link>

          <div className="rm2-search-slot">{renderSearchForm("desktop")}</div>

          <div className="rm2-actions">
            <div ref={accountMenuRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuError("");
                  setAccountMenuOpen((open) => !open);
                }}
                aria-label="Open account menu"
                aria-expanded={accountMenuOpen}
                aria-controls="site-header-account-menu"
                className="rm2-action rm2-account"
                data-active={Boolean(account) || undefined}
              >
                {account?.role === "SELLER" ? (
                  <Store className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <UserCircle className="h-[22px] w-[22px]" aria-hidden="true" />
                )}
                <span className="rm2-account-text">
                  <span className="rm2-account-kicker">
                    {account ? `Hello, ${firstName ?? "there"}` : "Hello, sign in"}
                  </span>
                  <span className="rm2-account-value">
                    Account <ChevronDown className="inline h-3 w-3" aria-hidden="true" />
                  </span>
                </span>
              </button>
              <div
                id="site-header-account-menu"
                hidden={!accountMenuOpen}
                className="rm2-popover absolute right-0 top-full z-[90] mt-2 w-72 max-w-[calc(100vw-2rem)]"
              >
                {accountMenuOpen ? accountMenuContent : null}
              </div>
            </div>

            <Link href="/saved" aria-label="Saved products" title="Saved" className="rm2-action rm2-hide-sm">
              <Heart className="h-5 w-5" aria-hidden="true" />
            </Link>

            <NotificationBell />

            <Link
              href="/cart"
              onClick={handleCartClick}
              aria-label={`Shopping cart, ${cartCount} ${cartCount === 1 ? "item" : "items"}`}
              title="Cart"
              className="rm2-action relative"
            >
              <ShoppingCart className="h-[21px] w-[21px]" aria-hidden="true" />
              {cartCount > 0 && (
                <span key={cartCount} className="rm2-count-badge">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>
      </div>

      {/* ---------- Mobile search row ---------- */}
      <div className="rm2-mobile-search lg:hidden">
        <div className="rm-container">{renderSearchForm("mobile")}</div>
      </div>

      {/* ---------- Desktop category bar + mega-menus ---------- */}
      <div className="relative hidden border-t border-[#F0F1F3] bg-white lg:block">
        <nav
          aria-label="Product categories"
          className="rm-container relative"
          onMouseLeave={() => {
            setOpenCategoryId(null);
            setMegaOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setOpenCategoryId(null);
              setMegaOpen(false);
            }
          }}
        >
          <div className="rm2-catbar">
            <button
              type="button"
              className="rm2-catbar-all"
              aria-expanded={megaOpen}
              aria-controls="rm2-mega"
              onClick={() => {
                setOpenCategoryId(null);
                setMegaOpen((open) => !open);
              }}
              onMouseEnter={() => {
                setOpenCategoryId(null);
                setMegaOpen(true);
              }}
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
              All Categories
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${megaOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            <span className="rm2-catbar-divider" aria-hidden="true" />

            <Link href="/near-me" onClick={closeCategoryMenus} className="rm2-catbar-link rm2-catbar-hot" onMouseEnter={() => { setMegaOpen(false); setOpenCategoryId(null); }}>
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Nearby deals
            </Link>
            <Link href="/shop" onClick={closeCategoryMenus} className="rm2-catbar-link" aria-current={pathname === "/shop" ? "page" : undefined} onMouseEnter={() => { setMegaOpen(false); setOpenCategoryId(null); }}>
              <Tag className="h-3.5 w-3.5" aria-hidden="true" /> All products
            </Link>

            <div className="rm2-catbar-scroll">
              {barCategories.map((category) => {
                const hasChildren = category.children.length > 0;
                const isOpen = openCategoryId === category.id;
                return (
                  <div
                    key={category.id}
                    className="flex shrink-0 items-center"
                    onMouseEnter={() => {
                      setMegaOpen(false);
                      setOpenCategoryId(hasChildren ? category.id : null);
                    }}
                  >
                    <Link
                      href={categorySearchHref(category)}
                      onClick={closeCategoryMenus}
                      className="rm2-catbar-link"
                      data-open={isOpen || undefined}
                    >
                      {category.name}
                    </Link>
                    {hasChildren && (
                      <button
                        type="button"
                        aria-label={`Open ${category.name} subcategories`}
                        aria-expanded={isOpen}
                        onClick={() => setOpenCategoryId((current) => (current === category.id ? null : category.id))}
                        className="rm2-catbar-caret"
                      >
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <Link href={sellHref} className="rm2-catbar-sell">
              <Store className="h-3.5 w-3.5" aria-hidden="true" /> Sell on ReMarket
            </Link>
          </div>

          {/* All-categories two-pane mega menu */}
          {megaOpen && categories.length > 0 && (
            <div id="rm2-mega" className="rm2-mega">
              <div className="rm2-mega-panel">
                <ul className="rm2-mega-roots" role="list">
                  {categories.map((category) => (
                    <li key={category.id}>
                      <Link
                        href={categorySearchHref(category)}
                        onClick={closeCategoryMenus}
                        onMouseEnter={() => setMegaRootId(category.id)}
                        onFocus={() => setMegaRootId(category.id)}
                        className="rm2-mega-root"
                        data-active={megaRoot?.id === category.id || undefined}
                      >
                        <span className="truncate">{category.name}</span>
                        {category.children.length > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      </Link>
                    </li>
                  ))}
                </ul>

                {megaRoot && (
                  <div className="rm2-mega-body">
                    <div className="flex items-end justify-between gap-4 border-b border-[#F0F1F3] pb-3">
                      <div>
                        <p className="rm2-eyebrow">Browse</p>
                        <h3 className="text-lg font-extrabold tracking-tight text-[#111827]">{megaRoot.name}</h3>
                      </div>
                      <Link href={categorySearchHref(megaRoot)} onClick={closeCategoryMenus} className="rm2-pill-link">
                        Shop all {megaRoot.name} <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                    {megaRoot.children.length > 0 ? (
                      <div className="rm2-mega-grid">
                        {megaRoot.children.map((child) => (
                          <Link key={child.id} href={categorySearchHref(child)} onClick={closeCategoryMenus} className="rm2-mega-child">
                            {child.imageUrl ? (
                              <img src={child.imageUrl} alt="" loading="lazy" />
                            ) : (
                              <span className="rm2-mega-child-icon"><LayoutGrid className="h-4 w-4" aria-hidden="true" /></span>
                            )}
                            <span className="min-w-0 truncate">{child.name}</span>
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <p className="pt-4 text-sm text-[#667085]">Everything in {megaRoot.name}, from sellers around you.</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Single-category dropdown */}
          {activeCategory && !megaOpen && (
            <div className="rm2-mega" onMouseEnter={() => setOpenCategoryId(activeCategory.id)}>
              <div className="rm2-mega-panel rm2-mega-panel--single">
                <div className="rm2-mega-body">
                  <div className="flex items-end justify-between gap-4 border-b border-[#F0F1F3] pb-3">
                    <div>
                      <p className="rm2-eyebrow">Explore</p>
                      <h3 className="text-lg font-extrabold tracking-tight text-[#111827]">{activeCategory.name}</h3>
                    </div>
                    <Link href={categorySearchHref(activeCategory)} onClick={closeCategoryMenus} className="rm2-pill-link">
                      View all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                  <div className="rm2-mega-grid">
                    {activeCategory.children.map((child) => (
                      <Link key={child.id} href={categorySearchHref(child)} onClick={closeCategoryMenus} className="rm2-mega-child">
                        {child.imageUrl ? (
                          <img src={child.imageUrl} alt="" loading="lazy" />
                        ) : (
                          <span className="rm2-mega-child-icon"><LayoutGrid className="h-4 w-4" aria-hidden="true" /></span>
                        )}
                        <span className="min-w-0 truncate">{child.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </nav>
      </div>

      {/* ---------- Mobile category chips ---------- */}
      <div className="rm2-chipbar lg:hidden">
        <nav aria-label="Shop categories" className="rm2-chips">
          <Link href="/shop" onClick={closeCategoryMenus} className="rm2-chip" data-active={pathname === "/shop" || undefined}>
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> All
          </Link>
          <Link href="/near-me" onClick={closeCategoryMenus} className="rm2-chip rm2-chip-hot">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Nearby
          </Link>
          {categories.map((category) => {
            const hasChildren = category.children.length > 0;
            const isExpanded = mobileCategoryId === category.id;
            return hasChildren ? (
              <button
                key={category.id}
                type="button"
                aria-expanded={isExpanded}
                aria-controls={`mobile-category-${category.id}`}
                onClick={() => setMobileCategoryId((current) => (current === category.id ? null : category.id))}
                className="rm2-chip"
                data-active={isExpanded || undefined}
              >
                {category.name}
                <ChevronDown className={`h-3 w-3 transition-transform ${isExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
            ) : (
              <Link key={category.id} href={categorySearchHref(category)} onClick={closeCategoryMenus} className="rm2-chip">
                {category.name}
              </Link>
            );
          })}
        </nav>

        {categories.map((category) =>
          mobileCategoryId === category.id ? (
            <section id={`mobile-category-${category.id}`} key={category.id} aria-label={`${category.name} subcategories`} className="rm2-subsheet">
              <div className="rm-container">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h3 className="truncate text-sm font-extrabold text-[#111827]">{category.name}</h3>
                  <Link href={categorySearchHref(category)} onClick={closeCategoryMenus} className="shrink-0 text-xs font-bold text-[#FF5A36]">
                    View all
                  </Link>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {category.children.map((child) => (
                    <Link key={child.id} href={categorySearchHref(child)} onClick={closeCategoryMenus} className="rm2-subsheet-item">
                      {child.imageUrl ? (
                        <img src={child.imageUrl} alt="" loading="lazy" />
                      ) : (
                        <span className="rm2-mega-child-icon"><LayoutGrid className="h-4 w-4" aria-hidden="true" /></span>
                      )}
                      <span className="line-clamp-2">{child.name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          ) : null,
        )}
      </div>
    </header>
  );
}
