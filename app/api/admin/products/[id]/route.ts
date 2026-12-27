import {
  Availability,
  BusinessStatus,
  NotificationPriority,
  NotificationType,
  ProductCondition,
  Prisma,
} from "@prisma/client";
import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import { createNotification } from "@/lib/notifications";
import { validateProductPricing } from "@/lib/product-pricing";
import { prisma } from "@/lib/prisma";
import { getGrantedProductSlotBonus } from "@/lib/referrals";
import { getPurchasedProductSlotCount } from "@/lib/product-slots";
import { writeAdminAuditLog } from "@/lib/admin-audit";
import { notifySavedBuyersOfProductDiscount } from "@/lib/product-discount-notifications";
import {
  attributesForPrisma,
  parseAttributes,
  parseCondition,
} from "@/lib/item-specifics";

const BASE_MAX_ACTIVE_PRODUCTS = 100;
const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_PRODUCT_IMAGES = 20;
const MAX_KEYWORDS = 30;
const MAX_KEYWORD_LENGTH = 80;
const MAX_KEYWORDS_TOTAL_LENGTH = 1500;
const MAX_PRISMA_INT = 2_147_483_647;
const MAX_SHIPPING_MEASUREMENT = 1000;

const VALID_AVAILABILITIES = [Availability.AVAILABLE, Availability.ASK_SELLER, Availability.UNAVAILABLE] as const;
const VALID_PRODUCT_STATUSES = [BusinessStatus.ACTIVE, BusinessStatus.INACTIVE, BusinessStatus.PENDING] as const;

type ProductStatus = (typeof VALID_PRODUCT_STATUSES)[number];
type ProductAvailability = (typeof VALID_AVAILABILITIES)[number];
type RouteContext = { params: Promise<{ id: string }> };
type ProductImageInput = { url: string; publicId: string | null; sortOrder: number };
type ProductUpdateData = {
  name?: string;
  description?: string | null;
  categoryId?: string | null;
  price?: number | null;
  originalPrice?: number | null;
  priceMin?: number | null;
  priceMax?: number | null;
  availability?: ProductAvailability;
  keywords?: string[];
  imageUrl?: string | null;
  status?: ProductStatus;
  stockQuantity?: number | null;
  shippingWeightKg?: number | null;
  shippingLengthCm?: number | null;
  shippingWidthCm?: number | null;
  shippingHeightCm?: number | null;
  attributes?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  condition?: ProductCondition;
};
type JsonBodyResult = { ok: true; value: unknown } | { ok: false; reason: "TOO_LARGE" | "INVALID_JSON" };

class ProductCapacityError extends Error {
  constructor(public readonly activeCount: number, public readonly maximum: number) {
    super(`This seller has reached the active product limit of ${maximum}.`);
    this.name = "ProductCapacityError";
  }
}

class ProductPricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProductPricingError";
  }
}

class CategoryAssignmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CategoryAssignmentError";
  }
}

function jsonHeaders() {
  return { "Cache-Control": "no-store" };
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: jsonHeaders() });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(payload: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(payload, key);
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseOptionalInt(value: unknown): { valid: boolean; value: number | null } {
  if (value === undefined || value === null || value === "") return { valid: true, value: null };
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim()) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_PRISMA_INT) return { valid: false, value: null };
  return { valid: true, value: parsed };
}

function parseOptionalPositiveDecimal(value: unknown): { valid: boolean; value: number | null } {
  if (value === undefined || value === null || value === "") return { valid: true, value: null };
  if (typeof value !== "number" && typeof value !== "string") return { valid: false, value: null };
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) return { valid: false, value: null };
  const parsed = typeof value === "number" ? value : Number(value.trim());
  return Number.isFinite(parsed) && parsed > 0 && parsed <= MAX_SHIPPING_MEASUREMENT
    ? { valid: true, value: parsed }
    : { valid: false, value: null };
}

function hasCompleteShippingMeasurements(values: Array<number | null>): boolean {
  return values.length === 4 && values.every(
    (value) => value !== null && Number.isFinite(value) && value > 0,
  );
}

