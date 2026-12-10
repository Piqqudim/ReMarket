-- ReMarket seller order lifecycle timestamps.
-- Additive only; existing orders and financial records are untouched.
ALTER TABLE "SellerOrder"
  ADD COLUMN IF NOT EXISTS "processingStartedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "readyForDispatchAt" TIMESTAMP(3);
