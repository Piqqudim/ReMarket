-- ReMarket Paystack refund ledger. Additive migration; no existing records are modified.

CREATE TYPE "PaymentRefundStatus" AS ENUM (
  'PENDING',
  'PROCESSING',
  'NEEDS_ATTENTION',
  'FAILED',
  'PROCESSED'
);

CREATE TABLE "PaymentRefund" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "initiatedById" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'NGN',
  "reason" TEXT NOT NULL,
  "customerNote" TEXT,
  "merchantNote" TEXT,
  "provider" TEXT NOT NULL DEFAULT 'PAYSTACK',
  "providerRefundId" TEXT,
  "providerRefundReference" TEXT NOT NULL,
  "providerTransactionReference" TEXT NOT NULL,
  "providerStatus" TEXT,
  "status" "PaymentRefundStatus" NOT NULL DEFAULT 'PENDING',
  "failureReason" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentRefund_providerRefundReference_key" ON "PaymentRefund"("providerRefundReference");
CREATE UNIQUE INDEX "PaymentRefund_idempotencyKey_key" ON "PaymentRefund"("idempotencyKey");
CREATE INDEX "PaymentRefund_orderId_createdAt_idx" ON "PaymentRefund"("orderId", "createdAt");
CREATE INDEX "PaymentRefund_paymentId_status_idx" ON "PaymentRefund"("paymentId", "status");
CREATE INDEX "PaymentRefund_status_createdAt_idx" ON "PaymentRefund"("status", "createdAt");
CREATE INDEX "PaymentRefund_providerTransactionReference_idx" ON "PaymentRefund"("providerTransactionReference");

ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_initiatedById_fkey"
  FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
