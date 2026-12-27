-- ReMarket growth & trust release.
-- Additive only: new enums, new tables and nullable/defaulted columns.
-- No existing data is changed or removed.

BEGIN;

-- Enums -----------------------------------------------------------------
CREATE TYPE "ProductCondition" AS ENUM ('NEW', 'FOREIGN_USED', 'USED_LIKE_NEW', 'USED_GOOD', 'USED_FAIR', 'REFURBISHED');
CREATE TYPE "SellerLevel" AS ENUM ('NEW', 'BELOW_STANDARD', 'STANDARD', 'TRUSTED', 'TOP_RATED');
CREATE TYPE "DisputeReason" AS ENUM ('NOT_RECEIVED', 'NOT_AS_DESCRIBED', 'DAMAGED', 'WRONG_ITEM', 'MISSING_PARTS', 'OTHER');
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'SELLER_RESPONDED', 'ESCALATED', 'RESOLVED_BUYER', 'RESOLVED_SELLER', 'CANCELLED');
CREATE TYPE "CouponType" AS ENUM ('PERCENT', 'FIXED');
CREATE TYPE "CouponSource" AS ENUM ('SELLER', 'OFFER', 'GROUP_BUY', 'LATE_DELIVERY', 'PLATFORM');
CREATE TYPE "OfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'COUNTERED', 'EXPIRED', 'WITHDRAWN');
CREATE TYPE "GroupBuyTeamStatus" AS ENUM ('OPEN', 'COMPLETE', 'EXPIRED');

-- New columns on existing tables ----------------------------------------
ALTER TABLE "Business"
  ADD COLUMN "performanceLevel" "SellerLevel" NOT NULL DEFAULT 'NEW',
  ADD COLUMN "performanceScore" DOUBLE PRECISION,
  ADD COLUMN "onTimeDispatchRate" DOUBLE PRECISION,
  ADD COLUMN "cancellationRate" DOUBLE PRECISION,
  ADD COLUMN "disputeRate" DOUBLE PRECISION,
  ADD COLUMN "completedOrders90d" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "performanceUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "cacNumber" TEXT,
  ADD COLUMN "cacVerifiedName" TEXT,
  ADD COLUMN "cacVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "kycProvider" TEXT,
  ADD COLUMN "kycReference" TEXT;

ALTER TABLE "Product"
  ADD COLUMN "attributes" JSONB,
  ADD COLUMN "condition" "ProductCondition" NOT NULL DEFAULT 'NEW';

ALTER TABLE "Order"
  ADD COLUMN "discountTotal" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "couponCode" TEXT;

ALTER TABLE "SellerOrder"
  ADD COLUMN "sellerFundedDiscount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "platformFundedDiscount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "autoConfirmedAt" TIMESTAMP(3);

