-- Link an Admin's buyer-favour dispute resolution to the processed refund
-- that supports the decision, while also recording explicit non-refund outcomes.
CREATE TYPE "DisputeResolutionKind" AS ENUM (
  'BUYER_REFUND',
  'BUYER_NON_REFUND',
  'SELLER_FAVOUR'
);

ALTER TABLE "OrderDispute"
  ADD COLUMN "resolutionKind" "DisputeResolutionKind",
  ADD COLUMN "resolutionRefundId" TEXT;

CREATE UNIQUE INDEX "OrderDispute_resolutionRefundId_key"
  ON "OrderDispute"("resolutionRefundId");

ALTER TABLE "OrderDispute"
  ADD CONSTRAINT "OrderDispute_resolutionRefundId_fkey"
  FOREIGN KEY ("resolutionRefundId")
  REFERENCES "PaymentRefund"("id")
  ON DELETE RESTRICT
  ON UPDATE CASCADE;
