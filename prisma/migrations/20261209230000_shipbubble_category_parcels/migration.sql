-- ReMarket: category-aware Shipbubble parcels.
-- Additive migration: keeps all existing orders, payments, settlements,
-- shipments, quote rows and provider references intact.
-- Apply once to the existing PostgreSQL database after taking a backup.

BEGIN;

ALTER TABLE "Category"
  ADD COLUMN IF NOT EXISTS "shipbubbleCategoryId" INTEGER;

ALTER TABLE "DeliveryQuotePackage"
  ADD COLUMN IF NOT EXISTS "categoryName" TEXT,
  ADD COLUMN IF NOT EXISTS "parcelNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "itemsSnapshot" JSONB;

-- Existing quotes contain one package per seller. The default parcel number
-- of 1 preserves their existing identity and allows their existing records
-- to remain readable after the unique key changes.
ALTER TABLE "DeliveryQuotePackage"
  DROP CONSTRAINT IF EXISTS "DeliveryQuotePackage_quoteId_businessId_key";

DROP INDEX IF EXISTS "DeliveryQuotePackage_quoteId_businessId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "DeliveryQuotePackage_quoteId_businessId_parcelNumber_key"
  ON "DeliveryQuotePackage" ("quoteId", "businessId", "parcelNumber");

CREATE INDEX IF NOT EXISTS "DeliveryQuotePackage_quoteId_businessId_idx"
  ON "DeliveryQuotePackage" ("quoteId", "businessId");

COMMIT;
