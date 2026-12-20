import type { NextRequest } from "next/server";

import { json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { recordEngagement } from "@/lib/engagement";
import { checkPublicRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const KINDS = { view: "views", search_click: "searchClicks" } as const;

/**
 * POST { productId, kind: "view" | "search_click" } — anonymous beacon.
 * Add-to-cart and paid orders are recorded server-side, so they can't be faked
 * from here. The client de-duplicates views per browser session.
 */
export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "engagement-event");
  if (!limit.allowed) return json({ ok: false }, 202);
  const body = await readJsonBody(request);
  const productId = validId(body?.productId, 64);
  const kind = typeof body?.kind === "string" && body.kind in KINDS ? KINDS[body.kind as keyof typeof KINDS] : null;
  if (!productId || !kind) return jsonError("Invalid event.", 400);
  await recordEngagement(productId, kind);
  return json({ ok: true }, 202);
}
