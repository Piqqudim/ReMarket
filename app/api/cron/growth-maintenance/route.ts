import { NextResponse } from "next/server";

import { cronGuard, cronNoStore } from "@/lib/cron-auth";
import { expireOpenTeams } from "@/lib/group-buy";
import { issueLateDeliveryCredits } from "@/lib/late-delivery";
import { expireStaleOffers } from "@/lib/offers";
import { recomputeSellerPerformance } from "@/lib/seller-performance";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

/**
 * Scheduled housekeeping for growth features: expire offers and group-buy
 * teams, recompute seller levels, and issue late-delivery credits. Seller
 * performance is refreshed whenever this job runs (typically hourly). Each step
 * runs independently so one failure doesn't block the others.
 */
async function handle(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  const results: Record<string, unknown> = {};
  const steps: Array<[string, () => Promise<unknown>]> = [
    ["expiredOffers", expireStaleOffers],
    ["expiredTeams", expireOpenTeams],
    ["sellerPerformance", () => recomputeSellerPerformance(300)],
    ["lateDeliveryCredits", () => issueLateDeliveryCredits(100)],
  ];
  for (const [name, step] of steps) {
    try {
      results[name] = await step();
    } catch (error) {
      console.error(`GROWTH_MAINTENANCE_${name.toUpperCase()}_ERROR:`, error);
      results[name] = { error: true };
    }
  }
  return NextResponse.json({ success: true, ...results }, { headers: cronNoStore });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
