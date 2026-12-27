import { NextRequest, NextResponse } from "next/server";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { readTextBodyLimited } from "@/lib/request-body";
import { hashUserPassword } from "@/lib/password-hashing";
import { prisma } from "@/lib/prisma";
import { hashAccountSecurityToken } from "@/lib/account-security";
import { getPasswordPolicyError } from "@/lib/password-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  const limit = checkPublicRateLimit(request, "account-security-confirm");
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many reset attempts. Please try again shortly." },
      { status: 429, headers: { ...Object.fromEntries(limit.headers.entries()), "Cache-Control": "no-store", "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const bodyResult = await readTextBodyLimited(request, 8 * 1024);
  if (!bodyResult.ok) {
    return NextResponse.json(
      { error: bodyResult.reason === "too_large" ? "Request body is too large." : "Invalid request." },
      { status: bodyResult.reason === "too_large" ? 413 : 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try { body = JSON.parse(bodyResult.text); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: { "Cache-Control": "no-store" } }); }
  if (!isRecord(body) || typeof body.token !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ error: "A valid reset token and new password are required." }, { status: 400 });
  }

  const passwordError = getPasswordPolicyError(body.password);
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(body.token)) {
    return NextResponse.json({ error: "This password reset link is invalid or expired." }, { status: 400 });
  }

  try {
    const tokenHash = hashAccountSecurityToken(body.token);
    const now = new Date();
    const token = await prisma.accountSecurityToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, type: true, expiresAt: true, consumedAt: true },
    });
    if (!token || token.type !== "PASSWORD_RESET" || token.consumedAt || token.expiresAt <= now) {
      return NextResponse.json({ error: "This password reset link is invalid, expired or already used." }, { status: 400 });
    }

    const eligibleUser = await prisma.user.findUnique({
      where: { id: token.userId },
      select: { id: true, role: true, accountStatus: true },
    });
    if (!eligibleUser || (eligibleUser.role !== "BUYER" && eligibleUser.role !== "SELLER") || eligibleUser.accountStatus !== "ACTIVE") {
      return NextResponse.json({ error: "This reset link is no longer valid for the account." }, { status: 400 });
    }

    const passwordHash = await hashUserPassword(body.password);
    const result = await prisma.$transaction(async (tx) => {
      const claimed = await tx.accountSecurityToken.updateMany({
        where: { id: token.id, userId: token.userId, type: "PASSWORD_RESET", consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) return false;

      const updatedUser = await tx.user.updateMany({
        where: { id: token.userId, role: eligibleUser.role, accountStatus: "ACTIVE" },
        data: { password: passwordHash, passwordChangedAt: now },
      });
      if (updatedUser.count !== 1) return false;

      // A password reset invalidates every other outstanding reset link.
      await tx.accountSecurityToken.updateMany({
        where: { userId: token.userId, type: "PASSWORD_RESET", consumedAt: null },
        data: { consumedAt: now },
      });
      return true;
    });

    if (!result) return NextResponse.json({ error: "This password reset link has already been used." }, { status: 400 });
    return NextResponse.json({ message: "Your password has been reset. Sign in with your new password." }, {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("PASSWORD_RESET_CONFIRM_ERROR:", error);
    return NextResponse.json({ error: "Unable to reset your password right now. Please try again." }, { status: 500 });
  }
}
