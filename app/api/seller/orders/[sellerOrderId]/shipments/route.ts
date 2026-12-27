import { NotificationPriority, NotificationType, Prisma, ShipmentStatus } from "@prisma/client";
import { NextResponse } from "next/server";

import { createNotification } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { requireSellerAccount } from "@/lib/seller-auth";
import {
  createShipbubbleShipment,
  ShipbubbleError,
} from "@/lib/shipbubble";
import { mapShipbubbleStatus } from "@/lib/shipbubble-webhook";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const noStore = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

type RouteContext = {
  params: Promise<{ sellerOrderId: string }>;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, maxLength = 500): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, maxLength)
    : null;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: noStore });
}

function getProviderSafeSnapshot(data: JsonRecord): Prisma.InputJsonValue {
  const courier = isRecord(data.courier) ? data.courier : {};
  const payment = isRecord(data.payment) ? data.payment : {};

  return {
    order_id: stringValue(data.order_id, 120),
    status: stringValue(data.status, 80),
    courier: {
      name: stringValue(courier.name, 120),
      tracking_code: stringValue(courier.tracking_code, 120),
    },
    tracking_url: stringValue(data.tracking_url, 1000),
    waybill_document: stringValue(data.waybill_document, 1000),
    payment: {
      shipping_fee:
        typeof payment.shipping_fee === "number" && Number.isFinite(payment.shipping_fee)
          ? payment.shipping_fee
          : null,
      currency: stringValue(payment.currency, 3),
    },
  } as Prisma.InputJsonValue;
}

/**
 * POST /api/seller/orders/:sellerOrderId/shipments
 *
 * Books the selected Shipbubble courier for every selected parcel in this seller order.
 * A label is created only when:
 * - the authenticated seller owns this seller order and business;
 * - the parent order has a verified successful payment and paidAt;
 * - the seller has prepared the parcel and marked it READY_FOR_DISPATCH;
 * - the selected Shipbubble quote package is still valid.
 *
 * A BOOKING_PENDING record is created before calling Shipbubble. If the
 * network result is uncertain, it is deliberately not retried automatically
 * because that could create duplicate courier labels.
 */
