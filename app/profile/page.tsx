
"use client";

import {
  useEffect,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut } from "@/lib/client-auth";
import { useSession } from "next-auth/react";
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  Gift,
  Heart,
  Loader2,
  LogOut,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
} from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";

type ProfileSessionUser = {
  id?: string;
  name?: string | null;
  email?: string | null;
  role?: string;
};

type ApiResponse = {
  error?: unknown;
  message?: unknown;
  role?: unknown;
  alreadySeller?: unknown;
};

function errorMessage(
  value: unknown,
  fallback: string,
): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof value.error === "string" &&
    value.error.trim()
  ) {
    return value.error;
  }

  return fallback;
}

function MenuItem({ href, icon, title, description }: { href: string; icon: ReactNode; title: string; description?: string }) {
  return (
    <Link href={href} className="rm2-menu-item">
      <span className="rm2-menu-icon">{icon}</span>
      <span className="rm2-menu-label">
        <strong>{title}</strong>
        {description && <span>{description}</span>}
      </span>
      <ChevronRight className="rm2-menu-chevron" aria-hidden="true" />
    </Link>
  );
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "RM";
  return words.length === 1 ? words[0].slice(0, 2).toUpperCase() : `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

/* -------------------------------------------------------------------------- */
/* BUYER PROFILE PAGE                                                         */
/* -------------------------------------------------------------------------- */

export default function BuyerProfilePage() {
  const router = useRouter();
  const { data: session, status } = useSession();

  const user = session?.user as ProfileSessionUser | undefined;
  const role = user?.role;

  const displayName =
    user?.name?.trim() || "ReMarket buyer";

  const email =
    user?.email?.trim() || "Email not available";

  const firstName =
    displayName.split(/\s+/)[0] || "there";

  const [showSellerConfirmation, setShowSellerConfirmation] =
    useState(false);

  const [switchingToSeller, setSwitchingToSeller] =
    useState(false);

  const [sellerSwitchError, setSellerSwitchError] =
    useState("");
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut({ redirect: false, callbackUrl: "/" });
      router.replace("/");
      router.refresh();
    } catch (error) {
      console.error("Sign out failed:", error);
      setSigningOut(false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* ROLE-BASED REDIRECT                                                    */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(
        `/buyer/login?callbackUrl=${encodeURIComponent("/profile")}`,
      );
      return;
    }

    if (status !== "authenticated") return;

    if (role === "SELLER") {
      router.replace("/seller/profile");
    } else if (role === "ADMIN") {
      router.replace("/admin");
    }
  }, [role, router, status]);

  /* ---------------------------------------------------------------------- */
  /* SWITCH BUYER ACCOUNT TO SELLER                                         */
  /* ---------------------------------------------------------------------- */

  async function startSelling() {
    if (switchingToSeller) return;

    setSwitchingToSeller(true);
    setSellerSwitchError("");

    try {
      const response = await fetch(
        "/api/account/become-seller",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
        },
      );

      const data = (await response.json().catch(() => null)) as
        | ApiResponse
        | null;

      if (!response.ok) {
        setSellerSwitchError(
          errorMessage(
            data,
            "Unable to switch this account to seller.",
          ),
        );
        return;
      }

      await signOut({ redirect: false });

      router.replace("/seller/login?account=converted");
      router.refresh();
    } catch (error) {
      console.error("Start selling error:", error);

      setSellerSwitchError(
        "Something went wrong. Please try again.",
      );
    } finally {
      setSwitchingToSeller(false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* LOADING AND REDIRECT STATES                                            */
  /* ---------------------------------------------------------------------- */

  if (
    status === "loading" ||
    status === "unauthenticated" ||
    role === "SELLER" ||
    role === "ADMIN"
  ) {
    return (
      <StorefrontShell width="narrow" footer="compact">
        <div className="rm2-stack" role="status" aria-busy="true" aria-label="Loading your account">
          <span className="rm2-shimmer block h-[96px] rounded-[24px]" />
          <span className="rm2-shimmer block h-[86px] rounded-[18px]" />
          <span className="rm2-shimmer block h-[240px] rounded-[20px]" />
        </div>
      </StorefrontShell>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* PROFILE PAGE                                                           */
  /* ---------------------------------------------------------------------- */

  return (
    <StorefrontShell width="narrow" footer="compact">
      <h1 className="sr-only">Your account</h1>
      <div className="rm2-stack">
        <section className="rm2-account-hero rm2-fade-in" aria-label="Account">
          <span className="rm2-account-avatar" aria-hidden="true">{initialsOf(displayName)}</span>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold opacity-85">Hi {firstName} 👋</p>
            <p className="rm2-account-name">{displayName}</p>
            <p className="rm2-account-email">{email}</p>
          </div>
          <span className="rounded-full bg-white/20 px-2.5 py-1 text-[11.5px] font-bold">Buyer</span>
        </section>

        <nav className="rm2-quick-grid" aria-label="Shortcuts">
          <Link href="/orders" className="rm2-quick"><span className="rm2-quick-icon"><Package /></span>Orders</Link>
          <Link href="/cart" className="rm2-quick"><span className="rm2-quick-icon"><ShoppingCart /></span>Cart</Link>
          <Link href="/saved" className="rm2-quick"><span className="rm2-quick-icon"><Heart /></span>Saved</Link>
          <Link href="/invoices" className="rm2-quick"><span className="rm2-quick-icon"><FileText /></span>Invoices</Link>
        </nav>

        <section className="rm2-menu" aria-label="Shopping">
          <p className="rm2-menu-title">Shopping</p>
          <MenuItem href="/shop" icon={<Search />} title="Discover products" description="Browse listings from businesses near you" />
          <MenuItem href="/near-me" icon={<MapPin />} title="Shops near me" description="Find businesses around your area" />
          <MenuItem href="/my-requests" icon={<ClipboardList />} title="My requests" description="Products you’ve asked sellers to find" />
          <MenuItem href="/referrals" icon={<Gift />} title="Refer a friend" description="Share ReMarket with people you know" />
        </section>

        <section className="rm2-menu" aria-label="Settings">
          <p className="rm2-menu-title">Settings</p>
          <MenuItem href="/settings/notifications" icon={<Bell />} title="Notifications" description="Choose the updates you receive" />
          <MenuItem href="/settings/security" icon={<ShieldCheck />} title="Password & security" description="Keep your account safe" />
          <button type="button" onClick={() => void handleSignOut()} disabled={signingOut} className="rm2-menu-item rm2-menu-item--danger">
            <span className="rm2-menu-icon">{signingOut ? <Loader2 className="animate-spin" /> : <LogOut />}</span>
            <span className="rm2-menu-label"><strong>{signingOut ? "Signing out…" : "Sign out"}</strong></span>
          </button>
        </section>

        <section className="rm2-panel rm2-panel--pad" aria-labelledby="seller-onboarding-heading">
          <div className="rm2-step-head">
            <span className="rm2-step-num"><Store /></span>
            <div className="min-w-0">
              <h2 id="seller-onboarding-heading" className="rm2-step-title">Have a business?</h2>
              <p className="text-[12.5px] text-[var(--rm2-muted)]">List your products and reach buyers nearby.</p>
            </div>
          </div>

          {!showSellerConfirmation ? (
            <button
              type="button"
              onClick={() => { setSellerSwitchError(""); setShowSellerConfirmation(true); }}
              className="rm2-btn rm2-btn-dark rm2-btn-block mt-4"
            >
              Start selling <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <div className="mt-4 rounded-2xl bg-[#f8f9fa] p-4 rm2-fade-in">
              <p className="text-[14px] font-bold text-[var(--rm2-ink)]">Switch this account to Seller?</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--rm2-muted)]">
                ReMarket uses one account role at a time. You&apos;ll sign in again after the change.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" disabled={switchingToSeller} onClick={() => setShowSellerConfirmation(false)} className="rm2-btn rm2-btn-ghost">
                  Cancel
                </button>
                <button type="button" disabled={switchingToSeller} onClick={() => void startSelling()} className="rm2-btn rm2-btn-primary">
                  {switchingToSeller ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {switchingToSeller ? "Switching…" : "Confirm"}
                </button>
              </div>
            </div>
          )}
          {sellerSwitchError && <p role="alert" className="rm2-notice mt-3" data-tone="error">{sellerSwitchError}</p>}
        </section>

        <p className="text-center text-[12px] text-[var(--rm2-muted)]">
          Can&apos;t find something? <Link href="/request" className="font-bold text-[var(--rm2-orange-700)]">Request a product</Link>
        </p>
      </div>
    </StorefrontShell>
  );
}
