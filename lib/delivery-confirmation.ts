import {
  DisputeStatus,
  OrderStatus,
  SellerOrderStatus,
  NotificationPriority,
  NotificationType,
  Prisma,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { createNotification } from "@/lib/notifications";
import { queueProductReviewInvitations } from "@/lib/product-review-notifications";
import {
  createSettlementAfterBuyerConfirmation,
  initiateQueuedSellerPayout,
} from "@/lib/seller-settlement";

/**
 * Delivery confirmation shared by the buyer "Confirm delivery" button and the
 * automatic confirmation job (/api/cron/auto-confirm-delivery).
 * Moved unchanged from the confirm-delivery route, plus: open disputes now
 * block confirmation, and automatic confirmations are stamped.
 */

const MAX_TRANSACTION_RETRIES = 3;

/**
 * Dispute states that hold an order: no confirmation, no auto-confirm, no
 * seller payout. RESOLVED_BUYER stays on hold permanently because the buyer
 * is being refunded.
 */
export const OPEN_DISPUTE_STATUSES = new Set<DisputeStatus>([
  DisputeStatus.OPEN,
  DisputeStatus.SELLER_RESPONDED,
  DisputeStatus.ESCALATED,
  DisputeStatus.RESOLVED_BUYER,
]);

export function aggregateOrderStatus(statuses: SellerOrderStatus[]): OrderStatus {
  if (statuses.length === 0) return OrderStatus.PLACED;

  const finalStatuses = new Set<SellerOrderStatus>([
    SellerOrderStatus.COMPLETED,
    SellerOrderStatus.REJECTED,
    SellerOrderStatus.CANCELLED,
  ]);
  const allFinal = statuses.every((status) => finalStatuses.has(status));
  const completedCount = statuses.filter(
    (status) => status === SellerOrderStatus.COMPLETED,
  ).length;
  const hasCancellation = statuses.some(
    (status) =>
      status === SellerOrderStatus.REJECTED ||
      status === SellerOrderStatus.CANCELLED,
  );

  if (allFinal) {
    if (completedCount === statuses.length) return OrderStatus.COMPLETED;
    if (completedCount > 0) return OrderStatus.PARTIALLY_CANCELLED;
    return OrderStatus.CANCELLED;
  }

  if (hasCancellation) return OrderStatus.PARTIALLY_CANCELLED;

  const dispatchedStatuses = new Set<SellerOrderStatus>([
    SellerOrderStatus.DISPATCHED,
    SellerOrderStatus.DELIVERED,
    SellerOrderStatus.COMPLETED,
  ]);
  const dispatchedCount = statuses.filter((status) =>
    dispatchedStatuses.has(status),
  ).length;

  if (dispatchedCount > 0) {
    return dispatchedCount === statuses.length
      ? OrderStatus.DISPATCHED
      : OrderStatus.PARTIALLY_DISPATCHED;
  }

  const hasProcessing = statuses.some(
    (status) =>
      status === SellerOrderStatus.PROCESSING ||
      status === SellerOrderStatus.READY_FOR_DISPATCH,
  );
  if (hasProcessing) return OrderStatus.PROCESSING;

  const acceptedCount = statuses.filter(
    (status) => status !== SellerOrderStatus.PENDING_ACCEPTANCE,
  ).length;
  if (acceptedCount === 0) return OrderStatus.PLACED;
  if (acceptedCount < statuses.length) return OrderStatus.PARTIALLY_ACCEPTED;
  return OrderStatus.CONFIRMED;
}

export type ConfirmResult =
  | { kind: "NOT_FOUND" }
  | { kind: "DISPUTED"; disputeStatus: DisputeStatus }
  | { kind: "INVALID_STATUS"; currentStatus: SellerOrderStatus }
  | { kind: "SHIPMENT_REVIEW"; shipmentCount: number; deliveredShipmentCount: number }
  | { kind: "CONFLICT" }
  | { kind: "PAYMENT_REVIEW"; reason: string }
  | {
      kind: "ALREADY_COMPLETED";
      sellerId: string;
      orderId: string;
      orderCode: string;
      sellerOrderId: string;
      sellerOrderCode: string;
      sellerOrderCompletedAt: Date | null;
      parentOrderStatus: OrderStatus;
      parentOrderCompletedAt: Date | null;
    }
  | {
      kind: "SUCCESS";
      sellerId: string;
      orderId: string;
      orderCode: string;
      sellerOrderId: string;
      sellerOrderCode: string;
      sellerOrderCompletedAt: Date;
      parentOrderStatus: OrderStatus;
      parentOrderCompletedAt: Date | null;
      settlement: {
        id: string;
        status: string;
        grossSalesAmount: number;
        commissionRateBps: number;
        commissionAmount: number;
        netPayoutAmount: number;
        payoutId: string | null;
      };
    };

function isSerializationConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2034"
  );
}

