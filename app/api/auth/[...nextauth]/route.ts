import NextAuth from "next-auth";
import { NextRequest, NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { checkPublicRateLimit } from "@/lib/rate-limit";

const handler = NextAuth(authOptions);

export const GET = handler;

export async function POST(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const credentialsAttempt =
    pathname.endsWith("/callback/credentials") ||
    pathname.endsWith("/signin/credentials");

  if (credentialsAttempt) {
    const limit = checkPublicRateLimit(request, "login");
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "TooManyRequests", message: "Too many sign-in attempts. Please try again shortly." },
        {
          status: 429,
          headers: {
            ...Object.fromEntries(limit.headers.entries()),
            "Cache-Control": "no-store",
            "Retry-After": String(limit.retryAfterSeconds),
          },
        },
      );
    }
  }

  return handler(request);
}
