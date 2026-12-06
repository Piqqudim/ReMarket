"use client";

import {
  Suspense,
  useState,
  type FormEvent,
} from "react";

import { getSession, signIn, signOut } from "next-auth/react";

import { useSearchParams } from "next/navigation";

import Link from "next/link";

import {
  Store,
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  Home,
  LoaderCircle,
  CircleAlert,
} from "lucide-react";

/**
 * Accept only internal seller routes as post-login destinations.
 *
 * This ensures that a normal seller login always falls back to /seller,
 * and prevents a seller callback from sending the user to an external site,
 * a buyer page, or back to the login/signup pages.
 */
function getSafeCallbackUrl(value: string | null): string {
  const fallback = "/seller";
  const baseUrl = "https://remarket.invalid";

  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\") ||
    /[\u0000-\u001F\u007F]/.test(value)
  ) {
    return fallback;
  }

  try {
    const parsedUrl = new URL(value, baseUrl);
    const pathname = parsedUrl.pathname;

    const isSellerRoute =
      pathname === "/seller" || pathname.startsWith("/seller/");

    const isAuthenticationRoute =
      pathname === "/seller/login" ||
      pathname.startsWith("/seller/login/") ||
      pathname === "/seller/signup" ||
      pathname.startsWith("/seller/signup/");

    if (
      parsedUrl.origin !== baseUrl ||
      !isSellerRoute ||
      isAuthenticationRoute
    ) {
      return fallback;
    }

    return `${parsedUrl.pathname}${parsedUrl.search}${parsedUrl.hash}`;
  } catch {
    return fallback;
  }
}

type SellerSessionUser = {
  id?: unknown;
  email?: unknown;
  role?: unknown;
};

function getSessionUser(session: unknown): SellerSessionUser | null {
  if (typeof session !== "object" || session === null) return null;

  const user = (session as { user?: unknown }).user;
  if (typeof user !== "object" || user === null || Array.isArray(user)) {
    return null;
  }

  return user as SellerSessionUser;
}

