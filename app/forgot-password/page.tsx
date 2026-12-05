"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, CircleAlert, LoaderCircle, Mail } from "lucide-react";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/auth/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data: unknown = await response.json().catch(() => null);
      const record = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
      if (!response.ok) throw new Error(typeof record.error === "string" ? record.error : "Unable to process the request.");
      setMessage(typeof record.message === "string" ? record.message : "If an eligible account exists, reset instructions will be sent.");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to request a password reset.");
    } finally { setBusy(false); }
  }

  return (
    <main className="rm-storefront flex min-h-dvh items-center justify-center px-4 py-10">
      <section className="rm-panel w-full max-w-[450px] p-6 sm:p-8">
        <Link href="/buyer/login" className="rm-text-link"><ArrowLeft className="h-4 w-4" />Back to login</Link>
        <div className="mt-6 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--rm-coral-soft)] text-[var(--rm-coral-dark)]"><Mail className="h-6 w-6" /></div>
        <h1 className="mt-4 text-2xl font-extrabold text-[var(--rm-ink)]">Reset your password</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--rm-muted)]">Enter the email address on your ReMarket account. If an eligible account exists, we will send a secure reset link.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div><label htmlFor="email" className="rm-field-label">Email address</label><input id="email" name="email" type="email" autoComplete="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} className="rm-input mt-1 h-11 w-full" placeholder="you@example.com" /></div>
          {error && <div role="alert" className="flex items-start gap-2 rounded-xl bg-[var(--rm-red-bg)] p-3 text-xs leading-5 text-[var(--rm-red)]"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
          {message && <div role="status" className="flex items-start gap-2 rounded-xl bg-[var(--rm-green-bg)] p-3 text-xs leading-5 text-[var(--rm-green)]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{message}</div>}
          <button type="submit" disabled={busy || !email.trim()} className="rm-button rm-button-primary min-h-11 w-full disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}{busy ? "Sending..." : "Send reset link"}</button>
        </form>
        <div className="mt-5 flex justify-center gap-4 text-xs font-semibold"><Link href="/buyer/login" className="text-[var(--rm-coral-dark)] hover:underline">Buyer login</Link><Link href="/seller/login" className="text-[var(--rm-coral-dark)] hover:underline">Seller login</Link></div>
      </section>
    </main>
  );
}
