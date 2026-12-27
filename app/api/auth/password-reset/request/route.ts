import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { issueAccountSecurityToken } from "@/lib/account-security";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { readTextBodyLimited } from "@/lib/request-body";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store, max-age=0" };
const genericMessage = "If an eligible ReMarket account uses that email address, password reset instructions will be sent.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "account-security");
  if (!limit.allowed) {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }

  const bodyResult = await readTextBodyLimited(request, 8 * 1024);
  if (!bodyResult.ok) {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }

  let body: unknown;
  try { body = JSON.parse(bodyResult.text); } catch { return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore }); }
  if (!isRecord(body) || typeof body.email !== "string") {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }
  const email = body.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
    return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, role: true, accountStatus: true },
    });
    if (user && (user.role === "BUYER" || user.role === "SELLER") && user.accountStatus === "ACTIVE") {
      const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const [recentCount, latest] = await Promise.all([
        prisma.accountSecurityToken.count({ where: { userId: user.id, type: "PASSWORD_RESET", createdAt: { gte: hourAgo } } }),
        prisma.accountSecurityToken.findFirst({ where: { userId: user.id, type: "PASSWORD_RESET" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      ]);
      const cooldownPassed = !latest || Date.now() - latest.createdAt.getTime() >= 60_000;
      if (recentCount < 5 && cooldownPassed) {
        try {
          await issueAccountSecurityToken({ userId: user.id, email: user.email, name: user.name, type: "PASSWORD_RESET" });
        } catch (emailError) {
          console.error("PASSWORD_RESET_EMAIL_SEND_ERROR:", emailError);
        }
      }
    }
  } catch (error) {
    console.error("PASSWORD_RESET_REQUEST_ERROR:", error);
  }

  return NextResponse.json({ message: genericMessage }, { status: 200, headers: noStore });
}