/**
 * Throwing this error inside the transaction is intentional: Prisma rolls
 * back the seller-order completion if the parent-order update fails.
 */
class DeliveryConfirmationConflictError extends Error {
  constructor() {
    super("Delivery confirmation encountered a concurrent order update.");
    this.name = "DeliveryConfirmationConflictError";
  }
}


class DeliverySettlementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeliverySettlementError";
  }
}

export async function confirmSellerOrderDelivery(input: {
  /** Required for buyer confirmations; omitted for automatic confirmation. */
  buyerId?: string;
  orderId: string;
  sellerOrderId: string;
  /** Set by the auto-confirm job after the buyer's review window has passed. */
  automatic?: boolean;
}): Promise<ConfirmResult> {
  if (!input.automatic && !input.buyerId) return { kind: "NOT_FOUND" };
  for (let attempt = 0; attempt < MAX_TRANSACTION_RETRIES; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx): Promise<ConfirmResult> => {
          const parentOrder = await tx.order.findFirst({
            where: {
              id: input.orderId,
              ...(input.buyerId ? { buyerId: input.buyerId } : {}),
            },
            select: {
              id: true,
              buyerId: true,
              orderCode: true,
              status: true,
              completedAt: true,
            },
          });

          if (!parentOrder) return { kind: "NOT_FOUND" };

          const sellerOrder = await tx.sellerOrder.findFirst({
            where: {
              id: input.sellerOrderId,
              orderId: parentOrder.id,
            },
            select: {
              id: true,
              orderId: true,
              sellerId: true,
              sellerOrderCode: true,
              status: true,
              completedAt: true,
              shipments: { select: { status: true } },
              dispute: { select: { status: true } },
            },
          });

          if (!sellerOrder) return { kind: "NOT_FOUND" };

          if (sellerOrder.status === SellerOrderStatus.COMPLETED) {
            return {
              kind: "ALREADY_COMPLETED",
              sellerId: sellerOrder.sellerId,
              orderId: parentOrder.id,
              orderCode: parentOrder.orderCode,
              sellerOrderId: sellerOrder.id,
              sellerOrderCode: sellerOrder.sellerOrderCode,
              sellerOrderCompletedAt: sellerOrder.completedAt,
              parentOrderStatus: parentOrder.status,
              parentOrderCompletedAt: parentOrder.completedAt,
            };
          }

          // An open buyer dispute holds the order: no confirmation, no payout.
          if (sellerOrder.dispute && OPEN_DISPUTE_STATUSES.has(sellerOrder.dispute.status)) {
            return { kind: "DISPUTED", disputeStatus: sellerOrder.dispute.status };
          }

          if (sellerOrder.status !== SellerOrderStatus.DELIVERED) {
            return {
              kind: "INVALID_STATUS",
              currentStatus: sellerOrder.status,
            };
          }

          const deliveredShipmentCount = sellerOrder.shipments.filter(
            (shipment) => shipment.status === "DELIVERED",
          ).length;
          if (
            sellerOrder.shipments.length === 0 ||
            deliveredShipmentCount !== sellerOrder.shipments.length
          ) {
            return {
              kind: "SHIPMENT_REVIEW",
              shipmentCount: sellerOrder.shipments.length,
              deliveredShipmentCount,
            };
          }

          const now = new Date();
          const updatedSellerOrder = await tx.sellerOrder.updateMany({
            where: {
              id: sellerOrder.id,
              orderId: parentOrder.id,
              status: SellerOrderStatus.DELIVERED,
            },
            data: {
              status: SellerOrderStatus.COMPLETED,
              completedAt: now,
              ...(input.automatic ? { autoConfirmedAt: now } : {}),
            },
          });

          if (updatedSellerOrder.count !== 1) {
            throw new DeliveryConfirmationConflictError();
          }

          const siblingOrders = await tx.sellerOrder.findMany({
            where: { orderId: parentOrder.id },
            select: { status: true },
          });

          const parentStatus = aggregateOrderStatus(
            siblingOrders.map((item) => item.status),
          );
          const parentCompletedAt =
            parentStatus === OrderStatus.COMPLETED ? now : null;

          const updatedParent = await tx.order.updateMany({
            where: {
              id: parentOrder.id,
              buyerId: parentOrder.buyerId,
              status: parentOrder.status,
            },
            data: {
              status: parentStatus,
              completedAt: parentCompletedAt,
              cancelledAt:
                parentStatus === OrderStatus.CANCELLED ? now : null,
            },
          });

          // Do not return a conflict from inside the transaction. A normal
          // return would commit the seller-order update above. Throwing forces
          // both updates to roll back atomically.
          if (updatedParent.count !== 1) {
            throw new DeliveryConfirmationConflictError();
          }

          let settlement: Awaited<ReturnType<typeof createSettlementAfterBuyerConfirmation>>;
          try {
            settlement = await createSettlementAfterBuyerConfirmation(tx, sellerOrder.id);
          } catch (settlementError) {
            throw new DeliverySettlementError(
              settlementError instanceof Error
                ? settlementError.message
                : "The seller settlement could not be prepared.",
            );
          }

          return {
            kind: "SUCCESS",
            sellerId: sellerOrder.sellerId,
            orderId: parentOrder.id,
            orderCode: parentOrder.orderCode,
            sellerOrderId: sellerOrder.id,
            sellerOrderCode: sellerOrder.sellerOrderCode,
            sellerOrderCompletedAt: now,
            parentOrderStatus: parentStatus,
            parentOrderCompletedAt: parentCompletedAt,
            settlement: {
              id: settlement.settlementId,
              status: settlement.status,
              grossSalesAmount: settlement.grossSalesAmount,
              commissionRateBps: settlement.commissionRateBps,
              commissionAmount: settlement.commissionAmount,
              netPayoutAmount: settlement.netPayoutAmount,
              payoutId: settlement.payoutId,
            },
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof DeliverySettlementError) {
        return { kind: "PAYMENT_REVIEW", reason: error.message };
      }
      if (
        error instanceof DeliveryConfirmationConflictError ||
        isSerializationConflict(error)
      ) {
        if (attempt < MAX_TRANSACTION_RETRIES - 1) continue;
        return { kind: "CONFLICT" };
      }
      throw error;
    }
  }

  return { kind: "CONFLICT" };
}


