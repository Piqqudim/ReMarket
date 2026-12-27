"use client";

import { useEffect, useState } from "react";
import { Bell, BellRing, LoaderCircle } from "lucide-react";

/** Follow a store to be notified about its new listings. */
export default function FollowStoreButton({ businessId, compact = false }: { businessId: string; compact?: boolean }) {
  const [state, setState] = useState<{ following: boolean; followers: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const url = `/api/stores/${encodeURIComponent(businessId)}/follow`;

  useEffect(() => {
    let alive = true;
    fetch(url, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { following?: boolean; followers?: number } | null) => {
        if (alive && payload) setState({ following: Boolean(payload.following), followers: payload.followers ?? 0 });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [url]);

  async function toggle() {
    if (!state) return;
    setBusy(true);
    try {
      const response = await fetch(url, { method: state.following ? "DELETE" : "POST" });
      if (response.status === 401 || response.status === 403) {
        setNeedsLogin(true);
        return;
      }
      const payload = (await response.json().catch(() => null)) as { following?: boolean; followers?: number } | null;
      if (response.ok && payload) setState({ following: Boolean(payload.following), followers: payload.followers ?? state.followers });
    } finally {
      setBusy(false);
    }
  }

  if (needsLogin) {
    return (
      <a href={`/buyer/login?callbackUrl=${encodeURIComponent(typeof window === "undefined" ? "/" : window.location.pathname)}`} className="rm-button rm-button-secondary min-h-9 text-xs">
        Sign in to follow
      </a>
    );
  }

  const Icon = state?.following ? BellRing : Bell;
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={!state || busy}
      aria-pressed={state?.following ?? false}
      className={`rm-button min-h-9 text-xs ${state?.following ? "rm-button-secondary" : "rm-button-primary"}`}
    >
      {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
      {state?.following ? "Following" : "Follow store"}
      {!compact && state && state.followers > 0 && <span className="opacity-70">· {state.followers.toLocaleString("en-NG")}</span>}
    </button>
  );
}