function isAvailability(value: unknown): value is ProductAvailability {
  return VALID_AVAILABILITIES.includes(value as ProductAvailability);
}

function isProductStatus(value: unknown): value is ProductStatus {
  return VALID_PRODUCT_STATUSES.includes(value as ProductStatus);
}

function parseKeywords(value: unknown): { valid: boolean; value: string[] } {
  if (!Array.isArray(value) || value.length > MAX_KEYWORDS) return { valid: false, value: [] };
  const keywords: string[] = [];
  const seen = new Set<string>();
  let totalLength = 0;
  for (const item of value) {
    if (typeof item !== "string") return { valid: false, value: [] };
    const keyword = item.trim().toLowerCase();
    if (!keyword) continue;
    if (keyword.length > MAX_KEYWORD_LENGTH) return { valid: false, value: [] };
    if (seen.has(keyword)) continue;
    totalLength += keyword.length;
    if (totalLength > MAX_KEYWORDS_TOTAL_LENGTH) return { valid: false, value: [] };
    seen.add(keyword);
    keywords.push(keyword);
  }
  return { valid: true, value: keywords };
}

function isSafeImageUrl(value: string): boolean {
  if (!value || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password;
  } catch {
    return false;
  }
}

function parseImages(value: unknown): { valid: boolean; value: ProductImageInput[] } {
  if (!Array.isArray(value) || value.length > MAX_PRODUCT_IMAGES) return { valid: false, value: [] };
  const parsed: ProductImageInput[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    let url = "";
    let publicId: string | null = null;
    let sortOrder = index;
    if (typeof item === "string") {
      url = item.trim();
    } else if (isRecord(item)) {
      url = cleanString(item.url);
      if (item.publicId !== undefined && item.publicId !== null) {
        if (typeof item.publicId !== "string") return { valid: false, value: [] };
        publicId = item.publicId.trim() || null;
        if (publicId && publicId.length > 255) return { valid: false, value: [] };
      }
      if (item.sortOrder !== undefined && item.sortOrder !== null) {
        const order = parseOptionalInt(item.sortOrder);
        if (!order.valid || order.value === null) return { valid: false, value: [] };
        sortOrder = order.value;
      }
    } else {
      return { valid: false, value: [] };
    }
    if (!isSafeImageUrl(url)) return { valid: false, value: [] };
    parsed.push({ url, publicId, sortOrder });
  }
  parsed.sort((a, b) => a.sortOrder - b.sortOrder);
  const seenUrls = new Set<string>();
  const uniqueImages: ProductImageInput[] = [];
  for (const image of parsed) {
    if (seenUrls.has(image.url)) continue;
    seenUrls.add(image.url);
    uniqueImages.push({ ...image, sortOrder: uniqueImages.length });
  }
  return { valid: true, value: uniqueImages };
}

async function readJsonBody(request: Request, maximumBytes = MAX_REQUEST_BYTES): Promise<JsonBodyResult> {
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declaredLength = Number(contentLength);
    if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) return { ok: false, reason: "TOO_LARGE" };
  }
  if (!request.body) return { ok: false, reason: "INVALID_JSON" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "TOO_LARGE" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "INVALID_JSON" };
  } finally {
    reader.releaseLock();
  }
  try {
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown };
  } catch {
    return { ok: false, reason: "INVALID_JSON" };
  }
}

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

async function notifyProductOwner(input: {
  ownerId: string | null;
  productId: string;
  businessId: string;
  type: NotificationType;
  title: string;
  message: string;
  dedupeKey?: string;
}): Promise<void> {
  if (!input.ownerId) return;
  try {
    await createNotification({
      userId: input.ownerId,
      type: input.type,
      title: input.title,
      message: input.message,
      priority: NotificationPriority.NORMAL,
      data: { productId: input.productId, businessId: input.businessId, href: `/seller/${input.businessId}` },
      ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
    });
  } catch (error) {
    console.error("Product owner notification error:", error);
  }
}

