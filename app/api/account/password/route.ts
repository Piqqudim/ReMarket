import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { verifyUserPassword, hashUserPassword } from "@/lib/password-hashing";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPasswordPolicyError } from "@/lib/password-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function PATCH(request: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (typeof userId !== "string" || !userId.trim()) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (!isRecord(body) || typeof body.currentPassword !== "string" || typeof body.newPassword !== "string") {
    return NextResponse.json({ error: "Enter your current password and a new password." }, { status: 400 });
  }
  const passwordError = getPasswordPolicyError(body.newPassword);
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });

  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, password: true, role: true } });
    if (!user || (user.role !== "BUYER" && user.role !== "SELLER")) {
      return NextResponse.json({ error: "This account cannot change its password here." }, { status: 403 });
    }
    const currentValid = await verifyUserPassword(body.currentPassword, user.password);
    if (!currentValid) return NextResponse.json({ error: "Your current password is incorrect." }, { status: 400 });
    if (await verifyUserPassword(body.newPassword, user.password)) {
      return NextResponse.json({ error: "Choose a password you have not used for this account." }, { status: 400 });
    }

    const now = new Date();
    const hash = await hashUserPassword(body.newPassword);
    const changed = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: user.id, password: user.password, role: user.role },
        data: { password: hash, passwordChangedAt: now },
      });
      if (updated.count !== 1) return false;
      await tx.accountSecurityToken.updateMany({
        where: { userId: user.id, type: "PASSWORD_RESET", consumedAt: null },
        data: { consumedAt: now },
      });
      return true;
    });
    if (!changed) return NextResponse.json({ error: "Your account changed while the password was being updated. Refresh and try again." }, { status: 409 });
    return NextResponse.json({ message: "Password updated. Sign in again using your new password.", loginUrl: user.role === "SELLER" ? "/seller/login" : "/buyer/login" }, {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("ACCOUNT_PASSWORD_CHANGE_ERROR:", error);
    return NextResponse.json({ error: "Unable to update your password right now." }, { status: 500 });
  }
}
