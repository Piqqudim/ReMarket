"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { ArrowLeft, CheckCircle2, CircleAlert, Eye, EyeOff, LoaderCircle, LockKeyhole } from "lucide-react";
import { getPasswordPolicyError, getPasswordRequirements } from "@/lib/password-policy";

export default function AccountSecurityPage() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [loginUrl, setLoginUrl] = useState("/buyer/login");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    const policyError = getPasswordPolicyError(newPassword);
    if (policyError) { setError(policyError); return; }
    if (newPassword !== confirmPassword) { setError("The new passwords do not match."); return; }

    setBusy(true);
    try {
      const response = await fetch("/api/account/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data: unknown = await response.json().catch(() => null);
      const record = typeof data === "object" && data !== null ? data as Record<string, unknown> : {};
      if (!response.ok) throw new Error(typeof record.error === "string" ? record.error : "Unable to update your password.");
      setLoginUrl(record.loginUrl === "/seller/login" ? "/seller/login" : "/buyer/login");
      setSuccess(true);
      setCurrentPassword(""); setNewPassword(""); setConfirmPassword("");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to update your password.");
    } finally { setBusy(false); }
  }

  return (
    <main className="rm-storefront min-h-dvh px-4 py-8 sm:px-6">
      <section className="rm-panel mx-auto w-full max-w-[540px] p-5 sm:p-8">
        <Link href="/account" className="rm-text-link"><ArrowLeft className="h-4 w-4"/>Back to account</Link>
        <div className="mt-6 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--rm-coral-soft)] text-[var(--rm-coral-dark)]"><LockKeyhole className="h-6 w-6"/></div>
        <h1 className="mt-4 text-2xl font-extrabold text-[var(--rm-ink)]">Account security</h1>
        <p className="mt-2 text-sm leading-6 text-[var(--rm-muted)]">Change your ReMarket password. After a successful change, your current session will end and you will sign in again.</p>
        {success ? <div className="mt-6 space-y-4"><div role="status" className="flex items-start gap-2 rounded-xl bg-[var(--rm-green-bg)] p-3 text-sm leading-5 text-[var(--rm-green)]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0"/>Your password has been changed. Sign in again with your new password.</div><button type="button" onClick={() => void signOut({ callbackUrl: loginUrl })} className="rm-button rm-button-primary min-h-11 w-full">Sign in again</button></div> : <form onSubmit={submit} className="mt-6 space-y-4">
          {([[
            "currentPassword", "Current password", currentPassword, setCurrentPassword, showCurrent, setShowCurrent, "current-password"
          ], [
            "newPassword", "New password", newPassword, setNewPassword, showNew, setShowNew, "new-password"
          ], [
            "confirmPassword", "Confirm new password", confirmPassword, setConfirmPassword, showConfirm, setShowConfirm, "new-password"
          ]] as const).map(([id, label, value, setter, visible, setVisible, autocomplete]) => (
            <div key={id}>
              <label htmlFor={id} className="rm-field-label">{label}</label>
              <div className="relative mt-1">
                <input id={id} name={id} type={visible ? "text" : "password"} autoComplete={autocomplete} required minLength={id === "currentPassword" ? undefined : 12} value={value} onChange={(event) => setter(event.target.value)} className="rm-input h-11 w-full pr-12" />
                <button type="button" onClick={() => setVisible((current) => !current)} aria-label={visible ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-md text-[var(--rm-muted)]">{visible ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}</button>
              </div>
            </div>
          ))}
          <ul className="grid gap-1 text-[11px] sm:grid-cols-2">{getPasswordRequirements(newPassword).map((item) => <li key={item.id} className={item.met ? "text-[var(--rm-green)]" : "text-[var(--rm-muted)]"}>{item.met ? "✓" : "•"} {item.label}</li>)}</ul>
          {error && <div role="alert" className="flex items-start gap-2 rounded-xl bg-[var(--rm-red-bg)] p-3 text-xs leading-5 text-[var(--rm-red)]"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0"/>{error}</div>}
          <button type="submit" disabled={busy || !currentPassword || !newPassword || !confirmPassword} className="rm-button rm-button-primary min-h-11 w-full disabled:opacity-60">{busy ? <LoaderCircle className="h-4 w-4 animate-spin"/> : <LockKeyhole className="h-4 w-4"/>}{busy ? "Updating password..." : "Update password"}</button>
        </form>}
      </section>
    </main>
  );
}
