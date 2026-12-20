/**
 * ReMarket listing ranking ("Best Match").
 *
 * Modelled on how eBay's Cassini engine thinks: a product ranks well when it
 * is (1) relevant to what the buyer asked for, (2) a complete, purchasable
 * listing, (3) sold by a reliable seller, (4) something buyers actually click,
 * cart and buy, and (5) close to the buyer. Pure functions only, so the same
 * scoring runs in search, category pages and feeds, and is easy to test.
 */

export type RankingSignals = {
  /** 0..1 text relevance from the search layer. Use 1 for browse pages. */
  relevance: number;
  availability: "AVAILABLE" | "ASK_SELLER" | "UNAVAILABLE";
  stockQuantity: number | null;
  price: number | null;
  originalPrice?: number | null;
  imageCount: number;
  descriptionLength: number;
  hasShippingMeasurements: boolean;
  rating: number | null;
  reviewCount: number;
  sellerVerified: boolean;
  /** 0..1 seller reliability from lib/seller-performance. null = no history yet. */
  sellerScore?: number | null;
  /** Rolling 30-day engagement counts (see ProductEngagementDaily). */
  views30d?: number;
  carts30d?: number;
  orders30d?: number;
  createdAt: Date | string;
  /** Kilometres from the buyer, when known. */
  distanceKm?: number | null;
  /** Paid boost (promoted listing). Capped so ads can't beat relevance. */
  promotedBoost?: number;
};

const WEIGHTS = {
  relevance: 0.34,
  listingQuality: 0.14,
  availability: 0.12,
  rating: 0.1,
  seller: 0.1,
  engagement: 0.12,
  freshness: 0.04,
  distance: 0.04,
} as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function availabilityScore(signals: Pick<RankingSignals, "availability" | "stockQuantity">): number {
  if (signals.availability === "UNAVAILABLE") return 0;
  if (signals.stockQuantity !== null && signals.stockQuantity <= 0) return 0;
  return signals.availability === "AVAILABLE" ? 1 : 0.6;
}

export function listingQualityScore(signals: RankingSignals): number {
  let score = 0;
  if (signals.imageCount >= 1) score += 0.3;
  if (signals.imageCount >= 3) score += 0.1;
  if (typeof signals.price === "number" && signals.price > 0) score += 0.25;
  if (signals.descriptionLength >= 80) score += 0.15;
  if (signals.hasShippingMeasurements) score += 0.2;
  return clamp01(score);
}

/**
 * Bayesian average: a 5.0 from one review should not beat a 4.7 from fifty.
 * Unrated products sit at the neutral prior (3.8/5) instead of the bottom.
 */
export function ratingScore(rating: number | null, reviewCount: number): number {
  const priorMean = 3.8;
  const priorWeight = 4;
  const count = Math.max(0, reviewCount);
  const mean = typeof rating === "number" && count > 0 ? rating : priorMean;
  const bayes = (mean * count + priorMean * priorWeight) / (count + priorWeight);
  return clamp01((bayes - 1) / 4);
}

export function sellerScoreComponent(verified: boolean, sellerScore: number | null | undefined): number {
  const base = typeof sellerScore === "number" ? clamp01(sellerScore) : 0.6;
  return clamp01(base * 0.8 + (verified ? 0.2 : 0));
}

/**
 * Conversion-weighted engagement on a log scale so one viral item can't
 * dominate. Orders count most, then add-to-cart, then views.
 */
export function engagementScore(views = 0, carts = 0, orders = 0): number {
  const weighted = Math.max(0, views) + Math.max(0, carts) * 8 + Math.max(0, orders) * 25;
  return clamp01(Math.log10(1 + weighted) / 3);
}

export function freshnessScore(createdAt: Date | string, now = Date.now()): number {
  const time = typeof createdAt === "string" ? Date.parse(createdAt) : createdAt.getTime();
  if (!Number.isFinite(time)) return 0.5;
  const ageDays = Math.max(0, (now - time) / 86_400_000);
  return clamp01(Math.exp(-ageDays / 45));
}

export function distanceScore(distanceKm: number | null | undefined): number {
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm)) return 0.5;
  // 0 km -> 1, 10 km -> ~0.5, 40 km -> ~0.2
  return clamp01(1 / (1 + distanceKm / 10));
}

export function rankingScore(signals: RankingSignals, now = Date.now()): number {
  const available = availabilityScore(signals);
  const score =
    WEIGHTS.relevance * clamp01(signals.relevance) +
    WEIGHTS.listingQuality * listingQualityScore(signals) +
    WEIGHTS.availability * available +
    WEIGHTS.rating * ratingScore(signals.rating, signals.reviewCount) +
    WEIGHTS.seller * sellerScoreComponent(signals.sellerVerified, signals.sellerScore) +
    WEIGHTS.engagement * engagementScore(signals.views30d, signals.carts30d, signals.orders30d) +
    WEIGHTS.freshness * freshnessScore(signals.createdAt, now) +
    WEIGHTS.distance * distanceScore(signals.distanceKm);

  // Out-of-stock items stay findable but sink below anything buyable.
  const stockPenalty = available === 0 ? 0.5 : 1;
  const boost = Math.min(0.08, Math.max(0, signals.promotedBoost ?? 0));
  return score * stockPenalty + boost;
}

export function rankBy<T>(items: T[], toSignals: (item: T) => RankingSignals, now = Date.now()): T[] {
  return items
    .map((item, index) => ({ item, index, score: rankingScore(toSignals(item), now) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}
