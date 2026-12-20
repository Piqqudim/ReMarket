"use client";

import type { ReactNode } from "react";

import SiteHeader from "@/components/layout/SiteHeader";
import MobileBottomNav from "@/components/layout/MobileBottomNav";
import SiteFooter from "@/components/layout/SiteFooter";
import HomeCartSidebar from "@/components/cart/HomeCartSideBar";
import Toaster from "@/components/storefront/Toaster";

type StorefrontShellProps = {
  children: ReactNode;
  /** "full" = link columns, "compact" = one-line sign-off, "none" = nothing. */
  footer?: "full" | "compact" | "none";
  /** Mount the slide-over cart (off on /cart and /checkout, which show the cart themselves). */
  cartDrawer?: boolean;
  /** Narrow reading width for account/forms screens. */
  width?: "wide" | "narrow" | "medium";
  /** Extra bottom padding for pages that pin an action bar above the tab bar. */
  stickyBar?: boolean;
  className?: string;
};

/**
 * One frame for every buyer-facing page so header, tab bar, toasts and cart
 * drawer behave identically everywhere (the homepage composes the same parts).
 */
export default function StorefrontShell({
  children,
  footer = "full",
  cartDrawer = true,
  width = "wide",
  stickyBar = false,
  className = "",
}: StorefrontShellProps) {
  return (
    <div className="rm-storefront rm2-page min-h-dvh">
      <SiteHeader searchMode="PRODUCTS" />
      <main
        id="main-content"
        className={`rm2-main ${stickyBar ? "rm2-main--stickybar" : ""} ${className}`}
      >
        <div className="rm-container">
          <div className={width === "narrow" ? "rm2-narrow" : width === "medium" ? "rm2-medium" : ""}>
            {children}
          </div>
          {footer !== "none" && <SiteFooter compact={footer === "compact"} />}
        </div>
      </main>
      <MobileBottomNav />
      {cartDrawer && <HomeCartSidebar />}
      <Toaster />
    </div>
  );
}
