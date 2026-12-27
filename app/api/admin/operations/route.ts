import {
  BusinessStatus,
  DisputeStatus,
  Prisma,
  ProductReviewReportStatus,
  SellerLevel,
  SellerOrderStatus,
  ShipmentStatus,
} from "@prisma/client";
import { NextResponse } from "next/server";

import { DISPATCH_SLA_HOURS } from "@/lib/seller-performance";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const noStore = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

const OPEN_DISPUTE_STATUSES = [
  DisputeStatus.OPEN,
  DisputeStatus.SELLER_RESPONDED,
  DisputeStatus.ESCALATED,
] as const;

const DISPATCH_STATUSES = [
  SellerOrderStatus.ACCEPTED,
  SellerOrderStatus.PROCESSING,
  SellerOrderStatus.READY_FOR_DISPATCH,
] as const;

const SELLER_CANCELLATION_STATUSES = [
  SellerOrderStatus.REJECTED,
  SellerOrderStatus.CANCELLED,
] as const;

const SHIPMENT_EXCEPTION_STATUSES = [
  ShipmentStatus.FAILED,
  ShipmentStatus.DELIVERY_FAILED,
  ShipmentStatus.RETURNING,
  ShipmentStatus.RETURNED,
] as const;

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { success: false, error: message },
    { status, headers: noStore },
  );
}

