import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";

import { prisma } from "./prisma";

const VALID_ROLES = ["ADMIN", "SELLER", "BUYER"] as const;
type AuthRole = (typeof VALID_ROLES)[number];
type AuthError = "ACCOUNT_SUSPENDED" | "ACCOUNT_UNAVAILABLE" | "INVALID_AUTHENTICATION";

type AuthToken = {
  id?: unknown;
  role?: unknown;
  authError?: AuthError;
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
      async authorize(credentials) {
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
          },
        });

        if (!user || !isAuthRole(user.role)) return null;

        const passwordValid = await bcrypt.compare(
          credentials.password,
          user.password,
        );

        if (!passwordValid) return null;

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
          },
        });

        if (
          !account ||
          account.role !== role ||
          account.accountStatus !== "ACTIVE"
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
