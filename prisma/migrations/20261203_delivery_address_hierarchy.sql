-- ReMarket delivery address hierarchy.
-- Additive only: existing orders and delivery quotes remain unchanged.
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "deliveryLga" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryState" TEXT;

ALTER TABLE "DeliveryQuote"
  ADD COLUMN IF NOT EXISTS "deliveryLga" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryState" TEXT;