-- Ranking signals -------------------------------------------------------
CREATE TABLE "ProductEngagementDaily" (
  "productId" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "views" INTEGER NOT NULL DEFAULT 0,
  "carts" INTEGER NOT NULL DEFAULT 0,
  "orders" INTEGER NOT NULL DEFAULT 0,
  "searchClicks" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ProductEngagementDaily_pkey" PRIMARY KEY ("productId", "day")
);
CREATE INDEX "ProductEngagementDaily_day_idx" ON "ProductEngagementDaily"("day");
ALTER TABLE "ProductEngagementDaily" ADD CONSTRAINT "ProductEngagementDaily_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Store follows ---------------------------------------------------------
CREATE TABLE "StoreFollow" (
  "userId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StoreFollow_pkey" PRIMARY KEY ("userId", "businessId")
);
CREATE INDEX "StoreFollow_businessId_createdAt_idx" ON "StoreFollow"("businessId", "createdAt");
ALTER TABLE "StoreFollow" ADD CONSTRAINT "StoreFollow_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StoreFollow" ADD CONSTRAINT "StoreFollow_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Disputes --------------------------------------------------------------
CREATE TABLE "OrderDispute" (
  "id" TEXT NOT NULL,
  "sellerOrderId" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "reason" "DisputeReason" NOT NULL,
  "details" TEXT NOT NULL,
  "evidenceUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
  "sellerResponse" TEXT,
  "sellerRespondedAt" TIMESTAMP(3),
  "resolutionNote" TEXT,
  "resolvedById" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrderDispute_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrderDispute_sellerOrderId_key" ON "OrderDispute"("sellerOrderId");
CREATE INDEX "OrderDispute_status_createdAt_idx" ON "OrderDispute"("status", "createdAt");
CREATE INDEX "OrderDispute_buyerId_createdAt_idx" ON "OrderDispute"("buyerId", "createdAt");
ALTER TABLE "OrderDispute" ADD CONSTRAINT "OrderDispute_sellerOrderId_fkey"
  FOREIGN KEY ("sellerOrderId") REFERENCES "SellerOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderDispute" ADD CONSTRAINT "OrderDispute_buyerId_fkey"
  FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderDispute" ADD CONSTRAINT "OrderDispute_resolvedById_fkey"
  FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Coupons ---------------------------------------------------------------
CREATE TABLE "Coupon" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "source" "CouponSource" NOT NULL DEFAULT 'SELLER',
  "type" "CouponType" NOT NULL,
  "value" INTEGER NOT NULL,
  "businessId" TEXT,
  "productId" TEXT,
  "buyerId" TEXT,
  "minSubtotal" INTEGER,
  "maxDiscount" INTEGER,
  "maxQuantity" INTEGER,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "usageLimit" INTEGER,
  "perBuyerLimit" INTEGER NOT NULL DEFAULT 1,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "description" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");
CREATE INDEX "Coupon_businessId_isActive_idx" ON "Coupon"("businessId", "isActive");
CREATE INDEX "Coupon_buyerId_isActive_idx" ON "Coupon"("buyerId", "isActive");
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_buyerId_fkey"
  FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CouponRedemption" (
  "id" TEXT NOT NULL,
  "couponId" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "discount" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'RESERVED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CouponRedemption_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CouponRedemption_couponId_orderId_key" ON "CouponRedemption"("couponId", "orderId");
CREATE INDEX "CouponRedemption_buyerId_couponId_idx" ON "CouponRedemption"("buyerId", "couponId");
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_couponId_fkey"
  FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_buyerId_fkey"
  FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CouponRedemption" ADD CONSTRAINT "CouponRedemption_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Offers ----------------------------------------------------------------
CREATE TABLE "ProductOffer" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "buyerId" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "message" TEXT,
  "status" "OfferStatus" NOT NULL DEFAULT 'PENDING',
  "counterAmount" INTEGER,
  "sellerNote" TEXT,
  "couponId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "respondedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductOffer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductOffer_couponId_key" ON "ProductOffer"("couponId");
CREATE INDEX "ProductOffer_businessId_status_createdAt_idx" ON "ProductOffer"("businessId", "status", "createdAt");
CREATE INDEX "ProductOffer_buyerId_status_createdAt_idx" ON "ProductOffer"("buyerId", "status", "createdAt");
CREATE INDEX "ProductOffer_productId_status_idx" ON "ProductOffer"("productId", "status");
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_buyerId_fkey"
  FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductOffer" ADD CONSTRAINT "ProductOffer_couponId_fkey"
  FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Group buying ----------------------------------------------------------
CREATE TABLE "GroupBuyDeal" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "groupPrice" INTEGER NOT NULL,
  "minParticipants" INTEGER NOT NULL DEFAULT 2,
  "windowHours" INTEGER NOT NULL DEFAULT 24,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "endsAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "GroupBuyDeal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GroupBuyDeal_productId_isActive_idx" ON "GroupBuyDeal"("productId", "isActive");
CREATE INDEX "GroupBuyDeal_businessId_isActive_idx" ON "GroupBuyDeal"("businessId", "isActive");
ALTER TABLE "GroupBuyDeal" ADD CONSTRAINT "GroupBuyDeal_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupBuyDeal" ADD CONSTRAINT "GroupBuyDeal_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GroupBuyTeam" (
  "id" TEXT NOT NULL,
  "dealId" TEXT NOT NULL,
  "leaderId" TEXT NOT NULL,
  "status" "GroupBuyTeamStatus" NOT NULL DEFAULT 'OPEN',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupBuyTeam_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "GroupBuyTeam_dealId_status_idx" ON "GroupBuyTeam"("dealId", "status");
CREATE INDEX "GroupBuyTeam_status_expiresAt_idx" ON "GroupBuyTeam"("status", "expiresAt");
ALTER TABLE "GroupBuyTeam" ADD CONSTRAINT "GroupBuyTeam_dealId_fkey"
  FOREIGN KEY ("dealId") REFERENCES "GroupBuyDeal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupBuyTeam" ADD CONSTRAINT "GroupBuyTeam_leaderId_fkey"
  FOREIGN KEY ("leaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "GroupBuyMember" (
  "teamId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "couponId" TEXT,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GroupBuyMember_pkey" PRIMARY KEY ("teamId", "userId")
);
CREATE UNIQUE INDEX "GroupBuyMember_couponId_key" ON "GroupBuyMember"("couponId");
CREATE INDEX "GroupBuyMember_userId_idx" ON "GroupBuyMember"("userId");
ALTER TABLE "GroupBuyMember" ADD CONSTRAINT "GroupBuyMember_teamId_fkey"
  FOREIGN KEY ("teamId") REFERENCES "GroupBuyTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupBuyMember" ADD CONSTRAINT "GroupBuyMember_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GroupBuyMember" ADD CONSTRAINT "GroupBuyMember_couponId_fkey"
  FOREIGN KEY ("couponId") REFERENCES "Coupon"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
