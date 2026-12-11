-- ReMarket invoices and immutable checkout price/discount snapshots.
-- Additive migration: preserves existing orders, items, payments and payouts.

BEGIN;

CREATE TYPE "InvoiceStatus" AS ENUM (
  'DRAFT', 'ISSUED', 'PAID', 'PARTIALLY_PAID', 'CANCELLED', 'REFUNDED'
);

CREATE TYPE "InvoiceEmailStatus" AS ENUM (
  'PENDING', 'PROCESSING', 'SENT', 'FAILED'
);

ALTER TABLE "OrderItem"
  ADD COLUMN "originalUnitPrice" INTEGER,
  ADD COLUMN "discountTotal" INTEGER NOT NULL DEFAULT 0;

-- Historical order lines predate discount snapshots. Preserve their recorded
-- selling price as the original price and do not invent historical discounts.
UPDATE "OrderItem"
SET "originalUnitPrice" = "unitPrice"
WHERE "originalUnitPrice" IS NULL;

CREATE TABLE "Invoice" (
  "id" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "status" "InvoiceStatus" NOT NULL DEFAULT 'ISSUED',
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "itemsSubtotal" INTEGER NOT NULL,
  "deliveryFee" INTEGER NOT NULL DEFAULT 0,
  "totalAmount" INTEGER NOT NULL,
  "amountPaid" INTEGER NOT NULL DEFAULT 0,
  "outstandingAmount" INTEGER NOT NULL DEFAULT 0,
  "snapshot" JSONB NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SellerSalesDocument" (
  "id" TEXT NOT NULL,
  "documentNumber" TEXT NOT NULL,
  "sellerOrderId" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "grossSalesAmount" INTEGER NOT NULL,
  "commissionAmount" INTEGER,
  "netPayoutAmount" INTEGER,
  "snapshot" JSONB NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SellerSalesDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InvoiceEmailDelivery" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" "InvoiceEmailStatus" NOT NULL DEFAULT 'PENDING',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "lastAttemptAt" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InvoiceEmailDelivery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CreditNote" (
  "id" TEXT NOT NULL,
  "creditNoteNumber" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "snapshot" JSONB NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE UNIQUE INDEX "Invoice_orderId_key" ON "Invoice"("orderId");
CREATE INDEX "Invoice_buyerId_issuedAt_idx" ON "Invoice"("buyerId", "issuedAt");
CREATE INDEX "Invoice_status_issuedAt_idx" ON "Invoice"("status", "issuedAt");

CREATE UNIQUE INDEX "SellerSalesDocument_documentNumber_key" ON "SellerSalesDocument"("documentNumber");
CREATE UNIQUE INDEX "SellerSalesDocument_sellerOrderId_key" ON "SellerSalesDocument"("sellerOrderId");
CREATE INDEX "SellerSalesDocument_sellerId_issuedAt_idx" ON "SellerSalesDocument"("sellerId", "issuedAt");
CREATE INDEX "SellerSalesDocument_businessId_issuedAt_idx" ON "SellerSalesDocument"("businessId", "issuedAt");

CREATE UNIQUE INDEX "InvoiceEmailDelivery_invoiceId_recipient_key" ON "InvoiceEmailDelivery"("invoiceId", "recipient");
CREATE INDEX "InvoiceEmailDelivery_status_updatedAt_idx" ON "InvoiceEmailDelivery"("status", "updatedAt");

CREATE UNIQUE INDEX "CreditNote_creditNoteNumber_key" ON "CreditNote"("creditNoteNumber");
CREATE INDEX "CreditNote_invoiceId_issuedAt_idx" ON "CreditNote"("invoiceId", "issuedAt");

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Invoice_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SellerSalesDocument"
  ADD CONSTRAINT "SellerSalesDocument_sellerOrderId_fkey" FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SellerSalesDocument_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SellerSalesDocument_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InvoiceEmailDelivery"
  ADD CONSTRAINT "InvoiceEmailDelivery_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CreditNote"
  ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
