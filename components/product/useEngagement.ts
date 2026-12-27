"use client";

import { useEffect } from "react";

import { pushRecentlyViewed } from "@/lib/recently-viewed";

function sendBeaconJson(url: string, body: unknown) {
  const payload = JSON.stringify(body);
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const ok = navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
      if (ok) return;
    }
  } catch {
    // fall back to fetch
  }
  void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => undefined);
}

/** Records one product view per browser session and updates "recently viewed". */
export function useProductViewTracking(product: { id: string; name: string; price: number | null; imageUrl: string | null } | null) {
  const id = product?.id;
  useEffect(() => {
    if (!product || !id) return;
    pushRecentlyViewed({ id, name: product.name, price: product.price, imageUrl: product.imageUrl });
    try {
      const key = `remarket:viewed:${id}`;
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      // storage blocked: still count the view
    }
    sendBeaconJson("/api/engagement", { productId: id, kind: "view" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

/** Call when a buyer clicks a product from search results. */
export function trackSearchClick(productId: string) {
  sendBeaconJson("/api/engagement", { productId, kind: "search_click" });
}
