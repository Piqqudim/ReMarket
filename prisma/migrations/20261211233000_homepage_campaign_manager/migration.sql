-- ReMarket homepage merchandising and scheduled campaigns.
-- Campaign participation does not change seller product prices.
-- All changes are additive and preserve existing products/categories.

BEGIN;

CREATE TYPE "CampaignStatus" AS ENUM (
  'DRAFT', 'SCHEDULED', 'ACTIVE', 'COMPLETED', 'DISABLED'
);

CREATE TYPE "HomepageSectionType" AS ENUM (
  'RECENT_PRODUCTS', 'PRICE_BELOW', 'PRICE_RANGE', 'DISCOUNTED',
  'CATEGORY', 'POPULAR', 'FEATURED', 'SELLER', 'CAMPAIGN', 'CUSTOM'
);

CREATE TABLE "Campaign" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "bannerImageUrl" TEXT,
  "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CampaignProduct" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CampaignProduct_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HomepageSection" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "type" "HomepageSectionType" NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "minPrice" INTEGER,
  "maxPrice" INTEGER,
  "productLimit" INTEGER NOT NULL DEFAULT 12,
  "startsAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "categoryId" TEXT,
  "businessId" TEXT,
  "campaignId" TEXT,
  "configuration" JSONB,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HomepageSection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HomepageSectionProduct" (
  "id" TEXT NOT NULL,
  "sectionId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HomepageSectionProduct_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CampaignProduct_campaignId_productId_key" ON "CampaignProduct"("campaignId", "productId");
CREATE INDEX "CampaignProduct_productId_idx" ON "CampaignProduct"("productId");
CREATE INDEX "Campaign_status_startsAt_endsAt_idx" ON "Campaign"("status", "startsAt", "endsAt");
CREATE INDEX "Campaign_isPublished_startsAt_endsAt_idx" ON "Campaign"("isPublished", "startsAt", "endsAt");
CREATE INDEX "Campaign_createdById_createdAt_idx" ON "Campaign"("createdById", "createdAt");
CREATE INDEX "HomepageSection_isActive_sortOrder_idx" ON "HomepageSection"("isActive", "sortOrder");
CREATE INDEX "HomepageSection_type_isActive_idx" ON "HomepageSection"("type", "isActive");
CREATE INDEX "HomepageSection_categoryId_idx" ON "HomepageSection"("categoryId");
CREATE INDEX "HomepageSection_businessId_idx" ON "HomepageSection"("businessId");
CREATE INDEX "HomepageSection_campaignId_idx" ON "HomepageSection"("campaignId");
CREATE INDEX "HomepageSection_startsAt_endsAt_idx" ON "HomepageSection"("startsAt", "endsAt");
CREATE UNIQUE INDEX "HomepageSectionProduct_sectionId_productId_key" ON "HomepageSectionProduct"("sectionId", "productId");
CREATE INDEX "HomepageSectionProduct_sectionId_sortOrder_idx" ON "HomepageSectionProduct"("sectionId", "sortOrder");
CREATE INDEX "HomepageSectionProduct_productId_idx" ON "HomepageSectionProduct"("productId");

ALTER TABLE "Campaign"
  ADD CONSTRAINT "Campaign_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CampaignProduct"
  ADD CONSTRAINT "CampaignProduct_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignProduct_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HomepageSection"
  ADD CONSTRAINT "HomepageSection_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "HomepageSection_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "HomepageSection_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "HomepageSection_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HomepageSectionProduct"
  ADD CONSTRAINT "HomepageSectionProduct_sectionId_fkey"
  FOREIGN KEY ("sectionId") REFERENCES "HomepageSection"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "HomepageSectionProduct_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
