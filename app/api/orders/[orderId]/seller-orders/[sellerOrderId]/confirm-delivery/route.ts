import { NextResponse } from "next/server";
import { SellerOrderStatus } from "@prisma/client";

import { requireBuyer } from "@/lib/buyer-auth";
import { afterDeliveryConfirmed, confirmSellerOrderDelivery } from "@/lib/delivery-confirmation";
import { queueProductReviewInvitations } from "@/lib/product-review-notifications";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const MAX_ORDER_ID_LENGTH = 100;

const noStore = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: noStore },
  );
}

/**
 * requireBuyer currently exposes its unauthorized response as the standard
 * Response type. Clone it into a NextResponse while preserving its body,
 * status, status text, and headers, then apply the no-cache headers.
 */
function applyNoStore(response: Response): NextResponse {
  const headers = new Headers(response.headers);

  for (const [key, value] of Object.entries(noStore)) {
    headers.set(key, value);
  }

  return new NextResponse(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

type RouteContext = {
  params: Promise<{
    orderId: string;
    sellerOrderId: string;
  }>;
};

export async function PATCH(_request: Request, context: RouteContext) {
  try {
    const access = await requireBuyer();
    if (!access.authorized) return applyNoStore(access.response);

    const { orderId, sellerOrderId } = await context.params;
    if (typeof orderId !== "string" || typeof sellerOrderId !== "string") {
      return jsonError("Invalid order reference.", 400);
    }

    const validatedOrderId = orderId.trim();
    const validatedSellerOrderId = sellerOrderId.trim();
    if (
      !validatedOrderId ||
      !validatedSellerOrderId ||
      validatedOrderId.length > MAX_ORDER_ID_LENGTH ||
      validatedSellerOrderId.length > MAX_ORDER_ID_LENGTH
    ) {
      return jsonError("Invalid order reference.", 400);
    }

    const result = await confirmSellerOrderDelivery({
      buyerId: access.user.id,
      orderId: validatedOrderId,
      sellerOrderId: validatedSellerOrderId,
    });

    if (result.kind === "NOT_FOUND") {
      return jsonError("Order not found in your account.", 404);
    }

    if (result.kind === "DISPUTED") {
      return NextResponse.json(
        {
          error: "This order has an open problem report. It will be completed once the report is resolved.",
          disputeStatus: result.disputeStatus,
        },
        { status: 409, headers: noStore },
      );
    }

    if (result.kind === "INVALID_STATUS") {
      return NextResponse.json(
        {
          error:
            "You can only confirm an order after the seller marks it as delivered.",
          currentStatus: result.currentStatus,
        },
        { status: 409, headers: noStore },
      );
    }

    if (result.kind === "PAYMENT_REVIEW") {
      return NextResponse.json(
        {
          error: "Delivery confirmation could not complete because the payment or settlement records need review.",
          reason: result.reason,
        },
        { status: 409, headers: noStore },
      );
    }

    if (result.kind === "SHIPMENT_REVIEW") {
      return NextResponse.json(
        {
          error: "Delivery cannot be confirmed until every parcel in this seller order is marked delivered by Shipbubble.",
          shipmentCount: result.shipmentCount,
          deliveredShipmentCount: result.deliveredShipmentCount,
        },
        { status: 409, headers: noStore },
      );
    }

    if (result.kind === "CONFLICT") {
      return jsonError(
        "The order changed during delivery confirmation. Refresh and try again.",
        409,
      );
    }

    if (result.kind === "ALREADY_COMPLETED") {
      await queueProductReviewInvitations(result.orderId, result.sellerOrderId).catch((error) => {
        console.error("PRODUCT_REVIEW_INVITATION_RETRY_ERROR:", error);
      });
      return NextResponse.json(
        {
          success: true,
          message: "Delivery has already been confirmed.",
          sellerOrder: {
            id: result.sellerOrderId,
            sellerOrderCode: result.sellerOrderCode,
            status: SellerOrderStatus.COMPLETED,
            completedAt: result.sellerOrderCompletedAt?.toISOString() ?? null,
          },
          order: {
            status: result.parentOrderStatus,
            completedAt: result.parentOrderCompletedAt?.toISOString() ?? null,
          },
        },
        { status: 200, headers: noStore },
      );
    }

    const payoutResult = await afterDeliveryConfirmed(result);

    const payoutStatus = payoutResult?.status ?? (
      result.settlement.payoutId ? "QUEUED" : result.settlement.status
    );

    return NextResponse.json(
      {
        success: true,
        message: "Delivery confirmed successfully. ReMarket has recorded the seller settlement.",
        sellerOrder: {
          id: result.sellerOrderId,
          sellerOrderCode: result.sellerOrderCode,
          status: SellerOrderStatus.COMPLETED,
          completedAt: result.sellerOrderCompletedAt.toISOString(),
        },
        order: {
          status: result.parentOrderStatus,
          completedAt: result.parentOrderCompletedAt?.toISOString() ?? null,
        },
        settlement: {
          id: result.settlement.id,
          status: result.settlement.status,
          grossSalesAmount: result.settlement.grossSalesAmount,
          commissionRateBps: result.settlement.commissionRateBps,
          commissionAmount: result.settlement.commissionAmount,
          netPayoutAmount: result.settlement.netPayoutAmount,
          payoutStatus: payoutStatus,
          payoutMessage: payoutResult?.reason ?? null,
        },
      },
      { status: 200, headers: noStore },
    );
  } catch (error) {
    console.error("BUYER_CONFIRM_DELIVERY_ERROR:", error);
    return jsonError("Unable to confirm delivery.", 500);
  }
}