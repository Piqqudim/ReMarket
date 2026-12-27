import { NextRequest, NextResponse } from "next/server";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { readTextBodyLimited } from "@/lib/request-body";

import { prisma } from "@/lib/prisma";
import { getPasswordPolicyError } from "@/lib/password-policy";
import { issueAccountSecurityToken } from "@/lib/account-security";
import { hashUserPassword } from "@/lib/password-hashing";
import {
  attachReferralAtSignup,
  ReferralServiceError,
} from "@/lib/referrals";

const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 320;
const MAX_REQUEST_BODY_SIZE = 32 * 1024;

function cleanString(value: unknown): string {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function jsonHeaders() {
  return {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
}

function isPrismaUniqueConstraintError(
  error: unknown
): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

export async function POST(request: NextRequest) {
  const rateLimit = checkPublicRateLimit(request, "signup");
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many sign-up attempts. Please try again later." },
      { status: 429, headers: { ...Object.fromEntries(rateLimit.headers.entries()), ...jsonHeaders(), "Retry-After": String(rateLimit.retryAfterSeconds) } },
    );
  }

  try {
    /*
     * -----------------------------------------
     * REQUEST SIZE
     * -----------------------------------------
     */

    const bodyResult = await readTextBodyLimited(request, MAX_REQUEST_BODY_SIZE);
    if (!bodyResult.ok) {
      return NextResponse.json(
        { error: bodyResult.reason === "too_large" ? "Request body is too large." : "Invalid request body." },
        { status: bodyResult.reason === "too_large" ? 413 : 400, headers: jsonHeaders() },
      );
    }

    /*
     * -----------------------------------------
     * PARSE REQUEST BODY
     * -----------------------------------------
     */

    let body: unknown;
    try {
      body = JSON.parse(bodyResult.text);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    if (!isRecord(body)) {
      return NextResponse.json(
        {
          error: "Invalid request body.",
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    /*
     * -----------------------------------------
     * READ INPUTS
     * -----------------------------------------
     */

    const name = cleanString(body.name);

    const email = cleanString(body.email)
      .toLowerCase();

    /*
     * Do not trim passwords. Spaces may be
     * an intentional part of the password.
     */
    const password =
      typeof body.password === "string"
        ? body.password
        : "";

    /*
     * -----------------------------------------
     * VALIDATE NAME
     * -----------------------------------------
     */

    if (!name) {
      return NextResponse.json(
        {
          error: "Name is required.",
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    if (name.length > MAX_NAME_LENGTH) {
      return NextResponse.json(
        {
          error: "Name is too long.",
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    /*
     * -----------------------------------------
     * VALIDATE EMAIL
     * -----------------------------------------
     */

    if (!email) {
      return NextResponse.json(
        {
          error: "Email address is required.",
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    if (email.length > MAX_EMAIL_LENGTH) {
      return NextResponse.json(
        {
          error: "Email address is too long.",
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    if (!isValidEmail(email)) {
      return NextResponse.json(
        {
          error: "Enter a valid email address.",
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    /*
     * -----------------------------------------
     * VALIDATE PASSWORD
     * -----------------------------------------
     */

    const passwordError = getPasswordPolicyError(password);
    if (passwordError) {
      return NextResponse.json(
        { error: passwordError },
        { status: 400, headers: jsonHeaders() }
      );
    }

    /*
     * -----------------------------------------
     * CHECK EXISTING ACCOUNT
     * -----------------------------------------
     *
     * This check provides a friendly response.
     * The database unique constraint still protects
     * against concurrent duplicate signup requests.
     */

    const existingUser =
      await prisma.user.findUnique({
        where: {
          email,
        },

        select: {
          id: true,
        },
      });

    if (existingUser) {
      return NextResponse.json(
        {
          error:
            "An account with this email already exists.",
        },
        {
          status: 409,
          headers: jsonHeaders(),
        }
      );
    }

    /*
     * -----------------------------------------
     * HASH PASSWORD
     * -----------------------------------------
     */

    const hashedPassword = await hashUserPassword(password);

    /*
     * -----------------------------------------
     * CREATE BUYER AND ATTRIBUTE REFERRAL
     * -----------------------------------------
     *
     * The new account and its referral attribution
     * are created inside the same transaction.
     *
     * If a supplied referral code is invalid,
     * attachReferralAtSignup throws and the
     * transaction rolls back.
     *
     * Referral codes are optional. Ordinary buyer
     * signup continues to work without one.
     *
     * The role is set on the server. A client cannot
     * create an administrator by supplying another role.
     */

    const user = await prisma.$transaction(
      async (tx) => {
        const createdUser = await tx.user.create({
          data: {
            name,
            email,
            password: hashedPassword,
            role: "BUYER",
          },

          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        });

        await attachReferralAtSignup(
          tx,
          body.referralCode,
          {
            id: createdUser.id,
            role: createdUser.role,
          }
        );

        return createdUser;
      }
    );


    // New buyer/seller accounts remain unable to sign in until the email
    // address is verified. If delivery fails, the account remains safely
    // pending and the user can request another message from the verify page.
    let verificationEmailSent = false;
    try {
      await issueAccountSecurityToken({
        userId: user.id,
        email: user.email,
        name: user.name,
        type: "EMAIL_VERIFICATION",
      });
      verificationEmailSent = true;
    } catch (emailError) {
      console.error("ACCOUNT_VERIFICATION_EMAIL_SEND_ERROR:", emailError);
    }

    /*
     * -----------------------------------------
     * SUCCESS
     * -----------------------------------------
     *
     * Preserve the existing behavior: the buyer
     * signs in separately after signup.
     *
     * Never return the password or password hash.
     */

    return NextResponse.json(
      {
        message: verificationEmailSent
          ? "Buyer account created. Check your email to verify it before signing in."
          : "Buyer account created, but we could not send the verification email. Use the resend option on the verification page.",
        verificationRequired: true,
        verificationEmailSent,
        user,
      },
      {
        status: 201,
        headers: jsonHeaders(),
      }
    );
  } catch (error) {
    /*
     * -----------------------------------------
     * REFERRAL VALIDATION ERRORS
     * -----------------------------------------
     */

    if (error instanceof ReferralServiceError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        {
          status: 400,
          headers: jsonHeaders(),
        }
      );
    }

    /*
     * -----------------------------------------
     * UNIQUE CONSTRAINT ERRORS
     * -----------------------------------------
     *
     * The database is authoritative if concurrent
     * requests attempt to register the same email.
     */

    if (isPrismaUniqueConstraintError(error)) {
      return NextResponse.json(
        {
          error:
            "An account with this email already exists.",
        },
        {
          status: 409,
          headers: jsonHeaders(),
        }
      );
    }

    console.error(
      "Buyer signup error:",
      error
    );

    return NextResponse.json(
      {
        error:
          "Something went wrong. Please try again.",
      },
      {
        status: 500,
        headers: jsonHeaders(),
      }
    );
  }
}