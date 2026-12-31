import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { hashUserPassword, isVersionedPasswordHash, verifyUserPassword } from "./password-hashing";

import { prisma } from "./prisma";
import { checkPublicRateLimitFromHeaders } from "./rate-limit";

const VALID_ROLES = ["ADMIN", "SELLER", "BUYER"] as const;
type AuthRole = (typeof VALID_ROLES)[number];
type AuthError = "ACCOUNT_SUSPENDED" | "ACCOUNT_UNAVAILABLE" | "INVALID_AUTHENTICATION";

type AuthToken = {
  id?: unknown;
  role?: unknown;
  authError?: AuthError;
  passwordChangedAt?: number;
  sub?: string;
  name?: string | null;
  email?: string | null;
  picture?: string | null;
  [key: string]: unknown;
};

function isAuthRole(value: unknown): value is AuthRole {
  return typeof value === "string" && VALID_ROLES.includes(value as AuthRole);
}

/**
 * Return a session without an authenticated identity.
 * NextAuth v4's JWT callback must return a token, so invalidated sessions are
 * represented by removing identity claims and exposing only the expiry.
 */
function unauthenticatedSession(session: { expires: string }) {
  return { expires: session.expires };
}

function clearTokenIdentity(token: AuthToken, reason: AuthError) {
  delete token.id;
  delete token.role;
  delete token.sub;
  delete token.name;
  delete token.email;
  delete token.picture;
  delete token.passwordChangedAt;
  token.authError = reason;
}

export const authOptions: NextAuthOptions = {
  // ReMarket uses credentials authentication and stores the session in a JWT.
  session: { strategy: "jwt" },

  // Buyer and seller login pages are separate. Admin pages are routed to
  // /admin/login by the admin-only proxy, while this is the generic fallback.
  pages: {
    signIn: "/buyer/login",
  },

  providers: [
    CredentialsProvider({
      id: "credentials",
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        // Enforce login throttling inside Credentials authorize. This keeps the
        // NextAuth App Router handler untouched and uses the request headers
        // exposed by the v4 CredentialsProvider contract.
        const loginRateLimit = checkPublicRateLimitFromHeaders(
          request.headers ?? {},
          "login",
        );

        if (!loginRateLimit.allowed) {
          const waitMinutes = Math.max(
            1,
            Math.ceil(loginRateLimit.retryAfterSeconds / 60),
          );
          const rateLimitError = new Error(
            `Too many sign-in attempts. Please try again in ${waitMinutes} minute${waitMinutes === 1 ? "" : "s"}.`,
          );
          rateLimitError.name = "TooManyLoginAttempts";
          throw rateLimitError;
        }

        if (
          typeof credentials?.email !== "string" ||
          typeof credentials.password !== "string" ||
          !credentials.email.trim() ||
          !credentials.password
        ) {
          return null;
        }

        const email = credentials.email.trim().toLowerCase();
        const user = await prisma.user.findUnique({
          where: { email },
          select: {
            id: true,
            email: true,
            password: true,
            name: true,
            role: true,
            accountStatus: true,
            emailVerifiedAt: true,
            passwordChangedAt: true,
          },
        });

        if (!user || !isAuthRole(user.role)) return null;

        const passwordValid = await verifyUserPassword(
          credentials.password,
          user.password,
        );

        if (!passwordValid) return null;

        // Upgrade an existing legacy bcrypt hash after successful login. The
        // conditional update avoids overwriting a concurrent password change.
        if (!isVersionedPasswordHash(user.password)) {
          try {
            const upgradedHash = await hashUserPassword(credentials.password);
            await prisma.user.updateMany({
              where: { id: user.id, password: user.password },
              data: { password: upgradedHash },
            });
          } catch (upgradeError) {
            console.error("LEGACY_PASSWORD_HASH_UPGRADE_ERROR:", upgradeError);
          }
        }

        // New buyer/seller accounts must verify their email before login.
        // Existing accounts are backfilled as verified by the additive SQL migration.
        if ((user.role === "BUYER" || user.role === "SELLER") && !user.emailVerifiedAt) {
          return null;
        }

        // Suspended buyer and seller accounts cannot start new sessions.
        // Keep the project's existing admin-account policy unchanged.
        if (
          (user.role === "BUYER" || user.role === "SELLER") &&
          user.accountStatus !== "ACTIVE"
        ) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name ?? undefined,
          role: user.role,
          passwordChangedAt: user.passwordChangedAt?.getTime() ?? 0,
        };
      },
    }),
  ],

  callbacks: {
    async jwt({ token, user }) {
      const authToken = token as typeof token & AuthToken;

      if (user) {
        // The CredentialsProvider returns the user's database ID and role.
        const authenticatedUser = user as typeof user & {
          id?: unknown;
          role?: unknown;
          passwordChangedAt?: unknown;
        };

        if (
          typeof authenticatedUser.id !== "string" ||
          !authenticatedUser.id.trim() ||
          !isAuthRole(authenticatedUser.role)
        ) {
          clearTokenIdentity(authToken, "INVALID_AUTHENTICATION");
          return authToken;
        }

        authToken.id = authenticatedUser.id;
        authToken.role = authenticatedUser.role;
        authToken.sub = authenticatedUser.id;
        authToken.passwordChangedAt =
          typeof authenticatedUser.passwordChangedAt === "number" &&
          Number.isFinite(authenticatedUser.passwordChangedAt)
            ? authenticatedUser.passwordChangedAt
            : 0;
        delete authToken.authError;
      }

      const userId = typeof authToken.id === "string" ? authToken.id : null;
      const role = authToken.role;

      // Re-check buyer and seller account status and role whenever NextAuth
      // evaluates the JWT. This prevents a suspended or role-changed account
      // from continuing to use an old browser session.
      if (userId && (role === "BUYER" || role === "SELLER")) {
        const account = await prisma.user.findUnique({
          where: { id: userId },
          select: {
            role: true,
            accountStatus: true,
            passwordChangedAt: true,
            emailVerifiedAt: true,
          },
        });

        const passwordChangedAtAtLogin =
          typeof authToken.passwordChangedAt === "number" &&
          Number.isFinite(authToken.passwordChangedAt)
            ? authToken.passwordChangedAt
            : 0;
        const currentPasswordChangedAt = account?.passwordChangedAt?.getTime() ?? 0;
        const passwordWasChangedAfterLogin =
          currentPasswordChangedAt !== passwordChangedAtAtLogin;

        if (
          !account ||
          account.role !== role ||
          account.accountStatus !== "ACTIVE" ||
          !account.emailVerifiedAt ||
          passwordWasChangedAfterLogin
        ) {
          clearTokenIdentity(
            authToken,
            account?.accountStatus === "SUSPENDED"
              ? "ACCOUNT_SUSPENDED"
              : "ACCOUNT_UNAVAILABLE",
          );
        }
      }

      return authToken;
    },

    async session({ session, token }) {
      const authToken = token as typeof token & AuthToken;

      if (
        authToken.authError ||
        typeof authToken.id !== "string" ||
        !authToken.id.trim() ||
        !isAuthRole(authToken.role)
      ) {
        return unauthenticatedSession(session) as typeof session;
      }

      // Build the user object rather than relying on session.user being
      // present, and add the custom ID and role claims used by ReMarket's
      // buyer, seller and admin authorisation helpers.
      const existingUser = session.user ? { ...session.user } : {};

      return {
        ...session,
        user: {
          ...existingUser,
          id: authToken.id,
          role: authToken.role,
        },
      } as typeof session;
    },
  },
};
