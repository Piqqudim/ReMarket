import { NextRequest, NextResponse } from "next/server";
import { confirmEmailVerificationToken } from "@/lib/account-security";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  if (!isRecord(body) || typeof body.token !== "string") {
    return NextResponse.json({ error: "Verification link is invalid or expired." }, { status: 400 });
  }

  try {
    const user = await confirmEmailVerificationToken(body.token);
    if (!user) return NextResponse.json({ error: "This verification link is invalid, expired or already used. Request a new link." }, { status: 400 });
    return NextResponse.json({ verified: true, role: user.role, message: "Your email address has been verified." }, {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error) {
    console.error("EMAIL_VERIFICATION_CONFIRM_ERROR:", error);
    return NextResponse.json({ error: "Unable to verify this email right now. Please try again." }, { status: 500 });
  }
}