function SellerLoginContent() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showVerificationHelp, setShowVerificationHelp] = useState(false);

  const searchParams = useSearchParams();

  /**
   * Preserve the page the seller originally came from.
   *
   * Example:
   * /seller/login?callbackUrl=/seller/business-id
   */
  const callbackUrl = getSafeCallbackUrl(
    searchParams.get("callbackUrl")
  );

  /**
   * Preserve the callback when the seller goes
   * from login to signup.
   */
  const signupUrl =
    `/seller/signup?callbackUrl=${encodeURIComponent(
      callbackUrl
    )}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (loading) return;

    const trimmedEmail = email.trim().toLowerCase();
    setError("");

    if (!trimmedEmail) {
      setError("Email address is required.");
      return;
    }

    if (!password) {
      setError("Password is required.");
      return;
    }

    setLoading(true);
    let credentialsAccepted = false;

    try {
      const result = await signIn("credentials", {
        email: trimmedEmail,
        password,
        redirect: false,
        callbackUrl,
      });

      if (!result || result.error || result.ok !== true) {
        // Attempt a rate-limited verification resend for an unverified
        // account. The API deliberately returns a generic response for
        // addresses that do not match an eligible account.
        setShowVerificationHelp(true);
        let verificationHelp = "If this account still needs verification, ReMarket has processed a verification-email request when eligible. Check your inbox and spam folder.";
        try {
          const resendResponse = await fetch("/api/auth/email-verification/resend", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: trimmedEmail }),
          });
          const resendPayload: unknown = await resendResponse.json().catch(() => null);
          const resendRecord = typeof resendPayload === "object" && resendPayload !== null
            ? resendPayload as Record<string, unknown>
            : {};
          if (!resendResponse.ok && typeof resendRecord.error === "string") {
            verificationHelp = resendRecord.error;
          }
        } catch {
          verificationHelp = "We could not request a verification email right now. You can try again from the email verification page.";
        }
        setError(`Unable to sign in. Check your email and password. ${verificationHelp}`);
        return;
      }

      credentialsAccepted = true;

      // Do not redirect based only on signIn().ok. The credentials provider
      // accepts multiple account roles, so verify the newly issued session.
      const session = await getSession();
      const sessionUser = getSessionUser(session);
      const sessionEmail =
        typeof sessionUser?.email === "string"
          ? sessionUser.email.trim().toLowerCase()
          : "";

      const isVerifiedSellerSession =
        typeof sessionUser?.id === "string" &&
        sessionUser.id.trim().length > 0 &&
        sessionUser.role === "SELLER" &&
        sessionEmail === trimmedEmail;

      if (!isVerifiedSellerSession) {
        // The shared credentials provider may authenticate a buyer or admin
        // account too. Clear that session rather than leaving the wrong role
        // signed in through the seller portal.
        await signOut({ redirect: false }).catch((signOutError) => {
          console.error("Unable to clear non-seller session:", signOutError);
        });

        if (sessionUser?.role === "BUYER") {
          setError("This is a buyer account. Please sign in through the buyer login page.");
        } else if (sessionUser?.role === "ADMIN") {
          setError("This account does not have seller access. Please use the appropriate sign-in page.");
        } else {
          setError("We could not confirm your seller session. Please try again.");
        }

        return;
      }

      // With no callbackUrl, callbackUrl resolves to /seller. A valid seller
      // callback can only target another internal seller page.
      // Use a full document navigation so the newly issued NextAuth cookie
      // is sent with the first request to the seller dashboard.
      window.location.replace(callbackUrl);
    } catch (loginError) {
      console.error("Seller login error:", loginError);

      // If credentials were accepted but session verification failed, clear
      // the uncertain session so the next attempt starts from a clean state.
      if (credentialsAccepted) {
        await signOut({ redirect: false }).catch((signOutError) => {
          console.error("Unable to clear unverified session:", signOutError);
        });
      }

      setError("We could not complete your sign-in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="rm-storefront flex min-h-dvh w-full items-center justify-center bg-[var(--rm-cream)] px-4 py-5 sm:px-6 sm:py-8">
      <section className="flex w-full max-w-[470px] flex-col">
        <nav aria-label="Main navigation" className="mb-4 flex items-center justify-start">
          <Link
            href="/"
            className="inline-flex min-h-9 items-center gap-2 rounded-full border border-[var(--rm-border)] bg-white/90 px-3.5 py-2 text-xs font-bold text-[var(--rm-text)] shadow-sm transition hover:border-[var(--rm-coral)] hover:bg-white hover:text-[var(--rm-coral-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rm-coral)] focus-visible:ring-offset-2"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            <Home aria-hidden="true" className="h-4 w-4" />
            Home
          </Link>
        </nav>
        {/* Brand */}

        <div className="mb-4 flex flex-col items-center text-center sm:mb-5">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--rm-coral)] shadow-[0_8px_20px_rgba(255,90,54,0.20)] sm:h-16 sm:w-16">
            <Store
              className="h-7 w-7 text-white sm:h-8 sm:w-8"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          </div>

          <h1 className="text-[32px] font-extrabold leading-none tracking-[-1.5px] text-[var(--rm-ink)] sm:text-[36px]">
            Re
            <span className="text-[var(--rm-coral)]">
              Market
            </span>
          </h1>

          <p className="mt-2 text-[13px] font-medium text-[var(--rm-muted)] sm:text-sm">
            Seller Portal
          </p>
        </div>

        {/* Login card */}

        <div className="rm-panel w-full rounded-2xl bg-white px-5 py-6 shadow-[0_12px_36px_rgba(23,32,42,0.08)] sm:px-8 sm:py-8">
          {/* Header */}

          <div className="mb-6">
            <h2 className="text-2xl font-extrabold leading-tight tracking-tight text-[var(--rm-ink)] sm:text-[27px]">
              Welcome back
            </h2>

            <p className="mt-2 text-[13px] leading-5 text-[var(--rm-muted)] sm:text-sm">
              Sign in to manage your business
            </p>
          </div>

          {/* Form */}

          <form
            onSubmit={submit}
            className="space-y-4 sm:space-y-5"
          >
            {/* Email */}

            <div>
              <label
                htmlFor="email"
                className="rm-field-label mb-2 text-xs"
              >
                Email address
              </label>

              <div className="relative">
                <Mail
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rm-coral)]"
                  strokeWidth={2}
                />

                <input
                  id="email"
                  name="email"
                  type="email"
                  placeholder="you@business.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);

                    if (error) {
                      setError("");
                    }
                  }}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  disabled={loading}
                  className="rm-input h-12 w-full rounded-lg bg-white pl-11 pr-4 text-sm placeholder:text-[var(--rm-subtle)] disabled:cursor-not-allowed disabled:bg-[var(--rm-surface-muted)]"
                />
              </div>
            </div>

            {/* Password */}

            <div>
              <label
                htmlFor="password"
                className="rm-field-label mb-2 text-xs"
              >
                Password
              </label>

              <div className="relative">
                <LockKeyhole
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rm-coral)]"
                  strokeWidth={2}
                />

                <input
                  id="password"
                  name="password"
                  type={
                    showPassword
                      ? "text"
                      : "password"
                  }
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);

                    if (error) {
                      setError("");
                    }
                  }}
                  autoComplete="current-password"
                  required
                  disabled={loading}
                  className="rm-input h-12 w-full rounded-lg bg-white pl-11 pr-12 text-sm placeholder:text-[var(--rm-subtle)] disabled:cursor-not-allowed disabled:bg-[var(--rm-surface-muted)]"
                />

                <button
                  type="button"
                  onClick={() => {
                    setShowPassword(
                      (current) => !current
                    );
                  }}
                  disabled={loading}
                  aria-label={
                    showPassword
                      ? "Hide password"
                      : "Show password"
                  }
                  aria-pressed={showPassword}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-[var(--rm-muted)] transition-colors hover:bg-[var(--rm-surface-muted)] hover:text-[var(--rm-ink)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {showPassword ? (
                    <EyeOff
                      aria-hidden="true"
                      className="h-5 w-5"
                      strokeWidth={2}
                    />
                  ) : (
                    <Eye
                      aria-hidden="true"
                      className="h-5 w-5"
                      strokeWidth={2}
                    />
                  )}
                </button>
              </div>
            </div>

            {/* Error */}

            {error && (
              <div
                role="alert"
                aria-live="polite"
                className="flex items-start gap-3 rounded-xl border border-[var(--rm-red-bg)] bg-[var(--rm-red-bg)]/70 px-3 py-3"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--rm-red)] text-white">
                  <CircleAlert
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={2.3}
                  />
                </div>

                <p className="min-w-0 break-words pt-0.5 text-xs leading-5 text-[var(--rm-red)]">
                  {error}
                </p>
              </div>
            )}
            {showVerificationHelp && (
              <Link
                href={`/verify-email?email=${encodeURIComponent(email.trim().toLowerCase())}`}
                className="inline-flex min-h-10 items-center text-sm font-semibold text-[var(--rm-coral-dark)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rm-coral)]"
              >
                Open email verification and resend page
              </Link>
            )}

            {/* Login button */}

            <button
              type="submit"
              disabled={loading}
              className="rm-button rm-button-primary h-12 w-full rounded-lg text-sm shadow-[0_7px_18px_rgba(255,90,54,0.18)] transition hover:shadow-[0_9px_22px_rgba(255,90,54,0.22)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <LoaderCircle
                    aria-hidden="true"
                    className="h-6 w-6 animate-spin"
                    strokeWidth={2}
                  />

                  Signing in...
                </>
              ) : (
                <>
                  Log in

                  <ArrowRight
                    aria-hidden="true"
                    className="h-6 w-6"
                    strokeWidth={2}
                  />
                </>
              )}
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold">
            <Link href={`/verify-email?email=${encodeURIComponent(email.trim())}&role=SELLER`} className="text-[var(--rm-coral-dark)] hover:underline">Resend verification email</Link>
            <Link href="/forgot-password" className="text-[var(--rm-coral-dark)] hover:underline">Forgot password?</Link>
          </div>

          {/* Seller signup */}

          <div className="mt-5 text-center">
            <p className="text-xs leading-5 text-[var(--rm-muted)] sm:text-[13px]">
              Don&apos;t have a seller account?{" "}

              <Link
                href={signupUrl}
                className="font-bold text-[var(--rm-coral-dark)] transition-colors hover:text-[var(--rm-coral)] focus-visible:rounded-sm"
              >
                Create one
              </Link>
            </p>
          </div>

          {/* Footer */}

          <div className="mt-6 flex items-center gap-3">
            <div
              aria-hidden="true"
              className="h-px flex-1 bg-[var(--rm-border)]"
            />

            <p className="whitespace-nowrap text-[9px] text-[var(--rm-subtle)] sm:text-[10px]">
              Powered by your local marketplace
            </p>

            <div
              aria-hidden="true"
              className="h-px flex-1 bg-[var(--rm-border)]"
            />
          </div>
        </div>
      </section>
    </main>
  );
}

export default function SellerLogin() {
  return (
    <Suspense
      fallback={
        <main className="rm-storefront flex min-h-dvh items-center justify-center bg-[var(--rm-cream)] px-4">
          <div className="flex items-center gap-3 text-xs font-semibold text-[var(--rm-muted)]">
            <LoaderCircle
              aria-hidden="true"
              className="h-5 w-5 animate-spin text-[var(--rm-coral)]"
              strokeWidth={2}
            />

            Loading seller login...
          </div>
        </main>
      }
    >
      <SellerLoginContent />
    </Suspense>
  );
}
