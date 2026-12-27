import { requireSeller } from "@/lib/seller-auth";
import { authFailure, cleanText, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { sellerRespondToDispute } from "@/lib/disputes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** PATCH: { response } — the seller's side of the story or proposed fix. */
export async function PATCH(request: Request, context: { params: Promise<{ disputeId: string }> }) {
  const access = await requireSeller();
  if (!access.authorized) return authFailure(access.response);
  const disputeId = validId((await context.params).disputeId);
  if (!disputeId) return jsonError("Invalid report reference.", 400);
  const body = await readJsonBody(request);
  const response = cleanText(body?.response, 2000);
  if (response.length < 10) return jsonError("Please write a response of at least 10 characters.", 400);
  try {
    const result = await sellerRespondToDispute({ sellerId: access.user.id, disputeId, response });
    if (result.kind === "NOT_FOUND") return jsonError("Report not found.", 404);
    if (result.kind === "INVALID_STATUS") return jsonError("This report is already closed.", 409);
    return json({ dispute: result.dispute });
  } catch (error) {
    console.error("SELLER_DISPUTE_RESPONSE_ERROR:", error);
    return jsonError("Unable to save your response.", 500);
  }
}
