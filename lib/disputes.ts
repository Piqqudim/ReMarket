import { DisputeReason, DisputeStatus, NotificationPriority, NotificationType, Prisma, SellerOrderStatus } from "@prisma/client";

import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

/**
 * Buyer protection: a buyer can report a problem with one seller order once
 * it is dispatched or delivered and not yet completed. While the report is
 * open the order is never auto-confirmed and the seller is not paid.
 * ReMarket staff resolve escalated reports from /admin/disputes.
 */

export const DISPUTABLE_STATUSES = new Set<SellerOrderStatus>([SellerOrderStatus.DISPATCHED, SellerOrderStatus.DELIVERED]);

export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  NOT_RECEIVED: "I didn't receive it",
  NOT_AS_DESCRIBED: "Not as described",
  DAMAGED: "Arrived damaged",
  WRONG_ITEM: "Wrong item",
  MISSING_PARTS: "Missing parts or items",
  OTHER: "Something else",
};

export function parseDisputeReason(value: unknown): DisputeReason | null {
  return typeof value === "string" && value in DISPUTE_REASON_LABELS ? (value as DisputeReason) : null;
}

const CLOUDINARY_URL = /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/image\/upload\/[^\s<>"']+$/;

export function parseEvidenceUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && CLOUDINARY_URL.test(item.trim()) && item.length <= 500)
    .map((item) => item.trim())
    .slice(0, 5);
}

export const disputeSelect = {
  id: true,
  sellerOrderId: true,
  reason: true,
  details: true,
  evidenceUrls: true,
  status: true,
  sellerResponse: true,
  sellerRespondedAt: true,
  resolutionNote: true,
  resolutionKind: true,
  resolutionRefundId: true,
  resolvedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.OrderDisputeSelect;

async function notifyAdmins(title: string, message: string, dedupeKey: string, data: Prisma.InputJsonValue) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true }, take: 20 });
  await Promise.all(
    admins.map((admin) =>
      createNotification({
        userId: admin.id,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title,
        message,
        priority: NotificationPriority.HIGH,
        dedupeKey: `${dedupeKey}:admin`,
        data,
      }).catch((error) => console.error("DISPUTE_ADMIN_NOTIFY_ERROR:", error)),
    ),
  );
}

