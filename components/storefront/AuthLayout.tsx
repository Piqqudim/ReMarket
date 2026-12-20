import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, ShieldCheck, ShoppingBag, Truck } from "lucide-react";

/**
 * Focused frame for sign-in / sign-up: brand bar, a warm brand panel on
 * desktop, and a single card. No tab bar or search, so nothing competes with
 * the form on small screens.
 */
export default function AuthLayout({
  children,
  asideTitle = "Shop from businesses around you.",
  asideBody = "Discover products from verified local sellers, pay securely and track every order in one place.",
}: {
  children: ReactNode;
  asideTitle?: string;
  asideBody?: string;
}) {
  return (
    <div className="rm-storefront rm2-page min-h-dvh">
      <header className="rm2-header">
        <div className="rm-container flex min-h-[60px] items-center justify-between gap-4">
          <Link href="/" aria-label="ReMarket home" className="rm-brand rm2-brand text-coral-dark">
            <span className="rm-brand-mark">
              <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="rm2-brand-text">
              <span className="truncate">ReMarket</span>
              <span className="rm2-brand-tag">Find it nearby</span>
            </span>
          </Link>
          <Link href="/" className="rm2-btn rm2-btn-quiet rm2-btn-sm">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Home
          </Link>
        </div>
      </header>

      <main id="main-content" className="rm-container py-6 sm:py-10">
        <div className="rm2-auth">
          <aside className="rm2-auth-aside" aria-hidden="true">
            <h2>{asideTitle}</h2>
            <p>{asideBody}</p>
            <ul>
              <li><BadgeCheck /> Verified sellers</li>
              <li><ShieldCheck /> Secure Paystack checkout</li>
              <li><Truck /> Courier delivery across Nigeria</li>
            </ul>
          </aside>
          <div className="min-w-0">{children}</div>
        </div>
      </main>
    </div>
  );
}
