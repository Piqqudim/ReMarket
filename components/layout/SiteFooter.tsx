"use client";

import { useState } from "react";
import Link from "next/link";
import { Share2 } from "lucide-react";

/** Shared storefront footer. `compact` drops the link columns (cart, checkout, account screens). */
export default function SiteFooter({ compact = false }: { compact?: boolean }) {
  const [shareFeedback, setShareFeedback] = useState("");

  async function handleShare() {
    const shareUrl = "https://remarket.com.ng";
    setShareFeedback("");

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "ReMarket — Find it nearby",
          text: "Discover products available around you on ReMarket.",
          url: shareUrl,
        });
        setShareFeedback("Thanks for sharing ReMarket.");
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setShareFeedback("ReMarket link copied. Share it with someone.");
        return;
      }
    } catch (error) {
      console.error("Unable to copy ReMarket link:", error);
    }
    setShareFeedback(`Copy this website address to share: ${shareUrl}`);
  }

  if (compact) {
    return (
      <footer className="rm2-footer-compact">
        <span className="rm2-footer-compact-line" aria-hidden="true" />
        <span>ReMarket · Find it nearby</span>
        <span className="rm2-footer-compact-line" aria-hidden="true" />
      </footer>
    );
  }

  return (
    <footer className="rm2-footer">
      <div className="rm2-footer-brand">
        <p className="text-base font-extrabold tracking-tight text-[#9F2D18]">ReMarket</p>
        <p>Find it nearby.</p>
        <button type="button" onClick={() => void handleShare()} className="rm2-pill-link mt-3">
          <Share2 className="h-3.5 w-3.5" aria-hidden="true" /> Share ReMarket
        </button>
        {shareFeedback && <p role="status" className="mt-2 text-xs text-[#667085]">{shareFeedback}</p>}
      </div>
      <nav aria-label="Shop" className="rm2-footer-col">
        <p>Shop</p>
        <Link href="/shop">All products</Link>
        <Link href="/near-me">Near me</Link>
        <Link href="/request">Request a product</Link>
      </nav>
      <nav aria-label="Account" className="rm2-footer-col">
        <p>Account</p>
        <Link href="/orders">My orders</Link>
        <Link href="/saved">Saved</Link>
        <Link href="/profile">Profile</Link>
      </nav>
      <nav aria-label="Sell" className="rm2-footer-col">
        <p>Sell</p>
        <Link href="/seller/signup">Become a seller</Link>
        <Link href="/seller/login">Seller login</Link>
      </nav>
    </footer>
  );
}
