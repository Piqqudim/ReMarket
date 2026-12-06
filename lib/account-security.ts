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

  const path = input.type === "EMAIL_VERIFICATION"
    ? `/verify-email?token=${encodeURIComponent(token)}`
    : `/reset-password?token=${encodeURIComponent(token)}`;

  // Validate all locally-checkable delivery configuration before writing a
  // token. This avoids invalidating an existing link when the deployment is
  // missing its sender or application URL configuration.
  getAppBaseUrl();
  if (!process.env.RESEND_API_KEY?.trim() || !process.env.EMAIL_FROM?.trim()) {
    throw new Error("Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.");
  }

  // Store the new token without consuming older live tokens yet. If Resend
  // rejects the message, the new token is consumed and any previous valid
  // link remains usable.
  await prisma.accountSecurityToken.create({
    data: { userId: input.userId, type: tokenType, tokenHash, expiresAt },
  });
  const isVerification = input.type === "EMAIL_VERIFICATION";
  const subject = isVerification ? "Verify your ReMarket email address" : "Reset your ReMarket password";
  const greeting = input.name?.trim() ? `Hello ${input.name.trim()},` : "Hello,";
  const message = isVerification
    ? `${greeting}\n\nConfirm that you can access this email address by opening the verification link below. This link expires in 24 hours and can only be used once.\n\nIf you did not create a ReMarket account, you can ignore this email.`
    : `${greeting}\n\nA request was made to reset your ReMarket password. Use the link below within 60 minutes. The link can only be used once.\n\nIf you did not request a password reset, ignore this email and your password will remain unchanged.`;

  try {
    await sendNotificationEmail({
      to: input.email,
      title: subject,
      message,
      href: path,
      idempotencyKey: `account-security:${input.type}:${input.userId}:${tokenHash}`,
    });
  } catch (error) {
    // Do not leave a usable token in the database when the email provider
    // rejects the message. Previous unexpired tokens remain untouched.
    await prisma.accountSecurityToken.updateMany({
      where: { tokenHash, consumedAt: null },
      data: { consumedAt: new Date() },
    }).catch((cleanupError) => {
      console.error("ACCOUNT_SECURITY_TOKEN_CLEANUP_ERROR:", cleanupError);
    });
    throw error;
  }

  // Only after the provider accepts the new message do we invalidate older
  // tokens of the same type. The raw token is never stored in the database.
  await prisma.accountSecurityToken.updateMany({
    where: {
      userId: input.userId,
      type: tokenType,
      consumedAt: null,
      tokenHash: { not: tokenHash },
    },
    data: { consumedAt: new Date() },
  }).catch((error) => {
    // The newly sent token remains valid. Older tokens may remain valid too,
    // but confirmation consumes every outstanding token for that account.
    // Do not report a provider-accepted message as a delivery failure solely
    // because this best-effort cleanup failed.
    console.error("ACCOUNT_SECURITY_OLD_TOKEN_CLEANUP_ERROR:", error);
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
