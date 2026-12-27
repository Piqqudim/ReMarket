import {
  PaymentRefundStatus,
  PaymentStatus,
  SellerPayoutStatus,
  SellerSettlementStatus,
} from "@prisma/client";
import { NextResponse } from "next/server";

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

const CAPTURED_STATUSES = [
  PaymentStatus.SUCCESS,
  PaymentStatus.PARTIALLY_REFUNDED,
  PaymentStatus.REFUNDED,
];
const OPEN_REFUND_STATUSES = [
  PaymentRefundStatus.PENDING,
  PaymentRefundStatus.PROCESSING,
  PaymentRefundStatus.NEEDS_ATTENTION,
];
const UNPAID_SETTLEMENT_STATUSES = [
  SellerSettlementStatus.AWAITING_PAYOUT_ACCOUNT,
  SellerSettlementStatus.READY,
  SellerSettlementStatus.PAYOUT_PENDING,
];
const REVIEW_SETTLEMENT_STATUSES = [
  SellerSettlementStatus.FAILED,
  SellerSettlementStatus.REQUIRES_REVIEW,
];

type SqlCount = { count: bigint | number };
type SqlMoneyCount = { count: bigint | number; amount: bigint | number };

function integer(value: bigint | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === "bigint" ? Number(value) : value;
  if (!Number.isSafeInteger(parsed)) {
    throw new Error("A financial aggregate exceeds JavaScript's safe integer range; manual reconciliation is required.");
  }
  return parsed;
}

