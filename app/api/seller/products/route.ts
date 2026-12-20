import {
  Prisma,
  NotificationPriority,
  NotificationType,
} from "@prisma/client";
import { notifyFollowersOfNewProduct } from "@/lib/store-followers";
import { attributesForPrisma, parseAttributes, parseCondition } from "@/lib/item-specifics";
import { NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { requireSellerAccount } from "@/lib/seller-auth";
import { createNotification } from "@/lib/notifications";
import { getPurchasedProductSlotCount } from "@/lib/product-slots";
import {
  getGrantedProductSlotBonus,
  qualifyReferralForUser,
} from "@/lib/referrals";

const MAX_ACTIVE_PRODUCTS = 100;
const MAX_PRISMA_INT = 2_147_483_647;
const MAX_REQUEST_BODY_BYTES = 256 * 1024;
const MAX_PRODUCT_IMAGES = 20;
const MAX_IMAGE_URL_LENGTH = 2000;
const MAX_PUBLIC_ID_LENGTH = 500;
const MAX_KEYWORDS = 30;
const MAX_KEYWORD_LENGTH = 80;
const MAX_KEYWORDS_TOTAL_LENGTH = 1500;
const MAX_CATEGORY_ID_LENGTH = 100;

const ALLOWED_AVAILABILITY = [
  "AVAILABLE",
  "ASK_SELLER",
  "UNAVAILABLE",
] as const;

type Availability = (typeof ALLOWED_AVAILABILITY)[number];

type ParsedProductImage = {
  url: string;
  publicId: string | null;
  sortOrder: number;
};

type ParseResult<T> = {
  valid: boolean;
  value: T;
};

function jsonHeaders() {
  return {
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isAvailability(value: unknown): value is Availability {
  return (
    value === "AVAILABLE" ||
    value === "ASK_SELLER" ||
    value === "UNAVAILABLE"
  );
}

function isPrismaInt(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_PRISMA_INT;
}

function parseOptionalInteger(value: unknown): ParseResult<number | null> {
  if (value === undefined || value === null || value === "") {
    return { valid: true, value: null };
  }

  if (typeof value !== "number" && typeof value !== "string") {
    return { valid: false, value: null };
  }

  if (typeof value === "string" && value.trim() === "") {
    return { valid: false, value: null };
  }

  const parsed = typeof value === "number" ? value : Number(value.trim());
  return isPrismaInt(parsed)
    ? { valid: true, value: parsed }
    : { valid: false, value: null };
}

function parseOptionalPositiveDecimal(value: unknown): ParseResult<number | null> {
  if (value === undefined || value === null || value === "") return { valid: true, value: null };
  if (typeof value !== "number" && typeof value !== "string") return { valid: false, value: null };
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) return { valid: false, value: null };
  const parsed = typeof value === "number" ? value : Number(value.trim());
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 1000
    ? { valid: true, value: parsed }
    : { valid: false, value: null };
}

function hasCompleteShippingMeasurements(values: Array<number | null>): boolean {
  return values.length === 4 && values.every((value) => value !== null && Number.isFinite(value) && value > 0);
}

function parseKeywords(value: unknown): ParseResult<string[]> {
  if (value === undefined) return { valid: true, value: [] };

  const values = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : null;

  if (!values || values.length > MAX_KEYWORDS) {
    return { valid: false, value: [] };
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  let totalLength = 0;

  for (const item of values) {
    if (typeof item !== "string") return { valid: false, value: [] };

    const cleaned = item.trim();
    if (!cleaned) continue;
    if (cleaned.length > MAX_KEYWORD_LENGTH) {
      return { valid: false, value: [] };
    }

    const key = cleaned.toLocaleLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    normalized.push(cleaned);
    totalLength += cleaned.length;

    if (
      normalized.length > MAX_KEYWORDS ||
      totalLength > MAX_KEYWORDS_TOTAL_LENGTH
    ) {
      return { valid: false, value: [] };
    }
  }

  return { valid: true, value: normalized };
}

function parseHttpUrl(value: string): string | null {
  if (!value || value.length > MAX_IMAGE_URL_LENGTH) return null;

  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseProductImages(value: unknown): ParseResult<ParsedProductImage[]> {
  if (value === undefined) return { valid: true, value: [] };
  if (!Array.isArray(value) || value.length > MAX_PRODUCT_IMAGES) {
    return { valid: false, value: [] };
  }

  const images: ParsedProductImage[] = [];
  const seenUrls = new Set<string>();

  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    let rawUrl = "";
    let publicId: string | null = null;
    let sortOrder = index;

    if (typeof item === "string") {
      rawUrl = item.trim();
      if (!rawUrl) return { valid: false, value: [] };
    } else {
      if (!isRecord(item)) return { valid: false, value: [] };
      rawUrl = cleanString(item.url);
      if (!rawUrl) return { valid: false, value: [] };

      if (item.publicId !== undefined && item.publicId !== null) {
        if (typeof item.publicId !== "string") {
          return { valid: false, value: [] };
        }
        publicId = item.publicId.trim() || null;
        if (publicId && publicId.length > MAX_PUBLIC_ID_LENGTH) {
          return { valid: false, value: [] };
        }
      }

      if (item.sortOrder !== undefined && item.sortOrder !== null && item.sortOrder !== "") {
        const parsed = parseOptionalInteger(item.sortOrder);
        if (!parsed.valid || parsed.value === null) {
          return { valid: false, value: [] };
        }
        sortOrder = parsed.value;
      }
    }

    const url = parseHttpUrl(rawUrl);
    if (!url || url.length > MAX_IMAGE_URL_LENGTH) {
      return { valid: false, value: [] };
    }
    if (seenUrls.has(url)) continue;

    seenUrls.add(url);
    images.push({ url, publicId, sortOrder });
  }

  images.sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    valid: true,
    value: images.map((image, index) => ({ ...image, sortOrder: index })),
  };
}

function getCompatibilityImageUrl(images: ParsedProductImage[]): string | null {
  return images[0]?.url ?? null;
}

function calculateMaxActiveProducts(referralBonusSlots: number, purchasedSlots: number): number {
  return MAX_ACTIVE_PRODUCTS + Math.max(0, referralBonusSlots) + Math.max(0, purchasedSlots);
}

class ActiveProductLimitError extends Error {
  constructor(
    public readonly maxActiveProducts: number,
    public readonly referralBonusSlots: number,
    public readonly purchasedSlots: number,
  ) {
    super(`You have reached the maximum of ${maxActiveProducts} active products.`);
    this.name = "ActiveProductLimitError";
  }
}

async function createProductWithLimit(
  businessId: string,
  sellerUserId: string,
  data: Prisma.ProductCreateInput,
) {
  const maxRetries = 3;

  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const activeCount = await tx.product.count({
            where: { businessId, status: "ACTIVE", deletedAt: null },
          });
          const [referralBonusSlots, purchasedSlots] = await Promise.all([
            getGrantedProductSlotBonus(sellerUserId, tx),
            getPurchasedProductSlotCount(sellerUserId, tx),
          ]);
          const maxActiveProducts = calculateMaxActiveProducts(referralBonusSlots, purchasedSlots);

          if (activeCount >= maxActiveProducts) {
            throw new ActiveProductLimitError(maxActiveProducts, referralBonusSlots, purchasedSlots);
          }

          const product = await tx.product.create({
            data,
            include: {
              category: {
                include: {
                  parent: { select: { id: true, name: true } },
                },
              },
              images: {
                orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
              },
            },
          });

          return {
            product,
            maxActiveProducts,
            referralBonusSlots,
            purchasedSlots,
            activeCount: activeCount + 1,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof ActiveProductLimitError) throw error;

      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        if (attempt === maxRetries - 1) {
          throw new Error("The product could not be created safely. Please try again.");
        }
        continue;
      }
      throw error;
    }
  }

  throw new Error("Unable to create product.");
}

