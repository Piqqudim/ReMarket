import type { NextRequest } from "next/server";

type RateLimitConfig = {
  limit: number;
  windowMs: number;
};

type RateLimitState = {
  count: number;
  resetAt: number;
};

export type PublicRateLimitScope =
  | "categories"
  | "featured"
  | "search"
  | "recent-products"
  | "product-details"
  | "request-read"
  | "request-create"
  | "upload"
  | "admin-category-upload"
  | "contact-event"
  | "business-view-event"
  | "business-review-read"
  | "business-review-write"
  | "product-review-read"
  | "product-review-write"
  | "account-security"
  | "order-dispute"
  | "engagement-event"
  | "offer-write"
  | "coupon-check"
  | "group-buy"
  | "store-follow"
  | "signup"
  | "account-security-confirm"
  | "password-change"
  | "login";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
  headers: Headers;
};

const PUBLIC_RATE_LIMITS: Record<
  PublicRateLimitScope,
  RateLimitConfig
> = {
  categories: {
    limit: 60,
    windowMs: 60_000,
  },

  featured: {
    limit: 30,
    windowMs: 60_000,
  },

  search: {
    limit: 60,
    windowMs: 60_000,
  },


  "recent-products": {
    limit: 60,
    windowMs: 60_000,
  },

  "product-details": {
    limit: 60,
    windowMs: 60_000,
  },

  "request-read": {
    limit: 20,
    windowMs: 60_000,
  },

  "request-create": {
    limit: 5,
    windowMs: 60_000,
  },



  /*
   * A seller may upload up to 20 images
   * for one service listing.
   *
   * Allow 25 requests per five minutes to
   * accommodate the complete image gallery
   * and a small number of retries.
   */
  upload: {
    limit: 25,
    windowMs: 5 * 60_000,
  },

  "admin-category-upload": {
    limit: 15,
    windowMs: 5 * 60_000,
  },

  "contact-event": {
    limit: 30,
    windowMs: 60_000,
  },

  "business-view-event": {
    limit: 60,
    windowMs: 60_000,
  },

  "business-review-read": {
    limit: 60,
    windowMs: 60_000,
  },

  "business-review-write": {
    limit: 5,
    windowMs: 60_000,
  },

  "product-review-read": {
    limit: 60,
    windowMs: 60_000,
  },

  "product-review-write": {
    limit: 5,
    windowMs: 60_000,
  },

  // Email verification and password reset endpoints are deliberately tight.
  // The in-memory limiter is per deployment instance; token reuse/expiry is
  // additionally enforced in PostgreSQL.
  "account-security": {
    limit: 8,
    windowMs: 60_000,
  },

  "order-dispute": {
    limit: 5,
    windowMs: 60_000,
  },

  // Product view / add-to-cart / search-click beacons (ranking signals).
  "engagement-event": {
    limit: 120,
    windowMs: 60_000,
  },

  "offer-write": {
    limit: 10,
    windowMs: 60_000,
  },

  "coupon-check": {
    limit: 20,
    windowMs: 60_000,
  },

  "group-buy": {
    limit: 10,
    windowMs: 60_000,
  },

  "store-follow": {
    limit: 30,
    windowMs: 60_000,
  },

  // Public account creation and token-confirmation endpoints perform
  // password hashing or database writes; keep their request rates bounded.
  signup: {
    limit: 8,
    windowMs: 10 * 60_000,
  },

  "account-security-confirm": {
    limit: 10,
    windowMs: 60_000,
  },

  "password-change": {
    limit: 5,
    windowMs: 10 * 60_000,
  },

  // Credentials callbacks perform expensive password-hash verification.
  login: {
    limit: 10,
    windowMs: 5 * 60_000,
  },
};

/**
 * In-memory fixed-window rate limiter.
 *
 * This does not use Prisma or PostgreSQL.
 *
 * Limits are local to each running application
 * instance and are not shared globally across
 * Vercel instances.
 */
const store = new Map<string, RateLimitState>();

const MAX_STORE_ENTRIES = 10_000;
const CLEANUP_INTERVAL_MS = 30_000;

let nextCleanupAt = 0;

type RateLimitHeaderCollection =
  | Headers
  | Record<string, string | string[] | undefined>;

function readHeader(
  headers: RateLimitHeaderCollection,
  name: string,
): string | null {
  if (headers instanceof Headers) {
    return headers.get(name);
  }

  const value = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(value)) {
    return value[0]?.trim() || null;
  }

  return typeof value === "string" ? value.trim() || null : null;
}

