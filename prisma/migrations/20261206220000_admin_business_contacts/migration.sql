-- Create admin-managed public business contact records.
-- Existing Business.phone and BusinessSocialLink records are intentionally retained
-- and are no longer used by public customer-facing responses.
CREATE TABLE "AdminBusinessContact" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "whatsappEnabled" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdminBusinessContact_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminBusinessContact_businessId_isActive_sortOrder_idx"
    ON "AdminBusinessContact"("businessId", "isActive", "sortOrder");
CREATE INDEX "AdminBusinessContact_createdById_createdAt_idx"
    ON "AdminBusinessContact"("createdById", "createdAt");

ALTER TABLE "AdminBusinessContact"
    ADD CONSTRAINT "AdminBusinessContact_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AdminBusinessContact"
    ADD CONSTRAINT "AdminBusinessContact_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
