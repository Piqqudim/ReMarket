-- ReMarket paid product slot packages and verified purchases.
-- Additive only: preserves free and referral-earned slot behaviour.

BEGIN;

CREATE TYPE "ProductSlotPurchaseStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'CANCELLED');

CREATE TABLE "ProductSlotPackage" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "slotCount" INTEGER NOT NULL,
  "price" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductSlotPackage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductSlotPurchase" (
  "id" TEXT NOT NULL,
  "sellerId" TEXT NOT NULL,
  "packageId" TEXT,
  "packageName" TEXT NOT NULL,
  "slotCount" INTEGER NOT NULL,
  "amount" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'NGN',
  "status" "ProductSlotPurchaseStatus" NOT NULL DEFAULT 'PENDING',
  "provider" TEXT NOT NULL DEFAULT 'PAYSTACK',
  "providerReference" TEXT NOT NULL,
  "providerAccessCode" TEXT,
  "authorizationUrl" TEXT,
  "providerTransactionId" TEXT,
  "idempotencyKey" TEXT,
  "failureReason" TEXT,
  "metadata" JSONB,
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductSlotPurchase_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductSlotPurchase_providerReference_key" ON "ProductSlotPurchase"("providerReference");
CREATE UNIQUE INDEX "ProductSlotPurchase_idempotencyKey_key" ON "ProductSlotPurchase"("idempotencyKey");
CREATE INDEX "ProductSlotPackage_isActive_sortOrder_idx" ON "ProductSlotPackage"("isActive", "sortOrder");
CREATE INDEX "ProductSlotPurchase_sellerId_status_createdAt_idx" ON "ProductSlotPurchase"("sellerId", "status", "createdAt");
CREATE INDEX "ProductSlotPurchase_status_createdAt_idx" ON "ProductSlotPurchase"("status", "createdAt");

ALTER TABLE "ProductSlotPurchase"
  ADD CONSTRAINT "ProductSlotPurchase_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ProductSlotPurchase_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "ProductSlotPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
