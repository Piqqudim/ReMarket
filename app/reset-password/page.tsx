"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, CircleAlert, Eye, EyeOff, LoaderCircle, LockKeyhole } from "lucide-react";
import { getPasswordPolicyError, getPasswordRequirements } from "@/lib/password-policy";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const policyError = getPasswordPolicyError(password);
    if (policyError) { setError(policyError); return; }
    if (password !== confirmPassword) { setError("The passwords do not match."); return; }
    if (!token) { setError("This reset link is missing or incomplete. Request a new one."); return; }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data: unknown = await response.json().catch(() => null);
      const record = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
      if (!response.ok) throw new Error(typeof record.error === "string" ? record.error : "Unable to reset your password.");
      setSuccess(true);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to reset your password.");
    } finally { setBusy(false); }
  }

  return (
    <main className="rm-storefront flex min-h-dvh items-center justify-center px-4 py-10">
      <section className="rm-panel w-full max-w-[500px] p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--rm-coral-soft)] text-[var(--rm-coral-dark)]"><LockKeyhole className="h-6 w-6" /></div>
        <h1 className="mt-4 text-2xl font-extrabold text-[var(--rm-ink)]">Choose a new password</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--rm-muted)]">Create a strong password you have not used for this account.</p>
        {success ? <div className="mt-6 space-y-4"><div role="status" className="flex items-start gap-2 rounded-xl bg-[var(--rm-green-bg)] p-3 text-sm text-[var(--rm-green)]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />Password reset successfully. Please sign in again.</div><div className="grid gap-2 sm:grid-cols-2"><Link href="/buyer/login" className="rm-button rm-button-primary min-h-11">Buyer login</Link><Link href="/seller/login" className="rm-button rm-button-secondary min-h-11">Seller login</Link></div></div> : <form onSubmit={submit} className="mt-6 space-y-4">
          {!token && <div role="alert" className="rounded-xl bg-[var(--rm-red-bg)] p-3 text-xs text-[var(--rm-red)]">This reset link is missing a token. Request another reset link.</div>}
          <div><label htmlFor="password" className="rm-field-label">New password</label><div className="relative mt-1"><input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} className="rm-input h-11 w-full pr-12"/><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-[var(--rm-muted)]">{showPassword ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}</button></div><ul className="mt-2 grid gap-1 text-[11px] sm:grid-cols-2">{getPasswordRequirements(password).map((item) => <li key={item.id} className={item.met ? "text-[var(--rm-green)]" : "text-[var(--rm-muted)]"}>{item.met ? "✓" : "•"} {item.label}</li>)}</ul></div>
          <div><label htmlFor="confirmPassword" className="rm-field-label">Confirm new password</label><div className="relative mt-1"><input id="confirmPassword" name="confirmPassword" type={showConfirm ? "text" : "password"} autoComplete="new-password" required minLength={12} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="rm-input h-11 w-full pr-12"/><button type="button" onClick={() => setShowConfirm((value) => !value)} aria-label={showConfirm ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-[var(--rm-muted)]">{showConfirm ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}</button></div></div>
          {error && <div role="alert" className="flex items-start gap-2 rounded-xl bg-[var(--rm-red-bg)] p-3 text-xs leading-5 text-[var(--rm-red)]"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0"/>{error}</div>}
          <button type="submit" disabled={busy || !token} className="rm-button rm-button-primary min-h-11 w-full disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin"/> : <LockKeyhole className="h-4 w-4"/>}{busy ? "Updating password..." : "Reset password"}</button>
          <p className="text-center text-xs"><Link href="/forgot-password" className="font-semibold text-[var(--rm-coral-dark)] hover:underline">Request another reset link</Link></p>
        </form>}
      </section>
    </main>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="rm-storefront flex min-h-dvh items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin"/></main>}><ResetPasswordContent/></Suspense>;
}
