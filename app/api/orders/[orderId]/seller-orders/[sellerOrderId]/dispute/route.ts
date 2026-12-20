import type { NextRequest } from "next/server";

import { requireBuyer } from "@/lib/buyer-auth";
import { authFailure, cleanText, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { buyerUpdateDispute, disputeSelect, openDispute, parseDisputeReason, parseEvidenceUrls } from "@/lib/disputes";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ orderId: string; sellerOrderId: string }> };

async function ids(context: Context) {
  const { orderId, sellerOrderId } = await context.params;
  return { orderId: validId(orderId), sellerOrderId: validId(sellerOrderId) };
}

/** GET: the buyer's problem report for this seller order, if any. */
export async function GET(_request: Request, context: Context) {
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const { orderId, sellerOrderId } = await ids(context);
  if (!orderId || !sellerOrderId) return jsonError("Invalid order reference.", 400);
  const dispute = await prisma.orderDispute.findFirst({
    where: { sellerOrderId, buyerId: access.user.id, sellerOrder: { orderId } },
    select: disputeSelect,
  });
  return json({ dispute });
}

/** POST: open a problem report. Body: { reason, details, evidenceUrls? } */
export async function POST(request: NextRequest, context: Context) {
  const limit = checkPublicRateLimit(request, "order-dispute");
  if (!limit.allowed) return jsonError("Too many requests. Please try again shortly.", 429);
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const { orderId, sellerOrderId } = await ids(context);
  if (!orderId || !sellerOrderId) return jsonError("Invalid order reference.", 400);

  const body = await readJsonBody(request);
  const reason = parseDisputeReason(body?.reason);
  const details = cleanText(body?.details, 2000);
  if (!reason) return jsonError("Choose what went wrong.", 400);
  if (details.length < 15) return jsonError("Please describe the problem in at least 15 characters.", 400);

  try {
    const result = await openDispute({
      buyerId: access.user.id,
      orderId,
      sellerOrderId,
      reason,
      details,
      evidenceUrls: parseEvidenceUrls(body?.evidenceUrls),
    });
    if (result.kind === "NOT_FOUND") return jsonError("Order not found in your account.", 404);
    if (result.kind === "EXISTS") return jsonError("You have already reported a problem with this order.", 409);
    if (result.kind === "INVALID_STATUS") {
      return jsonError("You can report a problem once the order has been dispatched and before it is completed.", 409, { status: result.status });
    }
    return json({ dispute: result.dispute }, 201);
  } catch (error) {
    console.error("OPEN_DISPUTE_ERROR:", error);
    return jsonError("Unable to submit your report.", 500);
  }
}

/** PATCH: { action: "CANCEL" | "ESCALATE" } */
export async function PATCH(request: Request, context: Context) {
  const access = await requireBuyer();
  if (!access.authorized) return authFailure(access.response);
  const { orderId, sellerOrderId } = await ids(context);
  if (!orderId || !sellerOrderId) return jsonError("Invalid order reference.", 400);
  const body = await readJsonBody(request);
  const action = body?.action === "CANCEL" || body?.action === "ESCALATE" ? body.action : null;
  if (!action) return jsonError("Unknown action.", 400);

  const existing = await prisma.orderDispute.findFirst({
    where: { sellerOrderId, buyerId: access.user.id, sellerOrder: { orderId } },
    select: { id: true },
  });
  if (!existing) return jsonError("Report not found.", 404);
  try {
    const result = await buyerUpdateDispute({ buyerId: access.user.id, disputeId: existing.id, action });
    if (result.kind === "NOT_FOUND") return jsonError("Report not found.", 404);
    if (result.kind === "INVALID_STATUS") return jsonError("This report is already closed.", 409);
    return json({ dispute: result.dispute });
  } catch (error) {
    console.error("UPDATE_DISPUTE_ERROR:", error);
    return jsonError("Unable to update your report.", 500);
  }
}
