"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, CircleAlert, LoaderCircle, Mail, ShieldCheck } from "lucide-react";

type Role = "BUYER" | "SELLER";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const roleParam = searchParams.get("role");
  const emailStatus = searchParams.get("emailStatus");
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [verifiedRole, setVerifiedRole] = useState<Role | null>(null);

  const intendedLogin = verifiedRole === "SELLER" || roleParam === "SELLER"
    ? "/seller/login"
    : "/buyer/login";

  async function verify() {
    if (!token || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/auth/email-verification/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data: unknown = await response.json().catch(() => null);
      const record = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
      if (!response.ok) throw new Error(typeof record.error === "string" ? record.error : "Unable to verify this email.");
      const role = record.role === "SELLER" ? "SELLER" : "BUYER";
      setVerifiedRole(role);
      setMessage(typeof record.message === "string" ? record.message : "Your email has been verified.");
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Unable to verify this email. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/auth/email-verification/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data: unknown = await response.json().catch(() => null);
      const record = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
      if (!response.ok) throw new Error(typeof record.error === "string" ? record.error : "Unable to process this request.");
      setMessage(typeof record.message === "string" ? record.message : "Check your inbox for a verification message.");
    } catch (resendError) {
      setError(resendError instanceof Error ? resendError.message : "Unable to resend the verification email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="rm-storefront flex min-h-dvh items-center justify-center px-4 py-10">
      <section className="rm-panel w-full max-w-[480px] p-6 sm:p-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--rm-coral-soft)] text-[var(--rm-coral-dark)]">
          {verifiedRole ? <CheckCircle2 className="h-7 w-7" /> : <ShieldCheck className="h-7 w-7" />}
        </div>
        <h1 className="mt-5 text-center text-2xl font-extrabold text-[var(--rm-ink)]">
          {verifiedRole ? "Email verified" : token ? "Confirm your email address" : "Check your email"}
        </h1>
        <p className="mt-2 text-center text-sm leading-6 text-[var(--rm-muted)]">
          {verifiedRole
            ? "Your ReMarket account email is confirmed. You can now sign in."
            : token
              ? "Press the button below to confirm that you can access this email address. The link can only be used once."
              : emailStatus === "failed"
                ? "Your ReMarket account was created, but the verification email could not be sent. Use the form below to request another link before signing in."
                : emailStatus === "accepted"
                  ? "ReMarket accepted the verification email request. Check your inbox and spam folder. The account must be verified before you can sign in."
                  : "To activate your ReMarket account, open the verification link sent to your registered email. If you do not have it, request another link below."}
        </p>

        {error && <div role="alert" className="mt-5 flex items-start gap-2 rounded-xl border border-[var(--rm-red)]/20 bg-[var(--rm-red-bg)] p-3 text-xs leading-5 text-[var(--rm-red)]"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {message && <div role="status" className="mt-5 flex items-start gap-2 rounded-xl border border-[var(--rm-green)]/20 bg-[var(--rm-green-bg)] p-3 text-xs leading-5 text-[var(--rm-green)]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{message}</div>}

        {token && !verifiedRole && <button type="button" onClick={() => void verify()} disabled={busy} className="rm-button rm-button-primary mt-5 min-h-11 w-full disabled:opacity-60">
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {busy ? "Verifying..." : "Verify email address"}
        </button>}

        {verifiedRole && <Link href={verifiedRole === "SELLER" ? "/seller/login?verified=1" : "/buyer/login?verified=1"} className="rm-button rm-button-primary mt-5 min-h-11 w-full">
          Continue to sign in
        </Link>}

        {!verifiedRole && <form onSubmit={resend} className="mt-6 border-t border-[var(--rm-border)] pt-5">
          <p className="text-sm font-bold text-[var(--rm-ink)]">Didn't receive the email?</p>
          <p className="mt-1 text-xs leading-5 text-[var(--rm-muted)]">Enter the address you registered with and request another link. We only send it if an unverified account exists.</p>
          <label htmlFor="verification-email" className="rm-field-label mt-4 block">Email address</label>
          <div className="relative mt-1">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--rm-muted)]" />
            <input id="verification-email" name="email" type="email" autoComplete="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} className="rm-input h-11 w-full pl-10" placeholder="you@example.com" />
          </div>
          <button type="submit" disabled={busy || !email.trim()} className="rm-button rm-button-secondary mt-3 min-h-10 w-full disabled:opacity-60">
            {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
            Resend verification email
          </button>
        </form>}

        <div className="mt-5 flex flex-wrap justify-center gap-4 text-xs font-semibold">
          <Link href="/buyer/login" className="text-[var(--rm-coral-dark)] hover:underline">Buyer login</Link>
          <Link href="/seller/login" className="text-[var(--rm-coral-dark)] hover:underline">Seller login</Link>
        </div>
      </section>
    </main>
  );
}

function VerifyEmailFallback() {
  return <main className="rm-storefront flex min-h-dvh items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-[var(--rm-coral)]" /></main>;
}

export default function VerifyEmailPage() {
  return <Suspense fallback={<VerifyEmailFallback />}><VerifyEmailContent /></Suspense>;
}
