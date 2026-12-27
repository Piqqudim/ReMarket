import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { readTextBodyLimited } from "@/lib/request-body";

const ALLOWED_PLATFORMS = [
  "WHATSAPP",
  "INSTAGRAM",
  "TIKTOK",
  "FACEBOOK",
  "PHONE",
  "DIRECTIONS",
] as const;

type ContactPlatform = (typeof ALLOWED_PLATFORMS)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function responseHeaders(rateHeaders: Headers): Headers {
  const headers = new Headers(rateHeaders);
  headers.set("Cache-Control", "no-store, max-age=0");
  headers.set("X-Content-Type-Options", "nosniff");
  return headers;
}

function jsonError(message: string, status: number, headers: Headers) {
  return NextResponse.json({ error: message }, { status, headers });
}

/**
 * Legacy contact-event endpoint retained for older clients.
 * It applies the same limits and request/business matching rules as
 * /api/events/contact so the compatibility path is not a weaker bypass.
 */
export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "contact-event");
  const headers = responseHeaders(limit.headers);
  if (!limit.allowed) {
    headers.set("Retry-After", String(limit.retryAfterSeconds));
    return jsonError("Too many contact events. Please try again shortly.", 429, headers);
  }

  const bodyResult = await readTextBodyLimited(request, 4 * 1024);
  if (!bodyResult.ok) {
    return jsonError(
      bodyResult.reason === "too_large" ? "Request body is too large." : "Invalid request body.",
      bodyResult.reason === "too_large" ? 413 : 400,
      headers,
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyResult.text);
  } catch {
    return jsonError("Invalid JSON body.", 400, headers);
  }

  if (!isRecord(body)) return jsonError("Invalid request body.", 400, headers);

  const businessId = typeof body.businessId === "string" ? body.businessId.trim() : "";
  const requestId = typeof body.requestId === "string" ? body.requestId.trim() || null : null;
  const platformValue = typeof body.platform === "string" ? body.platform.trim().toUpperCase() : "";

  if (!businessId || businessId.length > 100) {
    return jsonError("A valid business ID is required.", 400, headers);
  }
  if (body.requestId !== undefined && body.requestId !== null && (typeof body.requestId !== "string" || (requestId && requestId.length > 100))) {
    return jsonError("Invalid request ID.", 400, headers);
  }
  if (!ALLOWED_PLATFORMS.includes(platformValue as ContactPlatform)) {
    return jsonError("Invalid contact platform.", 400, headers);
  }

  try {
    const business = await prisma.business.findFirst({
      where: { id: businessId, status: "ACTIVE", deletedAt: null },
      select: { id: true },
    });
    if (!business) return jsonError("Business not found.", 404, headers);

    if (requestId) {
      const match = await prisma.match.findUnique({
        where: { requestId_businessId: { requestId, businessId } },
        select: { requestId: true, businessId: true },
      });
      if (!match) return jsonError("Business is not matched to this request.", 400, headers);
    }

    const event = await prisma.contactEvent.create({
      data: { businessId, requestId, platform: platformValue as ContactPlatform },
      select: { id: true, businessId: true, requestId: true, platform: true, createdAt: true },
    });

    return NextResponse.json({ success: true, event }, { status: 201, headers });
  } catch (error) {
    console.error("Legacy contact event error:", error);
    return jsonError("Unable to record contact event.", 500, headers);
  }
}
