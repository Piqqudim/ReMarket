/**
 * SEO helpers shared by server pages, sitemaps and link builders.
 *
 * URLs carry a readable slug followed by "--" and the database id, e.g.
 *   /product/ladies-leather-handbag--clx9ab12cd
 * The id stays the source of truth, so renaming a product never breaks a
 * link: the page redirects any outdated slug to the current one.
 */

const FALLBACK_SITE_URL = "https://remarket.com.ng";

export const SITE_NAME = "ReMarket";
export const SITE_TAGLINE = "Find it nearby";
export const SITE_DESCRIPTION =
  "Buy from trusted local businesses across Nigeria. Compare prices, see sellers near you, pay safely and get it delivered.";

export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || FALLBACK_SITE_URL;
  try {
    const url = new URL(raw);
    // Never advertise a local dev address to search engines.
    if (process.env.NODE_ENV === "production" && /^(localhost|127\.|0\.0\.0\.0)/.test(url.hostname)) {
      return FALLBACK_SITE_URL;
    }
    return url.origin;
  } catch {
    return FALLBACK_SITE_URL;
  }
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${getSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

const SLUG_SEPARATOR = "--";
const MAX_SLUG_LENGTH = 70;

export function slugify(value: string | null | undefined): string {
  if (!value) return "";
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/₦/g, " naira ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= MAX_SLUG_LENGTH) return slug;
  const cut = slug.slice(0, MAX_SLUG_LENGTH);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 30 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, "");
}

/** Builds "slug--id", or just the id when there is no usable name. */
export function slugWithId(id: string, name?: string | null): string {
  const slug = slugify(name);
  return slug ? `${slug}${SLUG_SEPARATOR}${id}` : id;
}

/** Accepts "slug--id" or a bare id (old links) and returns the id. */
export function idFromSlugParam(param: string | null | undefined): string {
  if (!param) return "";
  let decoded = param;
  try {
    decoded = decodeURIComponent(param);
  } catch {
    // keep the raw value
  }
  const index = decoded.lastIndexOf(SLUG_SEPARATOR);
  return (index >= 0 ? decoded.slice(index + SLUG_SEPARATOR.length) : decoded).trim();
}

export function productPath(id: string, name?: string | null): string {
  return `/product/${encodeURIComponent(slugWithId(id, name))}`;
}

export function sellerPath(id: string, name?: string | null): string {
  return `/seller/${encodeURIComponent(slugWithId(id, name))}`;
}

export function categoryPath(slug: string, area?: string | null): string {
  const areaSlug = slugify(area);
  return areaSlug ? `/c/${slug}/${areaSlug}` : `/c/${slug}`;
}

/** Trims text for meta descriptions without cutting a word in half. */
export function metaDescription(value: string | null | undefined, max = 155): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:-]+$/g, "")}…`;
}

export function formatNairaPlain(value: number | null | undefined): string | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return `₦${Math.round(value).toLocaleString("en-NG")}`;
}

/**
 * Serialises JSON-LD safely for a <script> tag: "<" is escaped so product
 * text can never close the script element early.
 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
