"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getSession } from "next-auth/react";
import { Home, LayoutGrid, MapPin, ShoppingCart, UserCircle } from "lucide-react";

import { CART_CHANGED_EVENT, requestCartDrawer } from "@/components/storefront/product-model";

type AccountRole = "ADMIN" | "BUYER" | "SELLER";

function parseAccountRole(value: unknown): AccountRole | null {
  return value === "ADMIN" || value === "BUYER" || value === "SELLER" ? value : null;
}

/* The public tab bar is hidden inside seller/admin workspaces and auth screens. */
/* Seller workspace routes. Anything else under /seller/<id> is a public storefront and keeps the tab bar. */
const SELLER_WORKSPACE_SEGMENTS = new Set([
  "login", "signup", "orders", "insights", "claims", "payout-settings", "product-slots",
  "profile", "reviews", "sales-documents",
]);

function shouldHidePublicNavigation(pathname: string): boolean {
  // Product pages show their own buy bar in the same thumb zone.
  const hiddenPrefixes = ["/admin", "/buyer/login", "/buyer/signup", "/checkout", "/product"];
  if (hiddenPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return true;
  if (pathname === "/seller") return true;
  if (pathname.startsWith("/seller/")) {
    const segment = pathname.split("/")[2] ?? "";
    return SELLER_WORKSPACE_SEGMENTS.has(segment);
  }
  return false;
}

function startsWithAny(pathname: string, prefixes: string[]) {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export default function MobileBottomNav() {
  const pathname = usePathname();
  const [accountRole, setAccountRole] = useState<AccountRole | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  const requestVersionRef = useRef(0);

  /* ---------------- Session ---------------- */
  useEffect(() => {
    let cancelled = false;

    async function loadAccount() {
      const requestVersion = ++requestVersionRef.current;
      try {
        const session = await getSession();
        if (cancelled || requestVersion !== requestVersionRef.current) return;
        const rawUser = session?.user as { role?: unknown } | undefined;
        setIsAuthenticated(Boolean(rawUser));
        setAccountRole(rawUser ? parseAccountRole(rawUser.role) : null);
      } catch (error) {
        if (cancelled || requestVersion !== requestVersionRef.current) return;
        console.error("Mobile navigation session error:", error);
        setIsAuthenticated(false);
        setAccountRole(null);
      }
    }

    const onFocus = () => void loadAccount();
    void loadAccount();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      requestVersionRef.current += 1;
      window.removeEventListener("focus", onFocus);
    };
  }, [pathname]);

  /* ---------------- Cart badge (buyers only) ---------------- */
  useEffect(() => {
    if (accountRole !== "BUYER") return;

    let cancelled = false;
    async function refresh() {
      try {
        const response = await fetch("/api/cart", {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return;
        const data: unknown = await response.json();
        const count =
          typeof data === "object" && data !== null && typeof (data as { itemCount?: unknown }).itemCount === "number"
            ? Math.max(0, Math.floor((data as { itemCount: number }).itemCount))
            : 0;
        if (!cancelled) setCartCount(count);
      } catch {
        /* the badge is decorative; ignore network errors */
      }
    }

    const onChange = () => void refresh();
    void refresh();
    window.addEventListener(CART_CHANGED_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(CART_CHANGED_EVENT, onChange);
    };
  }, [accountRole]);

  if (shouldHidePublicNavigation(pathname)) return null;

  const accountHref = !isAuthenticated
    ? "/buyer/login"
    : accountRole === "ADMIN"
      ? "/admin"
      : accountRole === "SELLER"
        ? "/seller"
        : "/profile";

  const items = [
    { label: "Home", href: "/", active: pathname === "/", icon: Home },
    {
      label: "Categories",
      href: "/shop",
      active: startsWithAny(pathname, ["/shop", "/search", "/product"]),
      icon: LayoutGrid,
    },
    { label: "Nearby", href: "/near-me", active: startsWithAny(pathname, ["/near-me"]), icon: MapPin },
    { label: "Cart", href: "/cart", active: startsWithAny(pathname, ["/cart"]), icon: ShoppingCart, badge: accountRole === "BUYER" ? cartCount : 0 },
    {
      label: "Account",
      href: accountHref,
      active: startsWithAny(pathname, ["/profile", "/saved", "/account", "/orders", "/settings"]),
      icon: UserCircle,
    },
  ];

  function handleCart(event: MouseEvent<HTMLAnchorElement>) {
    if (requestCartDrawer()) event.preventDefault();
  }

  return (
    <nav aria-label="Mobile navigation" className="rm2-tabbar lg:hidden">
      <div className="rm2-tabbar-inner">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              onClick={item.label === "Cart" ? handleCart : undefined}
              aria-current={item.active ? "page" : undefined}
              className="rm2-tab"
            >
              <span className="rm2-tab-icon">
                <Icon aria-hidden="true" strokeWidth={item.active ? 2.4 : 1.9} />
                {item.badge ? (
                  <span className="rm2-tab-badge" key={item.badge}>
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
              </span>
              <span className="rm2-tab-label">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
