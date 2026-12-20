"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { History, Package } from "lucide-react";

import { optimizedImageUrl } from "@/lib/image-url";
import { clearRecentlyViewed, readRecentlyViewed, RECENTLY_VIEWED_EVENT, type RecentlyViewedItem } from "@/lib/recently-viewed";
import { productPath } from "@/lib/seo";

/** "Continue where you left off" — stored on this device only. */
export default function RecentlyViewedRail() {
  const [items, setItems] = useState<RecentlyViewedItem[]>([]);

  useEffect(() => {
    const sync = () => setItems(readRecentlyViewed());
    sync();
    window.addEventListener(RECENTLY_VIEWED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(RECENTLY_VIEWED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (items.length < 2) return null;

  return (
    <section className="rm2-section" aria-labelledby="recently-viewed-heading">
      <div className="rm2-section-head">
        <div>
          <h2 id="recently-viewed-heading" className="rm2-section-title">
            <History className="h-4 w-4" aria-hidden="true" /> Recently viewed
          </h2>
        </div>
        <button type="button" onClick={clearRecentlyViewed} className="rm2-pill-link shrink-0">Clear</button>
      </div>
      <ul className="rm2-rail" role="list">
        {items.slice(0, 16).map((item) => (
          <li key={item.id} className="rm2-rail-item">
            <Link href={productPath(item.id, item.name)} prefetch={false} className="block overflow-hidden rounded-xl border border-[var(--rm-border)] bg-white">
              <span className="block aspect-square bg-[var(--rm-surface-muted)]">
                {item.imageUrl ? (
                  <img src={optimizedImageUrl(item.imageUrl, 240)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : (
                  <span className="grid h-full place-items-center text-[var(--rm-muted)]"><Package className="h-6 w-6" aria-hidden="true" /></span>
                )}
              </span>
              <span className="block px-2 py-1.5">
                {typeof item.price === "number" && <span className="block text-xs font-extrabold text-[var(--rm-ink)]">₦{item.price.toLocaleString("en-NG")}</span>}
                <span className="line-clamp-1 text-[11px] text-[var(--rm-muted)]">{item.name}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
