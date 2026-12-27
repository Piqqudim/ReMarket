import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const cronNoStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };

/** Same Bearer CRON_SECRET check the existing cron routes use. */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const authorization = request.headers.get("authorization") ?? "";
  if (!secret || !authorization.startsWith("Bearer ")) return false;
  const supplied = authorization.slice("Bearer ".length).trim();
  const expectedBytes = Buffer.from(secret, "utf8");
  const suppliedBytes = Buffer.from(supplied, "utf8");
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

/** Returns an error response when the request is not an authorised cron call. */
export function cronGuard(request: Request): NextResponse | null {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503, headers: cronNoStore });
  }
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: cronNoStore });
  }
  return null;
}
