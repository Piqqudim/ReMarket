import { DisputeStatus, NotificationPriority, NotificationType, Prisma, SellerOrderStatus } from "@prisma/client";

import { requireAdmin } from "@/lib/admin-auth";
import { writeAdminAuditLog } from "@/lib/admin-audit";
import { authFailure, cleanText, json, jsonError, readJsonBody, validId } from "@/lib/api-utils";
import { afterDeliveryConfirmed, confirmSellerOrderDelivery } from "@/lib/delivery-confirmation";
import { disputeSelect } from "@/lib/disputes";
import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PATCH { decision: "BUYER" | "SELLER", note }
 * BUYER  -> the payout stays held; refund the buyer in the Paystack dashboard
 *           (ReMarket has no automated refund integration yet).
 * SELLER -> the dispute closes and a delivered order is confirmed right away,
 *           which releases the seller payout.
 */
export async function PATCH(request: Request, context: { params: Promise<{ disputeId: string }> }) {
  const access = await requireAdmin();
  if (!access.authorized) return authFailure(access.response);
  const disputeId = validId((await context.params).disputeId);
  if (!disputeId) return jsonError("Invalid report reference.", 400);
  const body = await readJsonBody(request);
  const decision = body?.decision === "BUYER" || body?.decision === "SELLER" ? body.decision : null;
  const note = cleanText(body?.note, 1000);
  if (!decision) return jsonError("Choose who the decision favours.", 400);
  if (note.length < 5) return jsonError("Add a short resolution note.", 400);

  const existing = await prisma.orderDispute.findUnique({
    where: { id: disputeId },
    select: {
      id: true,
      status: true,
      buyerId: true,
      sellerOrder: { select: { id: true, orderId: true, sellerId: true, sellerOrderCode: true, status: true } },
    },
  });
  if (!existing) return jsonError("Report not found.", 404);
  const closed = existing.status === DisputeStatus.RESOLVED_BUYER || existing.status === DisputeStatus.RESOLVED_SELLER || existing.status === DisputeStatus.CANCELLED;
  if (closed) return jsonError("This report is already closed.", 409);

  const status = decision === "BUYER" ? DisputeStatus.RESOLVED_BUYER : DisputeStatus.RESOLVED_SELLER;
  const dispute = await prisma.$transaction(async (tx) => {
    const updated = await tx.orderDispute.update({
      where: { id: existing.id },
      data: { status, resolutionNote: note, resolvedAt: new Date(), resolvedById: access.user.id },
      select: disputeSelect,
    });
    await writeAdminAuditLog(tx, {
      adminId: access.user.id,
      action: "DISPUTE_RESOLVED",
      entityType: "OrderDispute",
      entityId: existing.id,
      reason: note,
      beforeData: { status: existing.status },
      afterData: { status, decision },
    });
    return updated;
  });

  let confirmation: string | null = null;
  if (decision === "SELLER" && existing.sellerOrder.status === SellerOrderStatus.DELIVERED) {
    try {
      const result = await confirmSellerOrderDelivery({ orderId: existing.sellerOrder.orderId, sellerOrderId: existing.sellerOrder.id, automatic: true });
      confirmation = result.kind;
      if (result.kind === "SUCCESS") await afterDeliveryConfirmed(result, { automatic: true });
    } catch (error) {
      console.error("DISPUTE_RESOLUTION_CONFIRM_ERROR:", error);
      confirmation = "ERROR";
    }
  }

  const message =
    decision === "BUYER"
      ? `ReMarket resolved order ${existing.sellerOrder.sellerOrderCode} in the buyer's favour. ${note}`
      : `ReMarket resolved order ${existing.sellerOrder.sellerOrderCode} in the seller's favour. ${note}`;
  await Promise.all(
    [existing.buyerId, existing.sellerOrder.sellerId].map((userId) =>
      createNotification({
        userId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: "Problem report resolved",
        message: message.slice(0, 480),
        priority: NotificationPriority.HIGH,
        dedupeKey: `dispute:${existing.id}:resolved`,
        data: { disputeId: existing.id, orderId: existing.sellerOrder.orderId } as Prisma.InputJsonValue,
      }).catch((error) => console.error("DISPUTE_RESOLVED_NOTIFY_ERROR:", error)),
    ),
  );

  return json({ dispute, confirmation });
}
