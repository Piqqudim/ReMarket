-- Create a single administrator-managed contact list shared by every public business page.
-- The previous per-business AdminBusinessContact table is retained for compatibility.
CREATE TABLE "AdminPublicContact" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "whatsappEnabled" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdminPublicContact_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AdminPublicContact_isActive_sortOrder_idx"
    ON "AdminPublicContact"("isActive", "sortOrder");
CREATE INDEX "AdminPublicContact_createdById_createdAt_idx"
    ON "AdminPublicContact"("createdById", "createdAt");

ALTER TABLE "AdminPublicContact"
    ADD CONSTRAINT "AdminPublicContact_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Carry forward active administrator-approved numbers from the earlier per-business
-- contact manager. Duplicate numbers/labels become one global contact record.
INSERT INTO "AdminPublicContact" (
    "id", "label", "phone", "whatsappEnabled", "isActive", "sortOrder",
    "createdById", "createdAt", "updatedAt"
)
SELECT
    'migrated_' || md5(legacy."label" || '|' || legacy."phone" || '|' || legacy."whatsappEnabled"::text),
    legacy."label",
    legacy."phone",
    legacy."whatsappEnabled",
    TRUE,
    legacy."sortOrder",
    legacy."createdById",
    legacy."createdAt",
    legacy."updatedAt"
FROM (
    SELECT DISTINCT ON ("label", "phone", "whatsappEnabled")
        "label", "phone", "whatsappEnabled", "sortOrder", "createdById", "createdAt", "updatedAt"
    FROM "AdminBusinessContact"
    WHERE "isActive" = TRUE
    ORDER BY "label", "phone", "whatsappEnabled", "sortOrder" ASC, "createdAt" ASC
) AS legacy
ON CONFLICT ("id") DO NOTHING;