async function getProduct(productId: string) {
  return prisma.product.findUnique({
    where: { id: productId },
    include: {
      business: { select: { id: true, name: true, deletedAt: true, location: { select: { area: true } } } },
      category: {
        include: {
          parent: {
            select: {
              id: true,
              name: true,
              parentId: true,
              iconKey: true,
              imageUrl: true,
              sortOrder: true,
              isActive: true,
            },
          },
        },
      },
      images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
    },
  });
}

async function updateProductWithRetry(input: {
  productId: string;
  adminId: string;
  data: ProductUpdateData;
  imageInputs?: ProductImageInput[];
  pricingWasProvided: boolean;
}): Promise<{
  product: NonNullable<Awaited<ReturnType<typeof getProduct>>>;
  ownerId: string | null;
  previousAvailability: Availability;
  previousPrice: number | null;
  previousOriginalPrice: number | null;
}> {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const current = await tx.product.findUnique({
          where: { id: input.productId },
          include: {
            business: {
              select: {
                id: true,
                name: true,
                ownerId: true,
                deletedAt: true,
              },
            },
            images: {
              orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            },
          },
        });

        if (!current || current.deletedAt) throw new Error("PRODUCT_NOT_FOUND");
        if (current.business.deletedAt) throw new Error("BUSINESS_DELETED");

        if (input.data.categoryId !== undefined && input.data.categoryId !== null) {
          const category = await tx.category.findFirst({
            where: { id: input.data.categoryId, isActive: true },
            select: {
              id: true,
              parentId: true,
              parent: {
                select: {
                  id: true,
                  isActive: true,
                  parentId: true,
                },
              },
            },
          });

          if (!category) {
            throw new CategoryAssignmentError("Selected category was not found or is inactive.");
          }
          if (category.parentId && (!category.parent || !category.parent.isActive)) {
            throw new CategoryAssignmentError("The selected subcategory belongs to an inactive or unavailable parent category.");
          }
          if (category.parent?.parentId) {
            throw new CategoryAssignmentError("This category is deeper than the supported two-level hierarchy. Select a valid subcategory instead.");
          }

          const activeChild = await tx.category.findFirst({
            where: { parentId: category.id, isActive: true },
            select: { id: true },
          });
          if (activeChild) {
            throw new CategoryAssignmentError("This is a parent category. Select one of its active subcategories instead.");
          }
        }

        const isActivating = current.status !== BusinessStatus.ACTIVE && input.data.status === BusinessStatus.ACTIVE;
        if (input.pricingWasProvided || isActivating) {
          const pricingError = validateProductPricing(
            input.data.price !== undefined ? input.data.price : current.price,
            input.data.priceMin !== undefined ? input.data.priceMin : current.priceMin,
            input.data.priceMax !== undefined ? input.data.priceMax : current.priceMax,
          );
          if (pricingError) throw new ProductPricingError(pricingError);
        }

        if (isActivating) {
          const activeCount = await tx.product.count({
            where: { businessId: current.business.id, status: BusinessStatus.ACTIVE, deletedAt: null },
          });
          const referralBonusSlots = current.business.ownerId
            ? await getGrantedProductSlotBonus(current.business.ownerId, tx)
            : 0;
          const purchasedSlots = current.business.ownerId
            ? await getPurchasedProductSlotCount(current.business.ownerId, tx)
            : 0;
          const maximum = BASE_MAX_ACTIVE_PRODUCTS + Math.max(0, Number(referralBonusSlots) || 0) + purchasedSlots;
          if (activeCount >= maximum) throw new ProductCapacityError(activeCount, maximum);
        }

        const beforeData = {
          id: current.id,
          name: current.name,
          description: current.description,
          categoryId: current.categoryId,
          price: current.price,
          originalPrice: current.originalPrice,
          priceMin: current.priceMin,
          priceMax: current.priceMax,
          availability: current.availability,
          stockQuantity: current.stockQuantity,
          shippingWeightKg: current.shippingWeightKg,
          shippingLengthCm: current.shippingLengthCm,
          shippingWidthCm: current.shippingWidthCm,
          shippingHeightCm: current.shippingHeightCm,
          attributes: current.attributes,
          condition: current.condition,
          status: current.status,
          keywords: current.keywords,
          imageUrl: current.imageUrl,
          images: current.images.map((image) => ({ url: image.url, publicId: image.publicId, sortOrder: image.sortOrder })),
          updatedAt: current.updatedAt.toISOString(),
        } as Prisma.InputJsonValue;

        if (Object.keys(input.data).length > 0) {
          await tx.product.update({ where: { id: current.id }, data: input.data });
        }
        if (input.imageInputs !== undefined) {
          await tx.productImage.deleteMany({ where: { productId: current.id } });
          if (input.imageInputs.length > 0) {
            await tx.productImage.createMany({
              data: input.imageInputs.map((image) => ({
                productId: current.id,
                url: image.url,
                publicId: image.publicId,
                sortOrder: image.sortOrder,
              })),
            });
          }
        }

        const updated = await tx.product.findUniqueOrThrow({
          where: { id: current.id },
          include: {
            business: { select: { id: true, name: true, deletedAt: true, location: { select: { area: true } } } },
            category: {
              include: {
                parent: {
                  select: {
                    id: true,
                    name: true,
                    parentId: true,
                    iconKey: true,
                    imageUrl: true,
                    sortOrder: true,
                    isActive: true,
                  },
                },
              },
            },
            images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
          },
        });
        const statusChanged = current.status !== updated.status;
        const changedFields = [...Object.keys(input.data), ...(input.imageInputs !== undefined ? ["images"] : [])];

        await writeAdminAuditLog(tx, {
          adminId: input.adminId,
          action: statusChanged ? "PRODUCT_STATUS_CHANGED_BY_ADMIN" : "PRODUCT_UPDATED_BY_ADMIN",
          entityType: "PRODUCT",
          entityId: current.id,
          beforeData,
          afterData: {
            id: updated.id,
            name: updated.name,
            description: updated.description,
            categoryId: updated.categoryId,
            price: updated.price,
            originalPrice: updated.originalPrice,
            priceMin: updated.priceMin,
            priceMax: updated.priceMax,
            availability: updated.availability,
            stockQuantity: updated.stockQuantity,
            shippingWeightKg: updated.shippingWeightKg,
            shippingLengthCm: updated.shippingLengthCm,
            shippingWidthCm: updated.shippingWidthCm,
            shippingHeightCm: updated.shippingHeightCm,
            attributes: updated.attributes,
            condition: updated.condition,
            status: updated.status,
            keywords: updated.keywords,
            imageUrl: updated.imageUrl,
            images: updated.images.map((image) => ({ url: image.url, publicId: image.publicId, sortOrder: image.sortOrder })),
            updatedAt: updated.updatedAt.toISOString(),
          } as Prisma.InputJsonValue,
          metadata: {
            businessId: current.business.id,
            businessName: current.business.name,
            changedFields,
            statusChanged,
            previousStatus: current.status,
            newStatus: updated.status,
            imagesReplaced: input.imageInputs !== undefined,
          } as Prisma.InputJsonValue,
        });

        return {
          product: updated,
          ownerId: current.business.ownerId,
          previousAvailability: current.availability,
          previousPrice: current.price,
          previousOriginalPrice: current.originalPrice,
        };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (isPrismaErrorCode(error, "P2034") && attempt < 3) continue;
      throw error;
    }
  }
  throw new Error("PRODUCT_UPDATE_RETRIES_EXHAUSTED");
}

