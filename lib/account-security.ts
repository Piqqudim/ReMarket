import { createHash, randomBytes } from "node:crypto";
import { AccountSecurityTokenType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendNotificationEmail } from "@/lib/email-notifications";

export type AccountTokenType = "EMAIL_VERIFICATION" | "PASSWORD_RESET";

const TOKEN_BYTES = 32;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;

export function hashAccountSecurityToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function getAppBaseUrl(): URL {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim();
  if (!configured) throw new Error("Set NEXT_PUBLIC_APP_URL or NEXTAUTH_URL to send account security emails.");
  const url = new URL(configured);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("The ReMarket application URL must use HTTPS.");
  }
  return url;
}

export async function issueAccountSecurityToken(input: {
  userId: string;
  email: string;
  name?: string | null;
  type: AccountTokenType;
}): Promise<{ expiresAt: Date }> {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const tokenHash = hashAccountSecurityToken(token);
  const now = new Date();
  const ttl = input.type === "EMAIL_VERIFICATION"
    ? EMAIL_VERIFICATION_TTL_MS
    : PASSWORD_RESET_TTL_MS;
  const expiresAt = new Date(now.getTime() + ttl);
  const tokenType = input.type as AccountSecurityTokenType;

  // Invalidate previous outstanding tokens of this type, but retain their
  // hashes and timestamps so abuse/rate-limit checks can still inspect them.
  await prisma.$transaction(async (tx) => {
    await tx.accountSecurityToken.updateMany({
      where: { userId: input.userId, type: tokenType, consumedAt: null },
      data: { consumedAt: now },
    });
    await tx.accountSecurityToken.create({
      data: { userId: input.userId, type: tokenType, tokenHash, expiresAt },
    });
  });

  const path = input.type === "EMAIL_VERIFICATION"
    ? `/verify-email?token=${encodeURIComponent(token)}`
    : `/reset-password?token=${encodeURIComponent(token)}`;
  // Validate the configured absolute app URL before issuing the email link.
  // sendNotificationEmail resolves the same safe relative path for delivery.
  getAppBaseUrl();
  const isVerification = input.type === "EMAIL_VERIFICATION";
  const subject = isVerification ? "Verify your ReMarket email address" : "Reset your ReMarket password";
  const greeting = input.name?.trim() ? `Hello ${input.name.trim()},` : "Hello,";
  const message = isVerification
    ? `${greeting}\n\nConfirm that you can access this email address by opening the verification link below. This link expires in 24 hours and can only be used once.\n\nIf you did not create a ReMarket account, you can ignore this email.`
    : `${greeting}\n\nA request was made to reset your ReMarket password. Use the link below within 60 minutes. The link can only be used once.\n\nIf you did not request a password reset, ignore this email and your password will remain unchanged.`;

  await sendNotificationEmail({
    to: input.email,
    title: subject,
    message,
    href: path,
    idempotencyKey: `account-security:${input.type}:${input.userId}:${tokenHash}`,
  });

  return { expiresAt };
}

export async function confirmEmailVerificationToken(rawToken: string): Promise<{
  id: string;
  email: string;
  role: string;
} | null> {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(rawToken)) return null;
  const tokenHash = hashAccountSecurityToken(rawToken);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const token = await tx.accountSecurityToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, type: true, expiresAt: true, consumedAt: true },
    });
    if (!token || token.type !== AccountSecurityTokenType.EMAIL_VERIFICATION || token.consumedAt || token.expiresAt <= now) {
      return null;
    }

    const claimed = await tx.accountSecurityToken.updateMany({
      where: { id: token.id, type: AccountSecurityTokenType.EMAIL_VERIFICATION, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (claimed.count !== 1) return null;

    const user = await tx.user.findUnique({
      where: { id: token.userId },
      select: { id: true, email: true, role: true, emailVerifiedAt: true },
    });
    if (!user || (user.role !== "BUYER" && user.role !== "SELLER")) return null;

    if (!user.emailVerifiedAt) {
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } });
    }
    await tx.accountSecurityToken.updateMany({
      where: { userId: user.id, type: AccountSecurityTokenType.EMAIL_VERIFICATION, consumedAt: null },
      data: { consumedAt: now },
    });

    return { id: user.id, email: user.email, role: user.role };
  });
}