export type ConfirmSuccess = Extract<ConfirmResult, { kind: "SUCCESS" }>;

/** Notifications, review invitations and payout kick-off after a confirmation. */
export async function afterDeliveryConfirmed(result: ConfirmSuccess, options: { automatic?: boolean } = {}) {
    try {
      await createNotification({
        userId: result.sellerId,
        type: NotificationType.ORDER_STATUS_UPDATED,
        title: options.automatic ? "Delivery auto-confirmed" : "Buyer confirmed delivery",
        message: options.automatic
          ? `Order ${result.sellerOrderCode} was confirmed automatically after the buyer review window. Your payout is on its way.`
          : `The buyer has confirmed delivery for order (${result.sellerOrderCode}).`,
        priority: NotificationPriority.NORMAL,
        dedupeKey: `seller-order:${result.sellerOrderId}:buyer-confirmed-delivery`,
        data: {
          orderId: result.orderId,
          orderCode: result.orderCode,
          sellerOrderId: result.sellerOrderId,
          sellerOrderCode: result.sellerOrderCode,
          status: SellerOrderStatus.COMPLETED,
          href: "/seller/orders",
        } as Prisma.InputJsonValue,
      });
    } catch (notificationError) {
      console.error(
        "BUYER_CONFIRM_DELIVERY_NOTIFICATION_ERROR:",
        notificationError,
      );
    }

    await queueProductReviewInvitations(result.orderId, result.sellerOrderId).catch((error) => {
      console.error("PRODUCT_REVIEW_INVITATION_QUEUE_ERROR:", error);
    });

    let payoutResult: Awaited<ReturnType<typeof initiateQueuedSellerPayout>> | null = null;
    if (result.settlement.payoutId) {
      try {
        payoutResult = await initiateQueuedSellerPayout(result.settlement.payoutId);
      } catch (payoutError) {
        // Delivery remains confirmed. The durable payout record is reconciled
        // by the scheduled payout worker; never roll back delivery for a
        // temporary transfer-provider outage.
        console.error("SELLER_PAYOUT_INITIATION_ERROR:", payoutError);
      }
    }

  return payoutResult;
}
