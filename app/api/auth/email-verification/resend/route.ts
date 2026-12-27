import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { issueAccountSecurityToken } from "@/lib/account-security";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { readTextBodyLimited } from "@/lib/request-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store, max-age=0" };
const genericMessage = "If an unverified ReMarket account uses that address, the verification request has been processed. You may need to wait before requesting another message.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "account-security");
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many requests. Please try again shortly." }, {
      status: 429,
      headers: { ...Object.fromEntries(limit.headers.entries()), ...noStore },
    });
  }

  const bodyResult = await readTextBodyLimited(request, 8 * 1024);
  if (!bodyResult.ok) {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }

  let body: unknown;
  try { body = JSON.parse(bodyResult.text); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore }); }
  if (!isRecord(body) || typeof body.email !== "string") {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }

  const email = body.email.trim().toLowerCase();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, role: true, emailVerifiedAt: true },
    });

    if (user && (user.role === "BUYER" || user.role === "SELLER") && !user.emailVerifiedAt) {
      const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const [recentCount, latest] = await Promise.all([
        prisma.accountSecurityToken.count({ where: { userId: user.id, type: "EMAIL_VERIFICATION", createdAt: { gte: hourAgo } } }),
        prisma.accountSecurityToken.findFirst({ where: { userId: user.id, type: "EMAIL_VERIFICATION" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      ]);
      const resendCooldownPassed = !latest || Date.now() - latest.createdAt.getTime() >= 60_000;
      if (recentCount < 5 && resendCooldownPassed) {
        try {
          await issueAccountSecurityToken({ userId: user.id, email: user.email, name: user.name, type: "EMAIL_VERIFICATION" });
        } catch (emailError) {
          console.error("EMAIL_VERIFICATION_RESEND_ERROR:", emailError);
          return NextResponse.json(
            { error: "We could not send the verification email. Please try again later." },
            { status: 503, headers: { ...noStore, "Retry-After": "60" } },
          );
        }
      }
    }
  } catch (error) {
    console.error("EMAIL_VERIFICATION_RESEND_LOOKUP_ERROR:", error);
    return NextResponse.json(
      { error: "We could not process the verification request. Please try again later." },
      { status: 503, headers: { ...noStore, "Retry-After": "60" } },
    );
  }

  return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
}
