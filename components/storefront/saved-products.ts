"use client";

/**
 * Account-backed "Saved" state for product cards.
 *
 * The /saved page, Shop, Search and seller storefronts all store saves on the
 * server through /api/saved. Product cards share one in-memory map
 * (productId → SavedListing id) so a heart toggled on one card updates every
 * other card for the same product, and the map is fetched once per page load
 * rather than once per card.
 *
 * API contract is unchanged:
 *   GET    /api/saved?type=PRODUCT&page=N&limit=50
 *   POST   /api/saved          { type: "PRODUCT", listingId }
 *   DELETE /api/saved/:savedListingId
 */

import { useSyncExternalStore } from "react";

import { cleanString, isRecord } from "./product-model";

export const SAVED_ITEMS_CHANGED_EVENT = "remarket-saved-items-changed";

type Snapshot = {
  /** productId → savedListingId */
  map: Record<string, string>;
  busy: Record<string, true>;
  status: "idle" | "loading" | "ready" | "signed-out";
};

let snapshot: Snapshot = { map: {}, busy: {}, status: "idle" };
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
let windowListenerAttached = false;

function emit(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

export function parseSavedProductMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const result: Record<string, string> = {};

  for (const collection of [value.items, value.savedListings, value.savedProducts, value.products, value.saved]) {
    if (!Array.isArray(collection)) continue;

    for (const item of collection) {
      if (!isRecord(item)) continue;

      if (item.type === "PRODUCT" && isRecord(item.listing)) {
        const productId = cleanString(item.listing.id);
        const savedId = cleanString(item.id);
        if (productId && savedId) result[productId] = savedId;
        continue;
      }

      const nested = isRecord(item.product) ? item.product : null;
      const productId =
        cleanString(item.productId) ?? cleanString(item.listingId) ?? (nested ? cleanString(nested.id) : null);
      const savedId =
        cleanString(item.savedListingId) ?? cleanString(item.savedId) ?? (productId ? cleanString(item.id) : null);
      if (productId && savedId) result[productId] = savedId;
    }
  }

  return result;
}

function getCreatedSavedId(value: unknown): string | null {
  if (!isRecord(value)) return null;
  for (const key of ["item", "savedListing", "saved"]) {
    const nested = value[key];
    if (isRecord(nested)) {
      const id = cleanString(nested.id);
      if (id) return id;
    }
  }
  return cleanString(value.savedListingId) ?? cleanString(value.savedId);
}

async function fetchAllSaved(): Promise<void> {
  const collected: Record<string, string> = {};
  const first = await fetch("/api/saved?type=PRODUCT&page=1&limit=50", {
    cache: "no-store",
    headers: { Accept: "application/json" },
  });

  if (first.status === 401 || first.status === 403) {
    emit({ map: {}, status: "signed-out" });
    return;
  }
  if (!first.ok) throw new Error("Unable to load saved products.");

  const firstData: unknown = await first.json();
  Object.assign(collected, parseSavedProductMap(firstData));

  const pagination = isRecord(firstData) && isRecord(firstData.pagination) ? firstData.pagination : null;
  const totalPages =
    pagination && typeof pagination.totalPages === "number" && Number.isInteger(pagination.totalPages)
      ? Math.min(Math.max(pagination.totalPages, 1), 40)
      : 1;

  for (let page = 2; page <= totalPages; page += 4) {
    const batch = Array.from({ length: Math.min(4, totalPages - page + 1) }, (_, index) => page + index);
    const maps = await Promise.all(
      batch.map(async (pageNumber) => {
        const response = await fetch(`/api/saved?type=PRODUCT&page=${pageNumber}&limit=50`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        return response.ok ? parseSavedProductMap(await response.json()) : {};
      }),
    );
    maps.forEach((map) => Object.assign(collected, map));
  }

  emit({ map: collected, status: "ready" });
}

/** Loads (or reloads) the signed-in buyer's saved products. Safe to call often. */
export function refreshSavedProducts(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (inflight) return inflight;
  if (snapshot.status === "idle") emit({ status: "loading" });

  inflight = fetchAllSaved()
    .catch((error) => {
      console.error("Saved products loading error:", error);
      if (snapshot.status === "loading") emit({ status: "ready" });
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (typeof window !== "undefined" && !windowListenerAttached) {
    windowListenerAttached = true;
    // Other pages (e.g. /saved, product details) announce changes with this event.
    window.addEventListener(SAVED_ITEMS_CHANGED_EVENT, (event) => {
      if ((event as CustomEvent<{ source?: string }>).detail?.source === "rm2-store") return;
      void refreshSavedProducts();
    });
  }

  if (snapshot.status === "idle") void refreshSavedProducts();
  return () => listeners.delete(listener);
}

const serverSnapshot: Snapshot = { map: {}, busy: {}, status: "idle" };

export function useSavedProductsSnapshot(): Snapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => serverSnapshot);
}

export function useSavedProduct(productId: string) {
  const state = useSavedProductsSnapshot();
  return {
    saved: Boolean(state.map[productId]),
    busy: Boolean(state.busy[productId]),
  };
}

export type ToggleSavedResult =
  | { ok: true; saved: boolean }
  | { ok: false; message: string; status: number };

/** Saves or un-saves a product with an optimistic heart; rolls back on failure. */
export async function toggleSavedProduct(productId: string): Promise<ToggleSavedResult> {
  if (snapshot.busy[productId]) return { ok: true, saved: Boolean(snapshot.map[productId]) };

  const existingId = snapshot.map[productId];
  const setBusy = (value: boolean) => {
    const busy = { ...snapshot.busy };
    if (value) busy[productId] = true;
    else delete busy[productId];
    emit({ busy });
  };

  // Optimistic update so the heart responds instantly on slow networks.
  const previousMap = snapshot.map;
  const optimistic = { ...previousMap };
  if (existingId) delete optimistic[productId];
  else optimistic[productId] = "pending";
  emit({ map: optimistic });
  setBusy(true);

  try {
    const response = existingId
      ? await fetch(`/api/saved/${encodeURIComponent(existingId)}`, {
          method: "DELETE",
          cache: "no-store",
          headers: { Accept: "application/json" },
        })
      : await fetch("/api/saved", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ type: "PRODUCT", listingId: productId }),
        });
    const data: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      emit({ map: previousMap });
      if (response.status === 401) emit({ status: "signed-out" });
      const message =
        response.status === 401
          ? "Sign in to save products."
          : response.status === 403
            ? "Your account cannot save products."
            : (isRecord(data) ? cleanString(data.error) : null) ?? "Unable to update Saved. Try again.";
      return { ok: false, message, status: response.status };
    }

    if (existingId) {
      const next = { ...snapshot.map };
      delete next[productId];
      emit({ map: next });
    } else {
      const createdId = getCreatedSavedId(data);
      if (createdId) emit({ map: { ...snapshot.map, [productId]: createdId } });
      else await refreshSavedProducts();
    }

    window.dispatchEvent(new CustomEvent(SAVED_ITEMS_CHANGED_EVENT, { detail: { source: "rm2-store" } }));
    return { ok: true, saved: !existingId };
  } catch {
    emit({ map: previousMap });
    return { ok: false, message: "Network problem. Check your connection and try again.", status: 0 };
  } finally {
    setBusy(false);
  }
}
