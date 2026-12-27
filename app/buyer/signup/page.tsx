"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getPasswordPolicyError, getPasswordRequirements } from "@/lib/password-policy";
import {
  ArrowRight,
  CircleAlert,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  UserRound,
} from "lucide-react";

import AuthLayout from "@/components/storefront/AuthLayout";

function getSignupError(data: unknown, fallback: string): string {
  if (
    typeof data === "object" &&
    data !== null &&
    "error" in data &&
    typeof data.error === "string"
  ) {
    return data.error;
  }

  return fallback;
}

export default function BuyerSignup() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  function clearError() {
    if (error) setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (loading) return;

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    setError("");

    if (!trimmedName) {
      setError("Name is required.");
      return;
    }

    if (!trimmedEmail) {
      setError("Email address is required.");
      return;
    }

    if (!password) {
      setError("Password is required.");
      return;
    }

    const passwordError = getPasswordPolicyError(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    // Do not trim passwords: spaces may be part of a valid password.
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      // Referral codes are optional: /buyer/signup?ref=AB12CD34
      const referralCode =
        new URLSearchParams(window.location.search).get("ref")?.trim() ?? "";

      const response = await fetch("/api/buyer/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          password,
          ...(referralCode ? { referralCode } : {}),
        }),
      });

      // Safely handle non-JSON API responses.
      const data: unknown = await response.json().catch(() => null);

      if (!response.ok) {
        setError(
          getSignupError(
            data,
            "Unable to create your account. Please try again."
          )
        );
        return;
      }

      // The API reports provider acceptance, not final inbox delivery.
      const record = typeof data === "object" && data !== null
        ? data as Record<string, unknown>
        : {};
      const emailStatus = record.verificationEmailSent === true ? "accepted" : "failed";
      router.push(`/verify-email?email=${encodeURIComponent(trimmedEmail)}&role=BUYER&emailStatus=${emailStatus}`);
    } catch (signupError) {
      console.error("Buyer signup error:", signupError);
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout asideTitle="Join thousands of shoppers finding it nearby." asideBody="Create a free buyer account to check out, track orders, save products and review the businesses you buy from.">
          <div className="rm2-auth-card">
            <div className="mb-6">
              <p className="rm2-eyebrow">Buyer account</p>
              <h1 className="rm2-auth-title">Create your account</h1>
              <p className="rm2-auth-sub">It&apos;s free and takes less than a minute.</p>
            </div>

            <div>
              <form onSubmit={submit} aria-busy={loading} className="space-y-5">
                <div>
                  <label htmlFor="name" className="rm2-label mb-1.5 block">
                    Your name
                  </label>
                  <div className="relative">
                    <UserRound
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rm-muted)]"
                    />
                    <input
                      id="name"
                      name="name"
                      type="text"
                      placeholder="Enter your name"
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        clearError();
                      }}
                      autoComplete="name"
                      maxLength={120}
                      required
                      disabled={loading}
                      aria-invalid={Boolean(error)}
                      className="rm2-input" style={{ paddingLeft: 42, paddingRight: 14 }}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="email" className="rm2-label mb-1.5 block">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rm-muted)]"
                    />
                    <input
                      id="email"
                      name="email"
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        clearError();
                      }}
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={254}
                      required
                      disabled={loading}
                      aria-invalid={Boolean(error)}
                      className="rm2-input" style={{ paddingLeft: 42, paddingRight: 14 }}
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-[var(--rm-muted)]">
                    Use an existing email address that you can access. It must already exist because we send a verification link to it.
                  </p>
                </div>

                <div>
                  <label htmlFor="password" className="rm2-label mb-1.5 block">
                    Password
                  </label>
                  <div className="relative">
                    <LockKeyhole
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rm-muted)]"
                    />
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Create a password"
                      value={password}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        clearError();
                      }}
                      autoComplete="new-password"
                      minLength={12}
                      required
                      disabled={loading}
                      aria-invalid={Boolean(error)}
                      className="rm2-input" style={{ paddingLeft: 42, paddingRight: 48 }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      disabled={loading}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--rm-muted)] hover:bg-[var(--rm-surface-muted)] hover:text-[var(--rm-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rm-coral)] disabled:opacity-50"
                    >
                      {showPassword ? (
                        <EyeOff aria-hidden="true" className="h-[18px] w-[18px]" />
                      ) : (
                        <Eye aria-hidden="true" className="h-[18px] w-[18px]" />
                      )}
                    </button>
                  </div>
                  <ul className="mt-2 grid gap-1 text-[11px] sm:grid-cols-2" aria-label="Password requirements">
                    {getPasswordRequirements(password).map((requirement) => (
                      <li key={requirement.id} className={requirement.met ? "text-[var(--rm-green)]" : "text-[var(--rm-muted)]"}>
                        <span aria-hidden="true">{requirement.met ? "✓" : "•"}</span> {requirement.label}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <label htmlFor="confirmPassword" className="rm2-label mb-1.5 block">
                    Confirm password
                  </label>
                  <div className="relative">
                    <LockKeyhole
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[var(--rm-muted)]"
                    />
                    <input
                      id="confirmPassword"
                      name="confirmPassword"
                      type={showConfirmPassword ? "text" : "password"}
                      placeholder="Enter your password again"
                      value={confirmPassword}
                      onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        clearError();
                      }}
                      autoComplete="new-password"
                      minLength={12}
                      required
                      disabled={loading}
                      aria-invalid={Boolean(error)}
                      className="rm2-input" style={{ paddingLeft: 42, paddingRight: 48 }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowConfirmPassword((current) => !current)
                      }
                      disabled={loading}
                      aria-label={
                        showConfirmPassword
                          ? "Hide confirmation password"
                          : "Show confirmation password"
                      }
                      aria-pressed={showConfirmPassword}
                      className="absolute right-2.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--rm-muted)] hover:bg-[var(--rm-surface-muted)] hover:text-[var(--rm-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rm-coral)] disabled:opacity-50"
                    >
                      {showConfirmPassword ? (
                        <EyeOff aria-hidden="true" className="h-[18px] w-[18px]" />
                      ) : (
                        <Eye aria-hidden="true" className="h-[18px] w-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    aria-live="polite"
                    className="rm2-notice" data-tone="error"
                  >
                    <CircleAlert
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <p className="min-w-0 flex-1 break-words">{error}</p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="rm2-btn rm2-btn-primary rm2-btn-lg rm2-btn-block"
                >
                  {loading ? (
                    <>
                      <LoaderCircle
                        aria-hidden="true"
                        className="h-4 w-4 animate-spin"
                      />
                      Creating account…
                    </>
                  ) : (
                    <>
                      Create account
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-[var(--rm-muted)]">
                Already have a buyer account?{" "}
                <Link
                  href="/buyer/login"
                  className="font-bold text-[var(--rm2-orange-700)] underline-offset-4 hover:text-[var(--rm-coral)] hover:underline"
                >
                  Log in
                </Link>
              </p>
            </div>
          </div>

    </AuthLayout>
  );
}
