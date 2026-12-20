"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, HandCoins, LoaderCircle, Share2, Users } from "lucide-react";

type Offer = {
  id: string;
  amount: number;
  quantity: number;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "COUNTERED" | "EXPIRED" | "WITHDRAWN";
  counterAmount: number | null;
  sellerNote: string | null;
  expiresAt: string;
  coupon: { code: string; endsAt: string | null; usedCount: number } | null;
};

type GroupState = {
  deal: { id: string; groupPrice: number; minParticipants: number; windowHours: number; listPrice: number | null } | null;
  openTeams: Array<{ id: string; expiresAt: string; leaderFirstName: string; members: number }>;
  myTeam: { id: string; status: string; expiresAt: string; members: number; myCode: string | null } | null;
};

const naira = (value: number) => `₦${value.toLocaleString("en-NG")}`;

function hoursLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "ended";
  const hours = Math.floor(ms / 3_600_000);
  return hours >= 1 ? `${hours}h left` : `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}

async function postJson(url: string, body: unknown, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.status === 401) throw new Error("SIGN_IN");
  if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Something went wrong.");
  return payload ?? {};
}

function CodeChip({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => undefined);
      }}
      className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--rm-coral)] bg-white px-2 py-1 font-mono text-xs font-bold text-[var(--rm-coral-dark)]"
    >
      {code} <Copy className="h-3 w-3" aria-hidden="true" /> <span className="sr-only">Copy code</span>
      {copied && <span className="font-sans text-[10px] font-semibold">copied</span>}
    </button>
  );
}

/**
 * Make an offer (haggle) and "buy together, pay less" for one product.
 * Both end in a personal checkout code, so cart and checkout stay unchanged.
 */
export default function ProductBuyerActions({
  productId,
  productName,
  price,
  availability,
}: {
  productId: string;
  productName: string;
  price: number | null;
  availability: string;
}) {
  // Read ?team= on the client so the product page can stay statically cached.
  const [sharedTeamId, setSharedTeamId] = useState<string | null>(null);
  const [loginHref, setLoginHref] = useState("/buyer/login");
  useEffect(() => {
    setSharedTeamId(new URLSearchParams(window.location.search).get("team"));
    setLoginHref(`/buyer/login?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, []);

  const [offers, setOffers] = useState<Offer[]>([]);
  const [group, setGroup] = useState<GroupState | null>(null);
  const [offerOpen, setOfferOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);

  const canTrade = availability === "AVAILABLE" && typeof price === "number" && price > 0;

  const load = useCallback(async () => {
    const [offerResponse, groupResponse] = await Promise.all([
      fetch(`/api/products/${encodeURIComponent(productId)}/offers`, { cache: "no-store" }).catch(() => null),
      fetch(`/api/products/${encodeURIComponent(productId)}/group-buy`, { cache: "no-store" }).catch(() => null),
    ]);
    if (offerResponse?.ok) {
      const payload = (await offerResponse.json().catch(() => null)) as { offers?: Offer[] } | null;
      setOffers(payload?.offers ?? []);
    }
    if (groupResponse?.ok) setGroup((await groupResponse.json().catch(() => null)) as GroupState | null);
  }, [productId]);

  useEffect(() => {
    if (canTrade) void load();
  }, [canTrade, load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(success);
      await load();
    } catch (error) {
      if (error instanceof Error && error.message === "SIGN_IN") setNeedsLogin(true);
      else setMessage(error instanceof Error ? error.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  if (!canTrade) return null;

  const latest = offers[0];
  const openOffer = latest && (latest.status === "PENDING" || latest.status === "COUNTERED") ? latest : null;
  const acceptedCode = offers.find((offer) => offer.status === "ACCEPTED" && offer.coupon && offer.coupon.usedCount === 0)?.coupon?.code;
  const deal = group?.deal;
  const myTeam = group?.myTeam;
  const shareUrl = myTeam && typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}?team=${myTeam.id}` : "";
  const sharedTeam = sharedTeamId ? group?.openTeams.find((team) => team.id === sharedTeamId) : null;

  return (
    <div className="mt-3 space-y-2">
      {deal && (
        <div className="rounded-xl border border-[var(--rm-coral)]/30 bg-[var(--rm-coral-soft)] p-3">
          <p className="flex items-center gap-2 text-xs font-extrabold text-[var(--rm-coral-dark)]">
            <Users className="h-4 w-4" aria-hidden="true" /> Buy with {deal.minParticipants - 1} friend{deal.minParticipants > 2 ? "s" : ""}, pay {naira(deal.groupPrice)}
          </p>
          <p className="mt-1 text-[11px] leading-5 text-[var(--rm-coral-dark)]">
            Start a team and share it on WhatsApp. If {deal.minParticipants} people join within {deal.windowHours} hours, everyone gets the group price.
          </p>
          {myTeam ? (
            myTeam.status === "COMPLETE" ? (
              <p className="mt-2 text-xs font-semibold text-[var(--rm-ink)]">
                Team complete! Use {myTeam.myCode ? <CodeChip code={myTeam.myCode} /> : "your code"} at checkout.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">{myTeam.members}/{deal.minParticipants} joined · {hoursLeft(myTeam.expiresAt)}</span>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Join my team on ReMarket so we both get ${productName} for ${naira(deal.groupPrice)}: ${shareUrl}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-[#25D366] px-3 py-1 font-bold text-white"
                >
                  <Share2 className="h-3 w-3" aria-hidden="true" /> Share on WhatsApp
                </a>
              </div>
            )
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {sharedTeam ? (
                <button type="button" disabled={busy} onClick={() => void run(() => postJson(`/api/group-buy/teams/${encodeURIComponent(sharedTeam.id)}`, {}), "You joined the team!")} className="rm-button rm-button-primary min-h-9 text-xs">
                  Join {sharedTeam.leaderFirstName}&apos;s team ({sharedTeam.members}/{deal.minParticipants})
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => void run(() => postJson("/api/group-buy/teams", { dealId: deal.id }), "Team started — now share it.")} className="rm-button rm-button-primary min-h-9 text-xs">
                  Start a team
                </button>
              )}
              {!sharedTeam && group?.openTeams[0] && (
                <button type="button" disabled={busy} onClick={() => void run(() => postJson(`/api/group-buy/teams/${encodeURIComponent(group.openTeams[0].id)}`, {}), "You joined the team!")} className="rm-button rm-button-secondary min-h-9 text-xs">
                  Join an open team ({group.openTeams[0].members}/{deal.minParticipants})
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {acceptedCode ? (
        <p className="rounded-xl bg-white p-3 text-xs ring-1 ring-[var(--rm-border)]">
          Offer accepted. Add to cart and use <CodeChip code={acceptedCode} /> at checkout.
        </p>
      ) : openOffer ? (
        <div className="rounded-xl bg-white p-3 text-xs ring-1 ring-[var(--rm-border)]">
          {openOffer.status === "COUNTERED" && openOffer.counterAmount ? (
            <>
              <p className="font-semibold">Seller countered with {naira(openOffer.counterAmount)} each ({hoursLeft(openOffer.expiresAt)}).</p>
              {openOffer.sellerNote && <p className="mt-1 text-[var(--rm-muted)]">“{openOffer.sellerNote}”</p>}
              <div className="mt-2 flex gap-2">
                <button type="button" disabled={busy} onClick={() => void run(() => postJson(`/api/offers/${openOffer.id}`, { action: "ACCEPT_COUNTER" }, "PATCH"), "Deal! Your code is ready.")} className="rm-button rm-button-primary min-h-8 text-xs">Accept</button>
                <button type="button" disabled={busy} onClick={() => void run(() => postJson(`/api/offers/${openOffer.id}`, { action: "WITHDRAW" }, "PATCH"), "Offer withdrawn.")} className="rm-button rm-button-secondary min-h-8 text-xs">No thanks</button>
              </div>
            </>
          ) : (
            <p>Your offer of {naira(openOffer.amount)} is with the seller ({hoursLeft(openOffer.expiresAt)}).</p>
          )}
        </div>
      ) : offerOpen ? (
        <form
          className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-3 ring-1 ring-[var(--rm-border)]"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => postJson(`/api/products/${encodeURIComponent(productId)}/offers`, { amount: Number(amount) }), "Offer sent. We'll notify you when the seller replies.").then(() => setOfferOpen(false));
          }}
        >
          <label htmlFor="offer-amount" className="text-xs font-bold">Your price (₦)</label>
          <input id="offer-amount" type="number" inputMode="numeric" min={1} max={price ? price - 1 : undefined} value={amount} onChange={(event) => setAmount(event.target.value)} required className="rm-input h-9 w-32 text-sm" />
          <button type="submit" disabled={busy} className="rm-button rm-button-primary min-h-9 text-xs">{busy && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />} Send offer</button>
        </form>
      ) : (
        <button type="button" onClick={() => setOfferOpen(true)} className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--rm-coral-dark)] underline underline-offset-2">
          <HandCoins className="h-4 w-4" aria-hidden="true" /> Make an offer
        </button>
      )}

      {needsLogin && (
        <p className="text-xs">
          <a href={loginHref} className="font-extrabold text-[var(--rm-coral-dark)] underline">Sign in</a> as a buyer to continue.
        </p>
      )}
      {message && <p role="status" className="text-xs font-semibold text-[var(--rm-coral-dark)]">{message}</p>}
    </div>
  );
}
