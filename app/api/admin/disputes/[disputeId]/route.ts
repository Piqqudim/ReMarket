import {
  DisputeResolutionKind,
  DisputeStatus,
  NotificationPriority,
  NotificationType,
  PaymentRefundStatus,
  Prisma,
  SellerOrderStatus,
} from "@prisma/client";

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
 * PATCH { decision: "BUYER" | "SELLER", resolutionKind, refundId?, note }
 * A buyer-refund decision must reference a processed Paystack refund allocated
 * to this exact seller order. A non-refund buyer outcome must be explicit.
 * A seller-favour decision is blocked if a non-failed seller refund exists.
 */
export async function PATCH(request: Request, context: { params: Promise<{ disputeId: string }> }) {
  const access = await requireAdmin();
  if (!access.authorized) return authFailure(access.response);

  const disputeId = validId((await context.params).disputeId);
  if (!disputeId) return jsonError("Invalid report reference.", 400);

  const body = await readJsonBody(request);
  const decision = body?.decision === "BUYER" || body?.decision === "SELLER" ? body.decision : null;
  const resolutionKind = Object.values(DisputeResolutionKind).includes(body?.resolutionKind as DisputeResolutionKind)
    ? (body?.resolutionKind as DisputeResolutionKind)
    : null;
  const refundId = body?.refundId === undefined || body?.refundId === null || body?.refundId === ""
    ? null
    : validId(body.refundId);
  const note = cleanText(body?.note, 1000);

  if (!decision || !resolutionKind) return jsonError("Choose a valid dispute resolution outcome.", 400);
  if (decision === "BUYER" && resolutionKind === DisputeResolutionKind.SELLER_FAVOUR) {
    return jsonError("Choose a buyer-favour outcome for a buyer decision.", 400);
  }
  if (decision === "SELLER" && resolutionKind !== DisputeResolutionKind.SELLER_FAVOUR) {
    return jsonError("Choose the seller-favour outcome for a seller decision.", 400);
  }
  if (resolutionKind === DisputeResolutionKind.BUYER_REFUND && !refundId) {
    return jsonError("Select a processed refund for this seller order before resolving in the buyer's favour.", 400);
  }
  if (resolutionKind !== DisputeResolutionKind.BUYER_REFUND && refundId) {
    return jsonError("A refund can only be linked to a buyer-refund resolution.", 400);
  }
  if (note.length < 5) return jsonError("Add a short resolution note.", 400);

  const existing = await prisma.orderDispute.findUnique({
    where: { id: disputeId },
    select: {
      id: true,
      status: true,
      resolutionRefundId: true,
      buyerId: true,
      sellerOrder: {
        select: {
          id: true,
          orderId: true,
          sellerId: true,
          sellerOrderCode: true,
          status: true,
          shipments: { select: { id: true }, take: 1 },
        },
      },
    },
  });
  if (!existing) return jsonError("Report not found.", 404);
  const closed = existing.status === DisputeStatus.RESOLVED_BUYER || existing.status === DisputeStatus.RESOLVED_SELLER || existing.status === DisputeStatus.CANCELLED;
  if (closed || existing.resolutionRefundId) return jsonError("This report is already closed.", 409);

  const status = decision === "BUYER" ? DisputeStatus.RESOLVED_BUYER : DisputeStatus.RESOLVED_SELLER;
  let linkedRefund: { id: string; amount: number; currency: string; providerRefundReference: string } | null = null;

  try {
    const dispute = await prisma.$transaction(async (tx) => {
      if (resolutionKind === DisputeResolutionKind.BUYER_REFUND) {
        linkedRefund = await tx.paymentRefund.findFirst({
          where: {
            id: refundId!,
            orderId: existing.sellerOrder.orderId,
            sellerOrderId: existing.sellerOrder.id,
            provider: "PAYSTACK",
            status: PaymentRefundStatus.PROCESSED,
            processedAt: { not: null },
            amount: { gt: 0 },
            currency: "NGN",
          },
          select: { id: true, amount: true, currency: true, providerRefundReference: true },
        });
        if (!linkedRefund) throw new Error("REFUND_NOT_PROCESSED_FOR_SELLER_ORDER");

        const outstandingRefund = await tx.paymentRefund.findFirst({
          where: {
            orderId: existing.sellerOrder.orderId,
            sellerOrderId: existing.sellerOrder.id,
            status: { in: [PaymentRefundStatus.PENDING, PaymentRefundStatus.PROCESSING, PaymentRefundStatus.NEEDS_ATTENTION] },
          },
          select: { id: true },
        });
        if (outstandingRefund) throw new Error("SELLER_ORDER_REFUND_UNRESOLVED");

        const alreadyLinked = await tx.orderDispute.findFirst({
          where: { resolutionRefundId: linkedRefund.id },
          select: { id: true },
        });
        if (alreadyLinked) throw new Error("REFUND_ALREADY_LINKED");
      }

      if (resolutionKind === DisputeResolutionKind.SELLER_FAVOUR || resolutionKind === DisputeResolutionKind.BUYER_NON_REFUND) {
        const sellerRefund = await tx.paymentRefund.findFirst({
          where: {
            orderId: existing.sellerOrder.orderId,
            sellerOrderId: existing.sellerOrder.id,
            status: { not: PaymentRefundStatus.FAILED },
          },
          select: { id: true, status: true },
        });
        if (sellerRefund) throw new Error("SELLER_ORDER_HAS_REFUND");
      }

      const changed = await tx.orderDispute.updateMany({
        where: {
          id: existing.id,
          status: existing.status,
          resolvedAt: null,
          resolutionRefundId: null,
        },
        data: {
          status,
          resolutionKind,
          resolutionRefundId: linkedRefund?.id ?? null,
          resolutionNote: note,
          resolvedAt: new Date(),
          resolvedById: access.user.id,
        },
      });
      if (changed.count !== 1) throw new Error("DISPUTE_ALREADY_RESOLVED");

      const updated = await tx.orderDispute.findUnique({ where: { id: existing.id }, select: disputeSelect });
      if (!updated) throw new Error("DISPUTE_NOT_FOUND_AFTER_UPDATE");

      await writeAdminAuditLog(tx, {
        adminId: access.user.id,
        action: "DISPUTE_RESOLVED",
        entityType: "OrderDispute",
        entityId: existing.id,
        reason: note,
        beforeData: { status: existing.status },
        afterData: {
          status,
          decision,
          resolutionKind,
          resolutionRefundId: linkedRefund?.id ?? null,
          refundAmount: linkedRefund?.amount ?? null,
          refundReference: linkedRefund?.providerRefundReference ?? null,
        } as Prisma.InputJsonValue,
      });

      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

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

    const outcomeText = resolutionKind === DisputeResolutionKind.BUYER_REFUND
      ? ` A processed refund of ${linkedRefund!.currency} ${linkedRefund!.amount.toLocaleString("en-NG")} (${linkedRefund!.providerRefundReference}) is linked to this decision.`
      : resolutionKind === DisputeResolutionKind.BUYER_NON_REFUND
        ? " The buyer-favour outcome was recorded without a Paystack refund."
        : " No seller-order refund was present; the delivered order can proceed to confirmation.";
    const message = decision === "BUYER"
      ? `ReMarket resolved order ${existing.sellerOrder.sellerOrderCode} in the buyer's favour. ${note}${outcomeText}`
      : `ReMarket resolved order ${existing.sellerOrder.sellerOrderCode} in the seller's favour. ${note}${outcomeText}`;

    await Promise.all(
      [existing.buyerId, existing.sellerOrder.sellerId].map((userId) =>
        createNotification({
          userId,
          type: NotificationType.ORDER_STATUS_UPDATED,
          title: "Problem report resolved",
          message: message.slice(0, 480),
          priority: NotificationPriority.HIGH,
          dedupeKey: `dispute:${existing.id}:resolved`,
          data: {
            disputeId: existing.id,
            orderId: existing.sellerOrder.orderId,
            resolutionKind,
            resolutionRefundId: linkedRefund?.id ?? null,
          } as Prisma.InputJsonValue,
        }).catch((error) => console.error("DISPUTE_RESOLVED_NOTIFY_ERROR:", error)),
      ),
    );

    return json({ dispute, confirmation, linkedRefund });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "REFUND_NOT_PROCESSED_FOR_SELLER_ORDER") return jsonError("The selected refund is not processed or does not belong to this seller order. Refresh the dispute and refund records.", 409);
    if (message === "REFUND_ALREADY_LINKED") return jsonError("This refund is already linked to another dispute resolution.", 409);
    if (message === "SELLER_ORDER_REFUND_UNRESOLVED") return jsonError("Another refund for this seller order is still pending or needs attention. Reconcile it before resolving the dispute.", 409);
    if (message === "SELLER_ORDER_HAS_REFUND") return jsonError("A non-failed seller-order refund exists. Link a processed refund for a buyer-refund decision, or reconcile it before choosing a non-refund or seller-favour outcome.", 409);
    if (message === "DISPUTE_ALREADY_RESOLVED") return jsonError("Another Admin updated this dispute. Refresh the page before trying again.", 409);
    if (message === "DISPUTE_NOT_FOUND_AFTER_UPDATE") return jsonError("The dispute could not be reloaded after resolution.", 404);
    console.error("ADMIN_DISPUTE_RESOLUTION_ERROR:", error);
    return jsonError("Unable to resolve this dispute.", 500);
  }
}
