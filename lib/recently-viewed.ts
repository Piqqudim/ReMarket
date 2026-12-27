/** Recently viewed products, kept in this browser only (no account needed). */

export type RecentlyViewedItem = {
  id: string;
  name: string;
  price: number | null;
  imageUrl: string | null;
  viewedAt: number;
};

const KEY = "remarket:recently-viewed:v1";
const MAX = 24;
export const RECENTLY_VIEWED_EVENT = "remarket-recently-viewed";

export function readRecentlyViewed(): RecentlyViewedItem[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is RecentlyViewedItem => typeof item?.id === "string" && typeof item?.name === "string").slice(0, MAX)
      : [];
  } catch {
    return [];
  }
}

export function pushRecentlyViewed(item: Omit<RecentlyViewedItem, "viewedAt">): void {
  try {
    const next = [{ ...item, viewedAt: Date.now() }, ...readRecentlyViewed().filter((entry) => entry.id !== item.id)].slice(0, MAX);
    window.localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(RECENTLY_VIEWED_EVENT));
  } catch {
    // Private mode / storage full: recently viewed is a nice-to-have.
  }
}

export function clearRecentlyViewed(): void {
  try {
    window.localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(RECENTLY_VIEWED_EVENT));
  } catch {
    // ignore
  }
}