function error(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status, headers: noStore });
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  try {
    const capturedWhere = {
      provider: "PAYSTACK",
      status: { in: CAPTURED_STATUSES },
      providerReference: { not: null },
      providerTransactionId: { not: null },
      paidAt: { not: null },
      currency: "NGN",
    };

    const openRefundWhere = { provider: "PAYSTACK", status: { in: OPEN_REFUND_STATUSES } };
    const nonFailedRefundWhere = { provider: "PAYSTACK", currency: "NGN", status: { not: PaymentRefundStatus.FAILED } };

    const [
      capturedPayments,
      processedRefunds,
      openRefunds,
      unpaidSettlements,
      reviewSettlements,
      paidSettlements,
      successfulTransferRows,
      missingPaymentVerificationRows,
      duplicateCaptureRows,
      refundOverrunRows,
      refundStateMismatchRows,
      duplicateSuccessfulTransferRows,
      refundAffectedSettlements,
      payoutStatusMismatchRows,
    ] = await Promise.all([
      prisma.payment.aggregate({ where: capturedWhere, _sum: { amount: true }, _count: { _all: true } }),
      prisma.paymentRefund.aggregate({ where: { provider: "PAYSTACK", status: PaymentRefundStatus.PROCESSED, currency: "NGN" }, _sum: { amount: true }, _count: { _all: true } }),
      prisma.paymentRefund.aggregate({ where: { ...openRefundWhere, currency: "NGN" }, _sum: { amount: true }, _count: { _all: true } }),
      prisma.sellerSettlement.aggregate({ where: { status: { in: UNPAID_SETTLEMENT_STATUSES }, currency: "NGN" }, _sum: { netPayoutAmount: true }, _count: { _all: true } }),
      prisma.sellerSettlement.aggregate({ where: { status: { in: REVIEW_SETTLEMENT_STATUSES }, currency: "NGN" }, _sum: { netPayoutAmount: true }, _count: { _all: true } }),
      prisma.sellerSettlement.aggregate({ where: { status: SellerSettlementStatus.PAID, currency: "NGN" }, _sum: { netPayoutAmount: true }, _count: { _all: true } }),
      prisma.$queryRaw<SqlMoneyCount[]>`
        SELECT COUNT(*)::bigint AS "count",
               COALESCE(SUM(p."amount"), 0)::bigint AS "amount"
        FROM "SellerPayoutAttempt" a
        INNER JOIN "SellerPayout" p ON p."id" = a."payoutId"
        WHERE a."status"::text = 'SUCCESS' AND p."currency" = 'NGN'
      `,
      prisma.$queryRaw<SqlCount[]>`
        SELECT COUNT(*)::bigint AS "count"
        FROM "Payment" p
        INNER JOIN "Order" o ON o."id" = p."orderId"
        WHERE p."provider" = 'PAYSTACK'
          AND p."status"::text IN ('SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED')
          AND p."currency" = 'NGN'
          AND (
            p."providerReference" IS NULL OR
            p."providerTransactionId" IS NULL OR
            p."paidAt" IS NULL OR
            p."amount" <> o."totalAmount" OR
            p."currency" <> o."currency"
          )
      `,
      prisma.$queryRaw<Array<{ orderCode: string; attempts: bigint | number; capturedAmount: bigint | number }>>`
        SELECT o."orderCode" AS "orderCode",
               COUNT(*)::bigint AS "attempts",
               COALESCE(SUM(p."amount"), 0)::bigint AS "capturedAmount"
        FROM "Payment" p
        INNER JOIN "Order" o ON o."id" = p."orderId"
        WHERE p."provider" = 'PAYSTACK'
          AND p."status"::text IN ('SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED')
          AND p."currency" = 'NGN'
        GROUP BY p."orderId", o."orderCode"
        HAVING COUNT(*) > 1
        ORDER BY COUNT(*) DESC
        LIMIT 10
      `,
      prisma.$queryRaw<Array<{ orderCode: string; paymentAmount: number; reservedRefundAmount: bigint | number }>>`
        SELECT o."orderCode" AS "orderCode",
               p."amount" AS "paymentAmount",
               COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text <> 'FAILED'), 0)::bigint AS "reservedRefundAmount"
        FROM "Payment" p
        INNER JOIN "Order" o ON o."id" = p."orderId"
        INNER JOIN "PaymentRefund" r ON r."paymentId" = p."id"
        WHERE p."provider" = 'PAYSTACK' AND p."currency" = 'NGN'
          AND r."provider" = 'PAYSTACK' AND r."currency" = 'NGN'
        GROUP BY p."id", o."orderCode", p."amount"
        HAVING COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text <> 'FAILED'), 0) > p."amount"
        ORDER BY o."orderCode"
        LIMIT 10
      `,
      prisma.$queryRaw<Array<{ orderCode: string; paymentAmount: number; processedRefundAmount: bigint | number; paymentStatus: string }>>`
        SELECT o."orderCode" AS "orderCode",
               p."amount" AS "paymentAmount",
               p."status"::text AS "paymentStatus",
               COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED' AND r."provider" = 'PAYSTACK'), 0)::bigint AS "processedRefundAmount"
        FROM "Payment" p
        INNER JOIN "Order" o ON o."id" = p."orderId"
        LEFT JOIN "PaymentRefund" r ON r."paymentId" = p."id" AND r."provider" = 'PAYSTACK'
        WHERE p."provider" = 'PAYSTACK' AND p."currency" = 'NGN'
          AND p."status"::text IN ('PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY p."id", o."orderCode", p."amount", p."status"
        HAVING (p."status"::text = 'REFUNDED' AND COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED' AND r."provider" = 'PAYSTACK'), 0) <> p."amount")
            OR (p."status"::text = 'PARTIALLY_REFUNDED' AND (COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED' AND r."provider" = 'PAYSTACK'), 0) <= 0 OR COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED' AND r."provider" = 'PAYSTACK'), 0) >= p."amount"))
        ORDER BY o."orderCode"
        LIMIT 10
      `,
      prisma.$queryRaw<Array<{ payoutReference: string; amount: number; successfulAttempts: bigint | number; attemptNumbers: number[] }>>`
        SELECT p."reference" AS "payoutReference",
               p."amount" AS "amount",
               COUNT(*)::bigint AS "successfulAttempts",
               ARRAY_AGG(a."attemptNumber" ORDER BY a."attemptNumber") AS "attemptNumbers"
        FROM "SellerPayoutAttempt" a
        INNER JOIN "SellerPayout" p ON p."id" = a."payoutId"
        WHERE a."status"::text = 'SUCCESS' AND p."currency" = 'NGN'
        GROUP BY p."id", p."reference", p."amount"
        HAVING COUNT(*) > 1
        ORDER BY COUNT(*) DESC
        LIMIT 10
      `,
      prisma.sellerSettlement.findMany({
        where: { sellerOrder: { refunds: { some: nonFailedRefundWhere } } },
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          netPayoutAmount: true,
          sellerOrder: {
            select: {
              sellerOrderCode: true,
              refunds: {
                where: nonFailedRefundWhere,
                select: { amount: true, status: true, currency: true },
              },
            },
          },
          seller: { select: { name: true, email: true } },
          payout: { select: { status: true, amount: true } },
        },
      }),
      prisma.sellerSettlement.findMany({
        where: {
          currency: "NGN",
          OR: [
            { status: SellerSettlementStatus.PAID, payout: { is: null } },
            { status: SellerSettlementStatus.PAID, payout: { is: { status: { not: SellerPayoutStatus.SUCCESS } } } },
            { status: { not: SellerSettlementStatus.PAID }, payout: { is: { status: SellerPayoutStatus.SUCCESS } } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          sellerOrder: { select: { sellerOrderCode: true } },
          payout: { select: { status: true, amount: true } },
        },
      }),
    ]);

    const [duplicateCountRows, refundOverrunCountRows, refundStateMismatchCountRows, duplicateSuccessfulTransferCountRows, refundAffectedCount, payoutMismatchCount] = await Promise.all([
      prisma.$queryRaw<SqlCount[]>`
        SELECT COUNT(*)::bigint AS "count" FROM (
          SELECT p."orderId"
          FROM "Payment" p
          WHERE p."provider" = 'PAYSTACK' AND p."currency" = 'NGN'
            AND p."status"::text IN ('SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED')
          GROUP BY p."orderId"
          HAVING COUNT(*) > 1
        ) duplicate_orders
      `,
      prisma.$queryRaw<SqlCount[]>`
        SELECT COUNT(*)::bigint AS "count" FROM (
          SELECT p."id"
          FROM "Payment" p
          INNER JOIN "PaymentRefund" r ON r."paymentId" = p."id"
          WHERE p."provider" = 'PAYSTACK' AND p."currency" = 'NGN'
            AND r."provider" = 'PAYSTACK' AND r."currency" = 'NGN'
            AND r."status"::text <> 'FAILED'
          GROUP BY p."id", p."amount"
          HAVING COALESCE(SUM(r."amount"), 0) > p."amount"
        ) over_refunded
      `,
      prisma.$queryRaw<SqlCount[]>`
        SELECT COUNT(*)::bigint AS "count" FROM (
          SELECT p."id"
          FROM "Payment" p
          LEFT JOIN "PaymentRefund" r ON r."paymentId" = p."id" AND r."provider" = 'PAYSTACK' AND r."currency" = 'NGN'
          WHERE p."provider" = 'PAYSTACK' AND p."currency" = 'NGN'
            AND p."status"::text IN ('PARTIALLY_REFUNDED', 'REFUNDED')
          GROUP BY p."id", p."amount", p."status"
          HAVING (p."status"::text = 'REFUNDED' AND COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED'), 0) <> p."amount")
              OR (p."status"::text = 'PARTIALLY_REFUNDED' AND (COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED'), 0) <= 0 OR COALESCE(SUM(r."amount") FILTER (WHERE r."status"::text = 'PROCESSED'), 0) >= p."amount"))
        ) refund_state_mismatch
      `,
      prisma.$queryRaw<SqlCount[]>`
        SELECT COUNT(*)::bigint AS "count" FROM (
          SELECT a."payoutId"
          FROM "SellerPayoutAttempt" a
          INNER JOIN "SellerPayout" p ON p."id" = a."payoutId"
          WHERE a."status"::text = 'SUCCESS' AND p."currency" = 'NGN'
          GROUP BY a."payoutId"
          HAVING COUNT(*) > 1
        ) duplicate_successful_transfers
      `,
      prisma.sellerSettlement.count({ where: { sellerOrder: { refunds: { some: nonFailedRefundWhere } } } }),
      prisma.sellerSettlement.count({
        where: {
          currency: "NGN",
          OR: [
            { status: SellerSettlementStatus.PAID, payout: { is: null } },
            { status: SellerSettlementStatus.PAID, payout: { is: { status: { not: SellerPayoutStatus.SUCCESS } } } },
            { status: { not: SellerSettlementStatus.PAID }, payout: { is: { status: SellerPayoutStatus.SUCCESS } } },
          ],
        },
      }),
    ]);

    const grossCaptured = integer(capturedPayments._sum.amount);
    const processedRefundAmount = integer(processedRefunds._sum.amount);
    const successfulTransfer = successfulTransferRows[0] ?? { count: 0, amount: 0 };
    const duplicateCaptures = integer(duplicateCountRows[0]?.count);
    const refundOverruns = integer(refundOverrunCountRows[0]?.count);
    const duplicateSuccessfulTransfers = integer(duplicateSuccessfulTransferCountRows[0]?.count);
    const refundStateMismatches = integer(refundStateMismatchCountRows[0]?.count);
    const missingVerification = integer(missingPaymentVerificationRows[0]?.count);
    const refundAffectedCountValue = integer(refundAffectedCount);
    const payoutMismatchCountValue = integer(payoutMismatchCount);

    const exceptions = [
      {
        code: "PAYMENT_VERIFICATION_MISMATCH",
        severity: "HIGH",
        count: missingVerification,
        title: "Captured payment records need verification review",
        description: "A successful Paystack payment is missing provider identifiers or paidAt, or differs from the parent order amount/currency.",
      },
      {
        code: "DUPLICATE_CAPTURED_CHARGE",
        severity: "HIGH",
        count: duplicateCaptures,
        title: "Orders with multiple captured payment attempts",
        description: "More than one captured Paystack transaction is attached to the same order. Verify whether the buyer was charged more than once.",
        samples: duplicateCaptureRows.map((row) => ({
          orderCode: row.orderCode,
          attempts: integer(row.attempts),
          capturedAmount: integer(row.capturedAmount),
        })),
      },
      {
        code: "REFUND_EXCEEDS_CAPTURE",
        severity: "HIGH",
        count: refundOverruns,
        title: "Refund reservations exceed original payment",
        description: "Non-failed refund records reserved against a payment exceed its original amount.",
        samples: refundOverrunRows.map((row) => ({
          orderCode: row.orderCode,
          paymentAmount: row.paymentAmount,
          reservedRefundAmount: integer(row.reservedRefundAmount),
        })),
      },
      {
        code: "PAYMENT_REFUND_STATE_LEDGER_MISMATCH",
        severity: "HIGH",
        count: refundStateMismatches,
        title: "Payment refund state does not match processed refund records",
        description: "A payment marked partially or fully refunded does not have a matching processed Paystack refund total. Reconcile provider and local refund records before treating the net cash position or seller settlement as final.",
        samples: refundStateMismatchRows.map((row) => ({
          orderCode: row.orderCode,
          paymentStatus: row.paymentStatus,
          paymentAmount: row.paymentAmount,
          processedRefundAmount: integer(row.processedRefundAmount),
        })),
      },
      {
        code: "DUPLICATE_SUCCESSFUL_SELLER_TRANSFERS",
        severity: "HIGH",
        count: duplicateSuccessfulTransfers,
        title: "Payouts with multiple successful transfer attempts",
        description: "More than one Paystack transfer attempt for the same payout is marked successful. Verify provider references and bank credits before changing settlement balances.",
        samples: duplicateSuccessfulTransferRows.map((row) => ({
          payoutReference: row.payoutReference,
          amount: row.amount,
          successfulAttempts: integer(row.successfulAttempts),
          attemptNumbers: row.attemptNumbers,
        })),
      },
      {
        code: "SELLER_REFUND_SETTLEMENT_HOLD",
        severity: "MEDIUM",
        count: refundAffectedCountValue,
        title: "Seller settlements with refund exposure",
        description: "These settlements must remain on financial review until the seller/platform share of the refund is reconciled.",
        samples: refundAffectedSettlements.map((row) => ({
          sellerOrderCode: row.sellerOrder.sellerOrderCode,
          seller: row.seller.name || row.seller.email || "Seller account",
          settlementStatus: row.status,
          settlementAmount: row.netPayoutAmount,
          refundExposureAmount: row.sellerOrder.refunds.reduce((sum, refund) => sum + refund.amount, 0),
          payoutStatus: row.payout?.status ?? null,
        })),
      },
      {
        code: "PAYOUT_SETTLEMENT_STATUS_MISMATCH",
        severity: "HIGH",
        count: payoutMismatchCountValue,
        title: "Payout and settlement statuses disagree",
        description: "A settlement marked paid has no successful payout, or a successful payout is not reflected as paid on its settlement.",
        samples: payoutStatusMismatchRows.map((row) => ({
          sellerOrderCode: row.sellerOrder.sellerOrderCode,
          settlementStatus: row.status,
          payoutStatus: row.payout?.status ?? null,
          payoutAmount: row.payout?.amount ?? null,
        })),
      },
    ];

    return NextResponse.json({
      success: true,
      currency: "NGN",
      generatedAt: new Date().toISOString(),
      basis: "Internal ReMarket records only. This report does not query a Paystack balance, bank statement, fees or external settlement statement.",
      totals: {
        verifiedCapturedPayments: {
          count: integer(capturedPayments._count._all),
          amount: grossCaptured,
        },
        processedRefunds: {
          count: integer(processedRefunds._count._all),
          amount: processedRefundAmount,
        },
        openRefundReservations: {
          count: integer(openRefunds._count._all),
          amount: integer(openRefunds._sum.amount),
        },
        netCapturedAfterProcessedRefunds: grossCaptured - processedRefundAmount,
        successfulSellerTransfers: {
          count: integer(successfulTransfer.count),
          amount: integer(successfulTransfer.amount),
        },
        unpaidSellerSettlements: {
          count: integer(unpaidSettlements._count._all),
          amount: integer(unpaidSettlements._sum.netPayoutAmount),
        },
        settlementsUnderReview: {
          count: integer(reviewSettlements._count._all),
          amount: integer(reviewSettlements._sum.netPayoutAmount),
        },
        paidSellerSettlements: {
          count: integer(paidSettlements._count._all),
          amount: integer(paidSettlements._sum.netPayoutAmount),
        },
      },
      exceptions,
    }, { headers: noStore });
  } catch (cause) {
    console.error("ADMIN_FINANCIAL_RECONCILIATION_ERROR:", cause);
    return error("Unable to generate the financial reconciliation report.", 500);
  }
}