export async function POST(_request: Request, context: RouteContext) {
  const access = await requireSellerAccount();
  if (!access.authorized) return access.response;

  const business = access.business;
  if (!business) {
    return jsonError("You do not have a business linked to this seller account.", 404);
  }
  if (business.ownerId !== access.user.id) {
    return jsonError("You are not allowed to manage this business.", 403);
  }
  if (business.deletedAt) {
    return jsonError("This business has been deleted.", 410);
  }

  const { sellerOrderId } = await context.params;
  if (!sellerOrderId || sellerOrderId.length > 128) {
    return jsonError("Invalid seller order reference.", 400);
  }

  try {
    const sellerOrder = await prisma.sellerOrder.findFirst({
      where: {
        id: sellerOrderId,
        sellerId: access.user.id,
        businessId: business.id,
        business: { is: { ownerId: access.user.id, deletedAt: null } },
      },
      select: {
        id: true,
        sellerOrderCode: true,
        sellerId: true,
        businessId: true,
        orderId: true,
        status: true,
        business: {
          select: { id: true, ownerId: true, name: true },
        },
        order: {
          select: {
            id: true,
            orderCode: true,
            buyerId: true,
            status: true,
            paidAt: true,
            payments: {
              where: { provider: "PAYSTACK", status: { in: ["SUCCESS", "PARTIALLY_REFUNDED"] } },
              select: { id: true, paidAt: true },
              take: 1,
            },
          },
        },
      },
    });

    if (!sellerOrder) {
      return jsonError("Seller order not found.", 404);
    }

    if (
      sellerOrder.status !== "READY_FOR_DISPATCH"
    ) {
      return jsonError(
        "Prepare the products and mark this seller order as ready before booking delivery.",
        409,
      );
    }

    if (
      !sellerOrder.order.paidAt ||
      sellerOrder.order.payments.length === 0 ||
      sellerOrder.order.status === "PENDING_PAYMENT"
    ) {
      return jsonError(
        "This order does not have a verified successful payment. Shipment booking is blocked.",
        409,
      );
    }

    const quotePackages = await prisma.deliveryQuotePackage.findMany({
      where: {
        businessId: sellerOrder.businessId,
        sellerId: access.user.id,
        quote: {
          is: {
            orderId: sellerOrder.orderId,
            status: "CONSUMED",
          },
        },
      },
      include: { shipment: true },
      orderBy: [{ parcelNumber: "asc" }, { createdAt: "asc" }],
    });

    if (quotePackages.length === 0) {
      return jsonError(
        "The selected delivery package could not be found for this seller order.",
        409,
      );
    }

    const bookingIssues: Array<{
      parcelNumber: number;
      categoryName: string | null;
      message: string;
      pending: boolean;
    }> = [];

    for (const quotePackage of quotePackages) {
      const parcelLabel = `Parcel ${quotePackage.parcelNumber} (${quotePackage.categoryName ?? "package"})`;
      let shipment = quotePackage.shipment;

      // Never reconsider expiry or create another label for a package that
      // already has a provider order identifier.
      if (shipment?.providerOrderId) continue;

      // Keep uncertain outcomes in reconciliation state; other parcels can
      // proceed without creating a duplicate label for this parcel.
      if (shipment?.status === ShipmentStatus.BOOKING_PENDING) {
        bookingIssues.push({
          parcelNumber: quotePackage.parcelNumber,
          categoryName: quotePackage.categoryName,
          message: `${parcelLabel}: booking is pending reconciliation. Do not submit another label for this parcel.`,
          pending: true,
        });
        continue;
      }

      if (
        !quotePackage.selectedAt ||
        !quotePackage.selectedCourierId ||
        !quotePackage.selectedServiceCode ||
        quotePackage.selectedDeliveryFee === null ||
        !Number.isSafeInteger(quotePackage.selectedDeliveryFee) ||
        quotePackage.selectedDeliveryFee < 0
      ) {
        bookingIssues.push({
          parcelNumber: quotePackage.parcelNumber,
          categoryName: quotePackage.categoryName,
          message: `${parcelLabel}: the buyer's selected courier information is incomplete.`,
          pending: false,
        });
        continue;
      }

      if (quotePackage.expiresAt <= new Date()) {
        bookingIssues.push({
          parcelNumber: quotePackage.parcelNumber,
          categoryName: quotePackage.categoryName,
          message: `${parcelLabel}: the Shipbubble rate token has expired. A refreshed quote is required.`,
          pending: false,
        });
        continue;
      }

      if (
        sellerOrder.business.ownerId !== access.user.id ||
        quotePackage.sellerId !== sellerOrder.sellerId
      ) {
        return jsonError("You are not authorised to book this seller shipment.", 403);
      }

      if (shipment && shipment.status !== ShipmentStatus.FAILED) {
        bookingIssues.push({
          parcelNumber: quotePackage.parcelNumber,
          categoryName: quotePackage.categoryName,
          message: `${parcelLabel}: an existing shipment record cannot be booked again.`,
          // BOOKING_PENDING is handled by the guard above; this branch is non-pending.
          pending: false,
        });
        continue;
      }

      if (shipment) {
        const reset = await prisma.shipment.updateMany({
          where: {
            id: shipment.id,
            quotePackageId: quotePackage.id,
            providerOrderId: null,
            status: ShipmentStatus.FAILED,
          },
          data: {
            status: ShipmentStatus.BOOKING_PENDING,
            failureReason: null,
          },
        });
        if (reset.count !== 1) {
          bookingIssues.push({
            parcelNumber: quotePackage.parcelNumber,
            categoryName: quotePackage.categoryName,
            message: `${parcelLabel}: booking state changed. Refresh the order before retrying.`,
            pending: true,
          });
          continue;
        }
        shipment = await prisma.shipment.findUnique({ where: { id: shipment.id } });
      } else {
        try {
          shipment = await prisma.shipment.create({
            data: {
              sellerOrderId: sellerOrder.id,
              quotePackageId: quotePackage.id,
              provider: "SHIPBUBBLE",
              status: ShipmentStatus.BOOKING_PENDING,
              shippingFee: quotePackage.selectedDeliveryFee,
              currency: "NGN",
              courierId: quotePackage.selectedCourierId,
              courierName: quotePackage.selectedCourierName,
              estimatedDelivery: quotePackage.selectedDeliveryEta,
            },
          });
        } catch (createError) {
          if (
            createError instanceof Prisma.PrismaClientKnownRequestError &&
            createError.code === "P2002"
          ) {
            bookingIssues.push({
              parcelNumber: quotePackage.parcelNumber,
              categoryName: quotePackage.categoryName,
              message: `${parcelLabel}: another request has already started booking this parcel. Refresh its status.`,
              pending: true,
            });
            continue;
          }
          throw createError;
        }
      }

      if (!shipment) {
        bookingIssues.push({
          parcelNumber: quotePackage.parcelNumber,
          categoryName: quotePackage.categoryName,
          message: `${parcelLabel}: unable to prepare the shipment booking record.`,
          pending: true,
        });
        continue;
      }

      let providerData: JsonRecord;
      try {
        providerData = await createShipbubbleShipment({
          requestToken: quotePackage.requestToken,
          serviceCode: quotePackage.selectedServiceCode,
          courierId: quotePackage.selectedCourierId,
          isCashOnDelivery: false,
        });
      } catch (providerError) {
        const status = providerError instanceof ShipbubbleError
          ? providerError.status
          : 502;
        const message = providerError instanceof Error
          ? providerError.message.slice(0, 500)
          : "Shipbubble shipment booking failed.";

        // Definitive 4xx rejections are safe to retry after correction.
        // Network/5xx outcomes remain pending to prevent duplicate labels.
        if (status >= 400 && status < 500) {
          await prisma.shipment.update({
            where: { id: shipment.id },
            data: {
              status: ShipmentStatus.FAILED,
              failureReason: message,
            },
          });
          bookingIssues.push({
            parcelNumber: quotePackage.parcelNumber,
            categoryName: quotePackage.categoryName,
            message: `${parcelLabel}: ${message}`,
            pending: false,
          });
        } else {
          await prisma.shipment.update({
            where: { id: shipment.id },
            data: {
              failureReason: `Booking outcome uncertain: ${message}`.slice(0, 500),
            },
          });
          bookingIssues.push({
            parcelNumber: quotePackage.parcelNumber,
            categoryName: quotePackage.categoryName,
            message: `${parcelLabel}: Shipbubble's response was inconclusive. Manual reconciliation is required to avoid a duplicate label.`,
            pending: true,
          });
        }
        continue;
      }

      const providerOrderId = stringValue(providerData.order_id, 120);
      if (!providerOrderId) {
        await prisma.shipment.update({
          where: { id: shipment.id },
          data: {
            failureReason:
              "Shipbubble returned a response without an order_id. Booking outcome requires manual reconciliation.",
          },
        });
        bookingIssues.push({
          parcelNumber: quotePackage.parcelNumber,
          categoryName: quotePackage.categoryName,
          message: `${parcelLabel}: Shipbubble returned an incomplete booking response. Manual reconciliation is required.`,
          pending: true,
        });
        continue;
      }

      const courier = isRecord(providerData.courier) ? providerData.courier : {};
      const trackingCode = stringValue(courier.tracking_code, 120);
      const trackingUrl = stringValue(providerData.tracking_url, 1000);
      const waybillUrl = stringValue(providerData.waybill_document, 1000);
      const mappedStatus = mapShipbubbleStatus(providerData.status) ?? ShipmentStatus.PENDING;

      const updatedShipment = await prisma.shipment.update({
        where: { id: shipment.id },
        data: {
          providerOrderId,
          status: mappedStatus,
          courierName: stringValue(courier.name, 120) ?? quotePackage.selectedCourierName,
          trackingCode,
          trackingUrl,
          waybillUrl,
          rawResponse: getProviderSafeSnapshot(providerData),
          failureReason: null,
          bookedAt: new Date(),
        },
        select: { id: true },
      });

      try {
        await createNotification({
          userId: sellerOrder.order.buyerId,
          type: NotificationType.ORDER_STATUS_UPDATED,
          title: "Your delivery has been booked",
          message: `A courier has been booked for parcel ${quotePackage.parcelNumber} (${quotePackage.categoryName ?? "package"}) in seller order ${sellerOrder.sellerOrderCode}. You can view its tracking details from your order.`,
          priority: NotificationPriority.NORMAL,
          dedupeKey: `shipbubble-booked:${updatedShipment.id}`,
          data: {
            orderId: sellerOrder.order.id,
            orderCode: sellerOrder.order.orderCode,
            sellerOrderId: sellerOrder.id,
            sellerOrderCode: sellerOrder.sellerOrderCode,
            shipmentId: updatedShipment.id,
            href: `/orders/${sellerOrder.order.id}`,
          } as Prisma.InputJsonValue,
        });
      } catch (notificationError) {
        console.error("SHIPBUBBLE_BOOKED_NOTIFICATION_ERROR:", notificationError);
      }
    }

    const shipments = await prisma.shipment.findMany({
      where: { sellerOrderId: sellerOrder.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        providerOrderId: true,
        status: true,
        courierName: true,
        trackingCode: true,
        trackingUrl: true,
        waybillUrl: true,
        estimatedDelivery: true,
        shippingFee: true,
        currency: true,
        failureReason: true,
        quotePackage: {
          select: { parcelNumber: true, categoryName: true },
        },
      },
    });

    const bookedCount = shipments.filter((item) => Boolean(item.providerOrderId)).length;
    const pendingCount = shipments.filter((item) => item.status === ShipmentStatus.BOOKING_PENDING).length;
    const failedCount = shipments.filter((item) => item.status === ShipmentStatus.FAILED).length;
    const missingCount = Math.max(0, quotePackages.length - shipments.length);
    const completed = bookedCount === quotePackages.length;
    const message = completed
      ? `Shipbubble delivery booking completed for all ${quotePackages.length} parcel(s).`
      : `${bookedCount} of ${quotePackages.length} parcel(s) have confirmed courier bookings. ${failedCount + missingCount} need retry or correction; ${pendingCount} are pending reconciliation.`;

    return NextResponse.json(
      {
        message,
        summary: {
          totalParcels: quotePackages.length,
          bookedParcels: bookedCount,
          failedParcels: failedCount,
          pendingParcels: pendingCount,
          missingParcels: missingCount,
          complete: completed,
        },
        issues: bookingIssues,
        shipment: shipments[0] ?? null,
        shipments,
      },
      { status: 200, headers: noStore },
    );
  } catch (error) {
    console.error("SELLER_SHIPMENT_BOOKING_ERROR:", error);
    return jsonError(
      "Unable to book this shipment. No seller-order status has been changed.",
      500,
    );
  }
}