export async function GET(_request: Request, { params }: RouteContext) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;
  try {
    const { id: productId } = await params;
    if (!productId) return jsonError("Product ID is required.", 400);
    const product = await getProduct(productId);
    if (!product) return jsonError("Product not found.", 404);
    return NextResponse.json({ product }, { headers: jsonHeaders() });
  } catch (error) {
    console.error("Admin product GET error:", error);
    return jsonError("Unable to load product.", 500);
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;
  try {
    const { id: productId } = await params;
    if (!productId) return jsonError("Product ID is required.", 400);
    const existing = await prisma.product.findUnique({
      where: { id: productId },
      include: { business: { select: { id: true, name: true, ownerId: true, deletedAt: true } } },
    });
    if (!existing) return jsonError("Product not found.", 404);
    if (existing.deletedAt) return jsonError("This product has been deleted and cannot be edited.", 409);
    if (existing.business.deletedAt) return jsonError("This business has been deleted and its products cannot be edited.", 409);

    const bodyResult = await readJsonBody(request);
    if (!bodyResult.ok) return bodyResult.reason === "TOO_LARGE"
      ? jsonError("Request body is too large.", 413)
      : jsonError("Request body must contain valid JSON.", 400);
    if (!isRecord(bodyResult.value)) return jsonError("Invalid request body.", 400);
    const body = bodyResult.value;
    if (Object.keys(body).length === 0) return jsonError("No changes provided.", 400);

    const data: ProductUpdateData = {};
    if (hasOwn(body, "name")) {
      const name = cleanString(body.name);
      if (!name) return jsonError("Product name is required.", 400);
      if (name.length > 200) return jsonError("Product name must not exceed 200 characters.", 400);
      data.name = name;
    }
    if (hasOwn(body, "description")) {
      if (body.description !== null && typeof body.description !== "string") return jsonError("Product description must be a string or null.", 400);
      const description = cleanString(body.description);
      if (description.length > 2000) return jsonError("Product description must not exceed 2,000 characters.", 400);
      data.description = description || null;
    }
    if (hasOwn(body, "categoryId")) {
      if (body.categoryId !== null && typeof body.categoryId !== "string") return jsonError("Category ID must be a string or null.", 400);
      const categoryId = cleanString(body.categoryId);
      data.categoryId = categoryId || null;
    }

    let pricingWasProvided = false;
    for (const field of ["price", "priceMin", "priceMax"] as const) {
      if (!hasOwn(body, field)) continue;
      const parsed = parseOptionalInt(body[field]);
      if (!parsed.valid) {
        const label = field === "price" ? "Price" : field === "priceMin" ? "Minimum price" : "Maximum price";
        return jsonError(`${label} must be a whole number between 0 and 2,147,483,647.`, 400);
      }
      data[field] = parsed.value;
      pricingWasProvided = true;
    }

    if (hasOwn(body, "originalPrice")) {
      const parsed = parseOptionalInt(body.originalPrice);
      if (!parsed.valid) {
        return jsonError("Original price must be a whole number between 1 and 2,147,483,647, or null.", 400);
      }
      if (parsed.value !== null && parsed.value <= 0) {
        return jsonError("Original price must be a positive whole number.", 400);
      }
      data.originalPrice = parsed.value;
      pricingWasProvided = true;
    }

    const resultingPrice = data.price !== undefined ? data.price : existing.price;
    const resultingOriginalPrice = data.originalPrice !== undefined
      ? data.originalPrice
      : existing.originalPrice;

    if (resultingOriginalPrice !== null) {
      if (resultingPrice === null || resultingPrice <= 0) {
        return jsonError("Enter a positive selling price before adding an original price.", 400);
      }
      if (resultingOriginalPrice <= resultingPrice) {
        return jsonError("Original price must be greater than the selling price.", 400);
      }
    }

    if (hasOwn(body, "availability")) {
      if (!isAvailability(body.availability)) return jsonError("Invalid availability value.", 400);
      data.availability = body.availability;
    }

    if (hasOwn(body, "stockQuantity")) {
      const parsed = parseOptionalInt(body.stockQuantity);
      if (!parsed.valid) {
        return jsonError("Stock quantity must be null or a whole number between 0 and 2,147,483,647.", 400);
      }
      data.stockQuantity = parsed.value;
    }

    const shippingKeys = [
      "shippingWeightKg",
      "shippingLengthCm",
      "shippingWidthCm",
      "shippingHeightCm",
    ] as const;
    for (const key of shippingKeys) {
      if (!hasOwn(body, key)) continue;
      const parsed = parseOptionalPositiveDecimal(body[key]);
      if (!parsed.valid) {
        return jsonError("Package weight and dimensions must be positive numbers no greater than 1,000.", 400);
      }
      data[key] = parsed.value;
    }

    const shippingWasProvided = shippingKeys.some((key) => hasOwn(body, key));
    const finalShippingValues = [
      data.shippingWeightKg !== undefined ? data.shippingWeightKg : existing.shippingWeightKg,
      data.shippingLengthCm !== undefined ? data.shippingLengthCm : existing.shippingLengthCm,
      data.shippingWidthCm !== undefined ? data.shippingWidthCm : existing.shippingWidthCm,
      data.shippingHeightCm !== undefined ? data.shippingHeightCm : existing.shippingHeightCm,
    ];
    const hasAnyShipping = finalShippingValues.some((value) => value !== null);
    const hasCompleteShipping = hasCompleteShippingMeasurements(finalShippingValues);
    if (shippingWasProvided && hasAnyShipping && !hasCompleteShipping) {
      return jsonError("Enter all four package measurements, or clear all four.", 400);
    }

    if (hasOwn(body, "attributes")) {
      const parsed = parseAttributes(body.attributes);
      if (!parsed.valid) return jsonError(parsed.error, 400);
      data.attributes = attributesForPrisma(parsed.value);
    }
    if (hasOwn(body, "condition")) {
      const parsed = parseCondition(body.condition);
      if (!parsed.valid) return jsonError("Invalid item condition.", 400);
      data.condition = parsed.value;
    }

    if (hasOwn(body, "status")) {
      if (!isProductStatus(body.status)) return jsonError("Invalid product status.", 400);
      data.status = body.status;
    }
    if (hasOwn(body, "keywords")) {
      const parsed = parseKeywords(body.keywords);
      if (!parsed.valid) return jsonError("Keywords must be an array of up to 30 strings. Each keyword may contain up to 80 characters, with 1,500 characters combined.", 400);
      data.keywords = parsed.value;
    }

    let imageInputs: ProductImageInput[] | undefined;
    if (hasOwn(body, "images")) {
      const parsed = parseImages(body.images);
      if (!parsed.valid) return jsonError("Images must be an array of up to 20 valid HTTP or HTTPS image URLs.", 400);
      imageInputs = parsed.value;
      data.imageUrl = imageInputs[0]?.url ?? null;
    }

    const finalAvailability = data.availability ?? existing.availability;
    const finalPrice = data.price !== undefined ? data.price : existing.price;
    if (
      (shippingWasProvided || hasOwn(body, "availability") || hasOwn(body, "price")) &&
      finalAvailability === Availability.AVAILABLE &&
      finalPrice !== null &&
      finalPrice > 0 &&
      !hasCompleteShipping
    ) {
      return jsonError("Add the packaged item's weight and all dimensions before marking a fixed-price product as Available.", 400);
    }

    if (Object.keys(data).length === 0 && imageInputs === undefined) return jsonError("No supported changes were provided.", 400);

    const updated = await updateProductWithRetry({ productId, adminId: auth.user.id, data, imageInputs, pricingWasProvided });
    const availabilityChanged = updated.product.availability !== updated.previousAvailability;
    if (hasOwn(body, "price") || hasOwn(body, "originalPrice")) {
      try {
        await notifySavedBuyersOfProductDiscount({
          productId: updated.product.id,
          productName: updated.product.name,
          businessName: updated.product.business.name,
          previousPrice: updated.previousPrice,
          previousOriginalPrice: updated.previousOriginalPrice,
          currentPrice: updated.product.price,
          currentOriginalPrice: updated.product.originalPrice,
          updatedAt: updated.product.updatedAt,
        });
      } catch (discountNotificationError) {
        console.error("ADMIN_PRODUCT_DISCOUNT_NOTIFICATION_ERROR:", discountNotificationError);
      }
    }
    await notifyProductOwner({
      ownerId: updated.ownerId,
      productId: updated.product.id,
      businessId: updated.product.business.id,
      type: availabilityChanged ? NotificationType.PRODUCT_AVAILABILITY_CHANGED : NotificationType.PRODUCT_UPDATED,
      title: availabilityChanged ? "Product availability changed" : "Product updated",
      message: availabilityChanged
        ? `The availability of "${updated.product.name}" has been changed by a ReMarket admin.`
        : `"${updated.product.name}" has been updated by a ReMarket admin.`,
    });
    return NextResponse.json({ success: true, product: updated.product }, { headers: jsonHeaders() });
  } catch (error) {
    if (error instanceof ProductCapacityError) {
      return NextResponse.json({
        error: error.message,
        code: "ACTIVE_PRODUCT_LIMIT",
        activeProductCount: error.activeCount,
        maxActiveProducts: error.maximum,
        availableSlots: Math.max(0, error.maximum - error.activeCount),
      }, { status: 409, headers: jsonHeaders() });
    }
    if (error instanceof ProductPricingError) return jsonError(error.message, 400);
    if (error instanceof CategoryAssignmentError) return jsonError(error.message, 400);
    if (error instanceof Error && error.message === "PRODUCT_NOT_FOUND") return jsonError("Product not found.", 404);
    if (error instanceof Error && error.message === "BUSINESS_DELETED") return jsonError("This business has been deleted and its products cannot be edited.", 409);
    if (isPrismaErrorCode(error, "P2025")) return jsonError("Product could not be found.", 404);
    console.error("Admin product PATCH error:", error);
    return jsonError("Unable to update product.", 500);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;
  try {
    const { id: productId } = await params;
    if (!productId) return jsonError("Product ID is required.", 400);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.product.findUnique({
        where: { id: productId },
        select: {
          id: true,
          name: true,
          status: true,
          availability: true,
          categoryId: true,
          price: true,
          originalPrice: true,
          deletedAt: true,
          business: { select: { id: true, ownerId: true } },
        },
      });
      if (!existing) return { kind: "NOT_FOUND" as const };
      if (existing.deletedAt) return { kind: "ALREADY_DELETED" as const, productId: existing.id };

      const deletedAt = new Date();
      const updated = await tx.product.updateMany({
        where: { id: productId, deletedAt: null },
        data: { deletedAt, deletedById: auth.user.id },
      });
      if (updated.count !== 1) return { kind: "CONFLICT" as const };

      await writeAdminAuditLog(tx, {
        adminId: auth.user.id,
        action: "PRODUCT_DELETED_BY_ADMIN",
        entityType: "PRODUCT",
        entityId: existing.id,
        beforeData: {
          id: existing.id,
          name: existing.name,
          status: existing.status,
          availability: existing.availability,
          categoryId: existing.categoryId,
          price: existing.price,
          originalPrice: existing.originalPrice,
          deletedAt: null,
        } as Prisma.InputJsonValue,
        afterData: {
          id: existing.id,
          name: existing.name,
          status: existing.status,
          deletedAt: deletedAt.toISOString(),
          deletedById: auth.user.id,
        } as Prisma.InputJsonValue,
        metadata: { businessId: existing.business.id } as Prisma.InputJsonValue,
      });
      return {
        kind: "DELETED" as const,
        productId: existing.id,
        productName: existing.name,
        businessId: existing.business.id,
        ownerId: existing.business.ownerId,
        deletedAt,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.kind === "NOT_FOUND") return jsonError("Product not found.", 404);
    if (result.kind === "CONFLICT") return jsonError("Product could not be deleted because it was already deleted or changed.", 409);
    if (result.kind === "ALREADY_DELETED") {
      return NextResponse.json({ success: true, alreadyDeleted: true }, { headers: jsonHeaders() });
    }

    await notifyProductOwner({
      ownerId: result.ownerId,
      productId: result.productId,
      businessId: result.businessId,
      type: NotificationType.PRODUCT_REMOVED,
      title: "Product removed",
      message: `"${result.productName}" has been removed from your ReMarket business by an admin.`,
      dedupeKey: `product-removed:${result.productId}:${result.ownerId ?? "no-owner"}`,
    });
    return NextResponse.json({ success: true, productId: result.productId, deletedAt: result.deletedAt.toISOString() }, { headers: jsonHeaders() });
  } catch (error) {
    if (isPrismaErrorCode(error, "P2034")) {
      return jsonError("The product changed during deletion. Refresh and try again.", 409);
    }
    console.error("Admin product DELETE error:", error);
    return jsonError("Unable to delete product.", 500);
  }
}