function isRequestBodyTooLarge(request: Request): boolean {
  const contentLength = request.headers.get("content-length");
  if (contentLength === null) return false;

  const parsedLength = Number(contentLength);
  if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) return true;
  return parsedLength > MAX_REQUEST_BODY_BYTES;
}

export async function GET() {
  const auth = await requireSellerAccount();
  if (!auth.authorized) return auth.response;

  try {
    const business = await prisma.business.findUnique({
      where: { ownerId: auth.user.id },
      select: { id: true, name: true, ownerId: true, deletedAt: true },
    });

    if (!business) {
      return NextResponse.json(
        { error: "You do not have a business linked to this seller account." },
        { status: 404, headers: jsonHeaders() },
      );
    }
    if (business.ownerId !== auth.user.id) {
      return NextResponse.json(
        { error: "You are not allowed to access this business." },
        { status: 403, headers: jsonHeaders() },
      );
    }
    if (business.deletedAt) {
      return NextResponse.json(
        { error: "This business has been deleted." },
        { status: 410, headers: jsonHeaders() },
      );
    }

    const [products, activeCount, referralBonusSlots, purchasedSlots] = await Promise.all([
      prisma.product.findMany({
        where: { businessId: business.id, deletedAt: null },
        orderBy: { updatedAt: "desc" },
        include: {
          category: {
            include: {
              parent: { select: { id: true, name: true } },
            },
          },
          images: {
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          },
        },
      }),
      prisma.product.count({
        where: { businessId: business.id, status: "ACTIVE", deletedAt: null },
      }),
      getGrantedProductSlotBonus(auth.user.id),
      getPurchasedProductSlotCount(auth.user.id),
    ]);

    const maxActiveProducts = calculateMaxActiveProducts(referralBonusSlots, purchasedSlots);
    return NextResponse.json(
      {
        business: { id: business.id, name: business.name },
        products,
        total: products.length,
        activeCount,
        maxActiveProducts,
        baseMaxActiveProducts: MAX_ACTIVE_PRODUCTS,
        referralBonusSlots,
        purchasedSlots,
        remainingSlots: Math.max(0, maxActiveProducts - activeCount),
      },
      { headers: jsonHeaders() },
    );
  } catch (error) {
    console.error("Seller products GET error:", error);
    return NextResponse.json(
      { error: "Unable to load your products." },
      { status: 500, headers: jsonHeaders() },
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireSellerAccount();
  if (!auth.authorized) return auth.response;

  try {
    if (isRequestBodyTooLarge(request)) {
      return NextResponse.json(
        { error: "Request body is too large." },
        { status: 413, headers: jsonHeaders() },
      );
    }

    let rawBody: string;
    try {
      rawBody = await request.text();
    } catch {
      return NextResponse.json(
        { error: "Unable to read request body." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    if (Buffer.byteLength(rawBody, "utf8") > MAX_REQUEST_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request body is too large." },
        { status: 413, headers: jsonHeaders() },
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    if (!isRecord(body)) {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    const name = cleanString(body.name);
    const description = cleanString(body.description);
    const categoryId = cleanString(body.categoryId);
    const availabilityValue = cleanString(body.availability);

    if (
      hasOwn(body, "description") &&
      body.description !== null &&
      typeof body.description !== "string"
    ) {
      return NextResponse.json(
        { error: "Product description must be a string." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    if (
      hasOwn(body, "categoryId") &&
      body.categoryId !== null &&
      body.categoryId !== "" &&
      typeof body.categoryId !== "string"
    ) {
      return NextResponse.json(
        { error: "Invalid category ID." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (categoryId.length > MAX_CATEGORY_ID_LENGTH) {
      return NextResponse.json(
        { error: "Category ID is too long." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    const keywordsResult = parseKeywords(body.keywords);
    const priceResult = parseOptionalInteger(body.price);
    const originalPriceResult = parseOptionalInteger(body.originalPrice);
    const stockQuantityResult = parseOptionalInteger(body.stockQuantity);
    const attributesResult = parseAttributes(body.attributes);
    const conditionResult = parseCondition(body.condition);
    const shippingWeightResult = parseOptionalPositiveDecimal(body.shippingWeightKg);
    const shippingLengthResult = parseOptionalPositiveDecimal(body.shippingLengthCm);
    const shippingWidthResult = parseOptionalPositiveDecimal(body.shippingWidthCm);
    const shippingHeightResult = parseOptionalPositiveDecimal(body.shippingHeightCm);
    const imagesResult = parseProductImages(body.images);

    const hasLegacyPriceRange = [body.priceMin, body.priceMax].some((value) => {
      if (value === undefined || value === null) return false;
      return !(typeof value === "string" && value.trim() === "");
    });

    if (hasLegacyPriceRange) {
      return NextResponse.json(
        {
          error: "Product price ranges are no longer supported. Enter one selling price instead.",
        },
        { status: 400, headers: jsonHeaders() },
      );
    }

    const legacyImageUrlProvided = hasOwn(body, "imageUrl");
    const legacyImageUrl = cleanString(body.imageUrl);
    if (
      legacyImageUrlProvided &&
      body.imageUrl !== null &&
      body.imageUrl !== "" &&
      typeof body.imageUrl !== "string"
    ) {
      return NextResponse.json(
        { error: "Image URL must be a string." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (legacyImageUrl && !parseHttpUrl(legacyImageUrl)) {
      return NextResponse.json(
        { error: "Image URL must be a valid HTTP or HTTPS URL." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (!imagesResult.valid) {
      return NextResponse.json(
        {
          error: `Images must be an array of no more than ${MAX_PRODUCT_IMAGES} valid uploaded image records.`,
        },
        { status: 400, headers: jsonHeaders() },
      );
    }

    let images = imagesResult.value;
    if (body.images === undefined && images.length === 0 && legacyImageUrl) {
      images = [{ url: parseHttpUrl(legacyImageUrl)!, publicId: null, sortOrder: 0 }];
    }

    if (!name) {
      return NextResponse.json(
        { error: "Product name is required." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (name.length > 200) {
      return NextResponse.json(
        { error: "Product name is too long." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (description.length > 2000) {
      return NextResponse.json(
        { error: "Product description is too long." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (!attributesResult.valid) {
      return NextResponse.json({ error: attributesResult.error }, { status: 400, headers: jsonHeaders() });
    }

    if (!conditionResult.valid) {
      return NextResponse.json({ error: "Invalid item condition." }, { status: 400, headers: jsonHeaders() });
    }

    if (!keywordsResult.valid) {
      return NextResponse.json(
        {
          error: `Keywords must contain no more than ${MAX_KEYWORDS} strings, each at most ${MAX_KEYWORD_LENGTH} characters.`,
        },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (!priceResult.valid || !originalPriceResult.valid) {
      return NextResponse.json(
        { error: `Prices must be whole numbers between 0 and ${MAX_PRISMA_INT}.` },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (!stockQuantityResult.valid) {
      return NextResponse.json(
        {
          error: `Stock quantity must be null or a whole number between 0 and ${MAX_PRISMA_INT}.`,
        },
        { status: 400, headers: jsonHeaders() },
      );
    }
    if (!shippingWeightResult.valid || !shippingLengthResult.valid || !shippingWidthResult.valid || !shippingHeightResult.valid) {
      return NextResponse.json(
        { error: "Package weight and dimensions must be positive numbers no greater than 1,000." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    const shippingMeasurements = [shippingWeightResult.value, shippingLengthResult.value, shippingWidthResult.value, shippingHeightResult.value];
    const hasAnyShippingMeasurement = shippingMeasurements.some((value) => value !== null);
    const hasCompleteShipping = hasCompleteShippingMeasurements(shippingMeasurements);
    if (hasAnyShippingMeasurement && !hasCompleteShipping) {
      return NextResponse.json(
        { error: "Enter all four package measurements, or leave all four empty." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    const price = priceResult.value;
    const originalPrice = originalPriceResult.value;
    if (originalPrice !== null) {
      if (price === null || price <= 0) {
        return NextResponse.json(
          { error: "An original price can only be added when the product has a fixed selling price." },
          { status: 400, headers: jsonHeaders() },
        );
      }
      if (originalPrice <= price) {
        return NextResponse.json(
          { error: "Original price must be greater than the selling price." },
          { status: 400, headers: jsonHeaders() },
        );
      }
    }

    if (
      body.availability !== undefined &&
      body.availability !== null &&
      body.availability !== "" &&
      !isAvailability(availabilityValue)
    ) {
      return NextResponse.json(
        { error: "Invalid availability value." },
        { status: 400, headers: jsonHeaders() },
      );
    }
    const finalAvailability = availabilityValue || "ASK_SELLER";
    if (finalAvailability === "AVAILABLE" && price !== null && price > 0 && !hasCompleteShipping) {
      return NextResponse.json(
        { error: "Add the packaged item's weight and all dimensions before marking a fixed-price product as Available." },
        { status: 400, headers: jsonHeaders() },
      );
    }

    const business = await prisma.business.findUnique({
      where: { ownerId: auth.user.id },
      select: {
        id: true,
        name: true,
        ownerId: true,
        status: true,
        deletedAt: true,
      },
    });

    if (!business) {
      return NextResponse.json(
        { error: "You do not have a business linked to this seller account." },
        { status: 404, headers: jsonHeaders() },
      );
    }
    if (business.ownerId !== auth.user.id) {
      return NextResponse.json(
        { error: "You are not allowed to manage this business." },
        { status: 403, headers: jsonHeaders() },
      );
    }
    if (business.deletedAt) {
      return NextResponse.json(
        { error: "This business has been deleted." },
        { status: 410, headers: jsonHeaders() },
      );
    }

    let validatedCategoryId: string | null = null;
    if (categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: categoryId, isActive: true },
        select: {
          id: true,
          name: true,
          parentId: true,
          parent: {
            select: { id: true, name: true, isActive: true },
          },
          children: {
            where: { isActive: true },
            select: { id: true },
            take: 1,
          },
        },
      });

      if (!category) {
        return NextResponse.json(
          { error: "Selected category was not found or is inactive." },
          { status: 400, headers: jsonHeaders() },
        );
      }
      if (category.parent && !category.parent.isActive) {
        return NextResponse.json(
          { error: "The selected subcategory belongs to an inactive parent category." },
          { status: 400, headers: jsonHeaders() },
        );
      }
      if (category.children.length > 0) {
        return NextResponse.json(
          { error: `Choose a subcategory under ${category.name} instead of assigning a product to the parent category.` },
          { status: 400, headers: jsonHeaders() },
        );
      }

      validatedCategoryId = category.id;
    }

    const compatibilityImageUrl = getCompatibilityImageUrl(images);
    const {
      product,
      maxActiveProducts: enforcedMaxActiveProducts,
      referralBonusSlots: enforcedReferralBonusSlots,
      purchasedSlots: enforcedPurchasedSlots,
      activeCount,
    } = await createProductWithLimit(business.id, auth.user.id, {
      business: { connect: { id: business.id } },
      name,
      description: description || null,
      category: validatedCategoryId
        ? { connect: { id: validatedCategoryId } }
        : undefined,
      price,
      originalPrice,
      stockQuantity: stockQuantityResult.value,
      shippingWeightKg: shippingWeightResult.value,
      shippingLengthCm: shippingLengthResult.value,
      shippingWidthCm: shippingWidthResult.value,
      shippingHeightCm: shippingHeightResult.value,
      availability: finalAvailability as Availability,
      keywords: keywordsResult.value,
      attributes: attributesForPrisma(attributesResult.value),
      condition: conditionResult.value,
      imageUrl: compatibilityImageUrl,
      images: images.length > 0
        ? {
            create: images.map((image) => ({
              url: image.url,
              publicId: image.publicId,
              sortOrder: image.sortOrder,
            })),
          }
        : undefined,
      status: "ACTIVE",
    });

    try {
      await qualifyReferralForUser(auth.user.id, "SELLER");
    } catch (qualificationError) {
      console.error("Seller referral qualification error:", qualificationError);
    }

    // Followers hear about new listings (fire-and-forget; never blocks the seller).
    void notifyFollowersOfNewProduct({ businessId: business.id, businessName: business.name, productId: product.id, productName: name }).catch((followError) => {
      console.error("Follower notification error:", followError);
    });

    try {
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN" },
        select: { id: true },
      });

      for (const admin of admins) {
        try {
          await createNotification({
            userId: admin.id,
            type: NotificationType.PRODUCT_ADDED,
            title: "New product added",
            message: `A new product, "${product.name}", was added to ${business.name}.`,
            priority: NotificationPriority.NORMAL,
            data: {
              productId: product.id,
              businessId: business.id,
              href: "/admin/products",
            },
            dedupeKey: `product:${product.id}:added:admin:${admin.id}`,
          });
        } catch (notificationError) {
          console.error("Seller product admin notification error:", notificationError);
        }
      }
    } catch (notificationLookupError) {
      console.error("Seller product admin lookup error:", notificationLookupError);
    }

    return NextResponse.json(
      {
        message: "Product created successfully.",
        product,
        activeCount,
        maxActiveProducts: enforcedMaxActiveProducts,
        baseMaxActiveProducts: MAX_ACTIVE_PRODUCTS,
        referralBonusSlots: enforcedReferralBonusSlots,
        purchasedSlots: enforcedPurchasedSlots,
        remainingSlots: Math.max(0, enforcedMaxActiveProducts - activeCount),
      },
      { status: 201, headers: jsonHeaders() },
    );
  } catch (error) {
    if (error instanceof ActiveProductLimitError) {
      return NextResponse.json(
        {
          error: error.message,
          code: "ACTIVE_PRODUCT_LIMIT",
          maxActiveProducts: error.maxActiveProducts,
          baseMaxActiveProducts: MAX_ACTIVE_PRODUCTS,
          referralBonusSlots: error.referralBonusSlots,
          purchasedSlots: error.purchasedSlots,
        },
        { status: 409, headers: jsonHeaders() },
      );
    }

    console.error("Seller products POST error:", error);
    return NextResponse.json(
      { error: "Unable to create product." },
      { status: 500, headers: jsonHeaders() },
    );
  }
}