export async function openDispute(input: {
  buyerId: string;
  orderId: string;
  sellerOrderId: string;
  reason: DisputeReason;
  details: string;
  evidenceUrls: string[];
}) {
  const sellerOrder = await prisma.sellerOrder.findFirst({
    where: { id: input.sellerOrderId, orderId: input.orderId, order: { buyerId: input.buyerId } },
    select: { id: true, status: true, sellerId: true, sellerOrderCode: true, dispute: { select: { id: true } } },
  });
  if (!sellerOrder) return { kind: "NOT_FOUND" as const };
  if (sellerOrder.dispute) return { kind: "EXISTS" as const };
  if (!DISPUTABLE_STATUSES.has(sellerOrder.status)) return { kind: "INVALID_STATUS" as const, status: sellerOrder.status };

  let dispute;
  try {
    dispute = await prisma.orderDispute.create({
      data: {
        sellerOrderId: sellerOrder.id,
        buyerId: input.buyerId,
        reason: input.reason,
        details: input.details,
        evidenceUrls: input.evidenceUrls,
      },
      select: disputeSelect,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { kind: "EXISTS" as const };
    throw error;
  }

  const data = { orderId: input.orderId, sellerOrderId: sellerOrder.id, disputeId: dispute.id, href: "/seller/orders" } as Prisma.InputJsonValue;
  await createNotification({
    userId: sellerOrder.sellerId,
    type: NotificationType.ORDER_STATUS_UPDATED,
    title: "Buyer reported a problem",
    message: `Order ${sellerOrder.sellerOrderCode}: ${DISPUTE_REASON_LABELS[input.reason]}. Please respond within 48 hours.`,
    priority: NotificationPriority.HIGH,
    dedupeKey: `dispute:${dispute.id}:opened`,
    data,
  }).catch((error) => console.error("DISPUTE_SELLER_NOTIFY_ERROR:", error));
  await notifyAdmins("New buyer dispute", `Order ${sellerOrder.sellerOrderCode}: ${DISPUTE_REASON_LABELS[input.reason]}.`, `dispute:${dispute.id}:opened`, {
    disputeId: dispute.id,
    href: "/admin/disputes",
  } as Prisma.InputJsonValue);

  return { kind: "CREATED" as const, dispute };
}

export async function buyerUpdateDispute(input: { buyerId: string; disputeId: string; action: "CANCEL" | "ESCALATE" }) {
  const dispute = await prisma.orderDispute.findFirst({
    where: { id: input.disputeId, buyerId: input.buyerId },
    select: { id: true, status: true, sellerOrder: { select: { sellerOrderCode: true } } },
  });
  if (!dispute) return { kind: "NOT_FOUND" as const };
  const open = dispute.status === DisputeStatus.OPEN || dispute.status === DisputeStatus.SELLER_RESPONDED;
  if (!open && !(input.action === "CANCEL" && dispute.status === DisputeStatus.ESCALATED)) {
    return { kind: "INVALID_STATUS" as const, status: dispute.status };
  }
  const status = input.action === "CANCEL" ? DisputeStatus.CANCELLED : DisputeStatus.ESCALATED;
  const updated = await prisma.orderDispute.update({
    where: { id: dispute.id },
    data: { status, ...(status === DisputeStatus.CANCELLED ? { resolvedAt: new Date(), resolutionNote: "Withdrawn by buyer." } : {}) },
    select: disputeSelect,
  });
  if (status === DisputeStatus.ESCALATED) {
    await notifyAdmins("Dispute escalated", `Buyer asked ReMarket to step in on order ${dispute.sellerOrder.sellerOrderCode}.`, `dispute:${dispute.id}:escalated`, {
      disputeId: dispute.id,
      href: "/admin/disputes",
    } as Prisma.InputJsonValue);
  }
  return { kind: "UPDATED" as const, dispute: updated };
}

export async function sellerRespondToDispute(input: { sellerId: string; disputeId: string; response: string }) {
  const dispute = await prisma.orderDispute.findFirst({
    where: { id: input.disputeId, sellerOrder: { sellerId: input.sellerId } },
    select: { id: true, status: true, buyerId: true, sellerOrder: { select: { orderId: true, sellerOrderCode: true } } },
  });
  if (!dispute) return { kind: "NOT_FOUND" as const };
  if (dispute.status !== DisputeStatus.OPEN && dispute.status !== DisputeStatus.SELLER_RESPONDED && dispute.status !== DisputeStatus.ESCALATED) {
    return { kind: "INVALID_STATUS" as const, status: dispute.status };
  }
  const updated = await prisma.orderDispute.update({
    where: { id: dispute.id },
    data: {
      sellerResponse: input.response,
      sellerRespondedAt: new Date(),
      status: dispute.status === DisputeStatus.ESCALATED ? DisputeStatus.ESCALATED : DisputeStatus.SELLER_RESPONDED,
    },
    select: disputeSelect,
  });
  await createNotification({
    userId: dispute.buyerId,
    type: NotificationType.ORDER_STATUS_UPDATED,
    title: "Seller replied to your report",
    message: `The seller responded on order ${dispute.sellerOrder.sellerOrderCode}. Accept their answer or ask ReMarket to step in.`,
    priority: NotificationPriority.NORMAL,
    dedupeKey: `dispute:${dispute.id}:seller-response:${Date.now()}`,
    data: { disputeId: dispute.id, href: `/orders/${dispute.sellerOrder.orderId}` } as Prisma.InputJsonValue,
  }).catch((error) => console.error("DISPUTE_BUYER_NOTIFY_ERROR:", error));
  return { kind: "UPDATED" as const, dispute: updated };
}