/**
 * GET /api/admin/operations
 * Read-only operational queues sourced from existing marketplace records.
 * Dispatch lateness uses the same 48-hour SLA as seller-performance scoring.
 */
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  try {
    const dispatchCutoff = new Date(Date.now() - DISPATCH_SLA_HOURS * 60 * 60 * 1000);
    const sellerActivitySince = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const sellerCancellationWhere: Prisma.SellerOrderWhereInput = {
      createdAt: { gte: sellerActivitySince },
      status: { in: [...SELLER_CANCELLATION_STATUSES] },
      order: { is: { paidAt: { not: null } } },
    };
    const overdueDispatchWhere: Prisma.SellerOrderWhereInput = {
      status: { in: [...DISPATCH_STATUSES] },
      dispatchedAt: null,
      order: { is: { paidAt: { not: null } } },
      OR: [
        { acceptedAt: { lte: dispatchCutoff } },
        { acceptedAt: null, createdAt: { lte: dispatchCutoff } },
      ],
    };

    const [
      pendingAcceptanceCount,
      pendingAcceptance,
      readyForDispatchCount,
      sellerCancellationCount90d,
      sellerCancellations90d,
      overdueDispatchCount,
      overdueDispatch,
      openDisputeCount,
      openDisputes,
      deliveryExceptionCount,
      deliveryExceptions,
      pendingProductModerationCount,
      pendingProducts,
      openReviewReportCount,
      openReviewReports,
      belowStandardSellerCount,
      belowStandardSellers,
      sellerLevelRows,
    ] = await Promise.all([
      prisma.sellerOrder.count({ where: { status: SellerOrderStatus.PENDING_ACCEPTANCE, order: { is: { paidAt: { not: null } } } } }),
      prisma.sellerOrder.findMany({
        where: { status: SellerOrderStatus.PENDING_ACCEPTANCE, order: { is: { paidAt: { not: null } } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          sellerOrderCode: true,
          status: true,
          createdAt: true,
          subtotal: true,
          seller: { select: { id: true, name: true, email: true } },
          business: { select: { id: true, name: true } },
          order: { select: { id: true, orderCode: true, paidAt: true, currency: true } },
        },
      }),
      prisma.sellerOrder.count({ where: { status: SellerOrderStatus.READY_FOR_DISPATCH, dispatchedAt: null, order: { is: { paidAt: { not: null } } } } }),
      prisma.sellerOrder.count({ where: sellerCancellationWhere }),
      prisma.sellerOrder.findMany({
        where: sellerCancellationWhere,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 8,
        select: {
          id: true,
          sellerOrderCode: true,
          status: true,
          sellerNote: true,
          createdAt: true,
          rejectedAt: true,
          cancelledAt: true,
          seller: { select: { id: true, name: true, email: true } },
          business: { select: { id: true, name: true } },
          order: { select: { id: true, orderCode: true, currency: true } },
        },
      }),
      prisma.sellerOrder.count({ where: overdueDispatchWhere }),
      prisma.sellerOrder.findMany({
        where: overdueDispatchWhere,
        orderBy: [{ acceptedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          sellerOrderCode: true,
          status: true,
          createdAt: true,
          acceptedAt: true,
          seller: { select: { id: true, name: true, email: true } },
          business: { select: { id: true, name: true } },
          order: { select: { id: true, orderCode: true, currency: true } },
        },
      }),
      prisma.orderDispute.count({ where: { status: { in: [...OPEN_DISPUTE_STATUSES] } } }),
      prisma.orderDispute.findMany({
        where: { status: { in: [...OPEN_DISPUTE_STATUSES] } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          reason: true,
          status: true,
          createdAt: true,
          sellerOrder: {
            select: {
              id: true,
              sellerOrderCode: true,
              business: { select: { id: true, name: true } },
              seller: { select: { id: true, name: true, email: true } },
              order: { select: { id: true, orderCode: true } },
            },
          },
        },
      }),
      prisma.shipment.count({ where: { status: { in: [...SHIPMENT_EXCEPTION_STATUSES] } } }),
      prisma.shipment.findMany({
        where: { status: { in: [...SHIPMENT_EXCEPTION_STATUSES] } },
        orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          status: true,
          trackingCode: true,
          courierName: true,
          failureReason: true,
          updatedAt: true,
          sellerOrder: {
            select: {
              id: true,
              sellerOrderCode: true,
              business: { select: { id: true, name: true } },
              order: { select: { id: true, orderCode: true } },
            },
          },
        },
      }),
      prisma.product.count({ where: { status: BusinessStatus.PENDING, deletedAt: null } }),
      prisma.product.findMany({
        where: { status: BusinessStatus.PENDING, deletedAt: null },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          name: true,
          createdAt: true,
          business: { select: { id: true, name: true } },
        },
      }),
      prisma.productReviewReport.count({ where: { status: ProductReviewReportStatus.OPEN } }),
      prisma.productReviewReport.findMany({
        where: { status: ProductReviewReportStatus.OPEN },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          reason: true,
          details: true,
          createdAt: true,
          review: {
            select: {
              id: true,
              productName: true,
              rating: true,
              status: true,
              product: { select: { id: true, name: true } },
            },
          },
          reporter: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.business.count({
        where: { status: BusinessStatus.ACTIVE, deletedAt: null, performanceLevel: SellerLevel.BELOW_STANDARD },
      }),
      prisma.business.findMany({
        where: { status: BusinessStatus.ACTIVE, deletedAt: null, performanceLevel: SellerLevel.BELOW_STANDARD },
        orderBy: [{ performanceScore: "asc" }, { performanceUpdatedAt: "desc" }, { id: "asc" }],
        take: 8,
        select: {
          id: true,
          name: true,
          verification: true,
          performanceLevel: true,
          performanceScore: true,
          onTimeDispatchRate: true,
          cancellationRate: true,
          disputeRate: true,
          completedOrders90d: true,
          performanceUpdatedAt: true,
          owner: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.business.groupBy({
        by: ["performanceLevel"],
        where: { status: BusinessStatus.ACTIVE, deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    const sellerPerformanceLevels = Object.values(SellerLevel).map((level) => ({
      level,
      count: sellerLevelRows.find((row) => row.performanceLevel === level)?._count._all ?? 0,
    }));

    return NextResponse.json({
      success: true,
      summary: {
        pendingAcceptance: pendingAcceptanceCount,
        readyForDispatch: readyForDispatchCount,
        sellerCancellations90d: sellerCancellationCount90d,
        overdueDispatch: overdueDispatchCount,
        openDisputes: openDisputeCount,
        deliveryExceptions: deliveryExceptionCount,
        productsPendingModeration: pendingProductModerationCount,
        openReviewReports: openReviewReportCount,
        belowStandardSellers: belowStandardSellerCount,
      },
      dispatchSlaHours: DISPATCH_SLA_HOURS,
      queues: {
        pendingAcceptance,
        overdueDispatch,
        sellerCancellations90d,
        openDisputes,
        deliveryExceptions,
        pendingProducts,
        openReviewReports,
        belowStandardSellers,
      },
      sellerPerformanceLevels,
      generatedAt: new Date().toISOString(),
    }, { headers: noStore });
  } catch (error) {
    console.error("ADMIN_OPERATIONS_GET_ERROR:", error);
    return jsonError("Unable to load marketplace operations.", 500);
  }
}