function getClientIpFromHeaders(
  headers: RateLimitHeaderCollection,
): string {
  /*
   * Prefer the IP supplied by the hosting proxy.
   *
   * The deployment proxy must overwrite or sanitize
   * these headers to prevent client spoofing.
   */
  const realIp = readHeader(headers, "x-real-ip");
  if (realIp) return realIp;

  const forwardedFor = readHeader(headers, "x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) return firstIp;
  }

  return "unknown";
}

function cleanupExpiredEntries(now: number): void {
  for (const [key, state] of store) {
    if (state.resetAt <= now) {
      store.delete(key);
    }
  }
}

function cleanupExpiredEntriesIfDue(now: number): void {
  if (now < nextCleanupAt) {
    return;
  }

  nextCleanupAt = now + CLEANUP_INTERVAL_MS;

  cleanupExpiredEntries(now);
}

function enforceStoreLimit(): void {
  if (store.size <= MAX_STORE_ENTRIES) {
    return;
  }

  const entriesToRemove =
    store.size - MAX_STORE_ENTRIES;

  let removed = 0;

  for (const key of store.keys()) {
    store.delete(key);
    removed += 1;

    if (removed >= entriesToRemove) {
      break;
    }
  }
}

function makeHeaders(
  limit: number,
  remaining: number,
  resetAt: number,
  retryAfterSeconds: number
): Headers {
  const headers = new Headers();

  headers.set(
    "X-RateLimit-Limit",
    String(limit)
  );

  headers.set(
    "X-RateLimit-Remaining",
    String(Math.max(0, remaining))
  );

  headers.set(
    "X-RateLimit-Reset",
    String(Math.ceil(resetAt / 1000))
  );

  if (retryAfterSeconds > 0) {
    headers.set(
      "Retry-After",
      String(retryAfterSeconds)
    );
  }

  return headers;
}

function checkPublicRateLimitForIp(
  clientIp: string,
  scope: PublicRateLimitScope,
): RateLimitResult {
  const config = PUBLIC_RATE_LIMITS[scope];
  const now = Date.now();

  cleanupExpiredEntriesIfDue(now);

  const key = `${scope}:${clientIp}`;
  const existing = store.get(key);

  /*
   * Start a new fixed window when the client
   * has no existing bucket or the previous
   * window has expired.
   */
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + config.windowMs;
    const count = 1;

    store.set(key, {
      count,
      resetAt,
    });

    enforceStoreLimit();

    const remaining = Math.max(
      0,
      config.limit - count
    );

    return {
      allowed: true,
      limit: config.limit,
      remaining,
      resetAt,
      retryAfterSeconds: 0,
      headers: makeHeaders(
        config.limit,
        remaining,
        resetAt,
        0
      ),
    };
  }

  existing.count += 1;

  const remaining = Math.max(
    0,
    config.limit - existing.count
  );

  const allowed =
    existing.count <= config.limit;

  const retryAfterSeconds = allowed
    ? 0
    : Math.max(
        1,
        Math.ceil(
          (existing.resetAt - now) / 1000
        )
      );

  enforceStoreLimit();

  return {
    allowed,
    limit: config.limit,
    remaining,
    resetAt: existing.resetAt,
    retryAfterSeconds,
    headers: makeHeaders(
      config.limit,
      remaining,
      existing.resetAt,
      retryAfterSeconds
    ),
  };
}

/**
 * Apply a public rate limit using the headers from a standard NextRequest.
 * This remains the entry point used by ordinary Next.js route handlers.
 */
export function checkPublicRateLimit(
  request: NextRequest,
  scope: PublicRateLimitScope,
): RateLimitResult {
  return checkPublicRateLimitForIp(
    getClientIpFromHeaders(request.headers),
    scope,
  );
}

/**
 * Apply a public rate limit from NextAuth v4's Credentials authorize request.
 * NextAuth supplies request headers as a Node-style string record rather than
 * a Web Headers instance, so this adapter keeps throttling inside authorize
 * without wrapping or altering the App Router route handler.
 */
export function checkPublicRateLimitFromHeaders(
  headers: Record<string, string | string[] | undefined>,
  scope: PublicRateLimitScope,
): RateLimitResult {
  return checkPublicRateLimitForIp(
    getClientIpFromHeaders(headers),
    scope,
  );
}
