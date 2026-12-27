-- Attach refunds to a specific seller order when the refund only concerns
-- that seller's products. Existing rows remain parent-order scoped (NULL).
ALTER TABLE "PaymentRefund" ADD COLUMN "sellerOrderId" TEXT;

CREATE INDEX "PaymentRefund_sellerOrderId_status_idx"
  ON "PaymentRefund"("sellerOrderId", "status");

ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_sellerOrderId_fkey"
  FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
