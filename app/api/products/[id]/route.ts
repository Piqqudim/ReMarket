import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";

const MAX_PRODUCT_ID_LENGTH = 100;
const RELATED_PRODUCT_LIMIT = 6;

function responseHeaders(baseHeaders?: HeadersInit): Headers {
  const headers = new Headers(baseHeaders);
  headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
  return headers;
}

function jsonError(message: string, status: number, headers?: HeadersInit) {
  return NextResponse.json(
    { product: null, relatedProducts: [], error: message },
    { status, headers: responseHeaders(headers) },
  );
}

function toMoneyNumber(value: unknown): number | null {
  let amount: number;

  if (typeof value === "number") {
    amount = value;
  } else if (typeof value === "string") {
    const normalized = value.trim().replace(/,/g, "");
    if (!normalized) return null;
    amount = Number(normalized);
  } else if (typeof value === "bigint") {
    amount = Number(value);
    if (!Number.isSafeInteger(amount)) return null;
  } else if (typeof value === "object" && value !== null) {
    const decimal = value as { toNumber?: () => number };
    if (typeof decimal.toNumber !== "function") return null;
    try {
      amount = decimal.toNumber();
    } catch {
      return null;
    }
  } else {
    return null;
  }

  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function getDisplayOriginalPrice(
  price: unknown,
  originalPrice: unknown,
): number | null {
  const current = toMoneyNumber(price);
  const original = toMoneyNumber(originalPrice);
  return current !== null && current > 0 && original !== null && original > current
    ? original
    : null;
}

type CategorySummary = {
  id: string;
  name: string;
  isActive: boolean;
  parentId: string | null;
  imageUrl?: string | null;
  iconKey?: string;
  sortOrder?: number;
  parent: {
    id: string;
    name: string;
    isActive: boolean;
    imageUrl?: string | null;
    iconKey?: string;
    sortOrder?: number;
  } | null;
};

const relatedProductSelect = {
  id: true,
  name: true,
  description: true,
  price: true,
  originalPrice: true,
  stockQuantity: true,
  availability: true,
  imageUrl: true,
  images: {
    select: { id: true, url: true, publicId: true, sortOrder: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    take: 1,
  },
  category: {
    select: {
      id: true,
      name: true,
      isActive: true,
      parentId: true,
      imageUrl: true,
      iconKey: true,
      sortOrder: true,
      parent: {
        select: {
          id: true,
          name: true,
          isActive: true,
          imageUrl: true,
          iconKey: true,
          sortOrder: true,
        },
      },
    },
  },
} satisfies Prisma.ProductSelect;

type RelatedProductRow = Prisma.ProductGetPayload<{
  select: typeof relatedProductSelect;
}>;

function buildRelatedProductWhere(
  productId: string,
  excludedIds: string[],
  businessId: string,
  categoryId: string | null,
  area?: string | null,
): Prisma.ProductWhereInput {
  return {
    id: { notIn: [productId, ...excludedIds] },
    businessId: { not: businessId },
    status: "ACTIVE",
    deletedAt: null,
    ...(categoryId
      ? { category: { is: { id: categoryId, isActive: true } } }
      : {}),
    business: {
      is: {
        status: "ACTIVE",
        deletedAt: null,
        ...(area ? { location: { is: { area } } } : {}),
      },
    },
  };
}

function formatCategory(category: CategorySummary | null) {
  if (!category?.isActive) return null;

  const parent = category.parent?.isActive ? category.parent : null;

  return {
    id: category.id,
    name: category.name,
    parentId: category.parentId,
    imageUrl: category.imageUrl ?? null,
    ...(category.iconKey !== undefined ? { iconKey: category.iconKey } : {}),
    ...(category.sortOrder !== undefined ? { sortOrder: category.sortOrder } : {}),
    parent: parent
      ? {
          id: parent.id,
          name: parent.name,
          imageUrl: parent.imageUrl ?? null,
          ...(parent.iconKey !== undefined ? { iconKey: parent.iconKey } : {}),
          ...(parent.sortOrder !== undefined ? { sortOrder: parent.sortOrder } : {}),
        }
      : null,
  };
}

function formatRelatedProduct(related: RelatedProductRow) {
  return {
    id: related.id,
    name: related.name,
    description: related.description,
    price: toMoneyNumber(related.price),
    originalPrice: getDisplayOriginalPrice(related.price, related.originalPrice),
    stockQuantity: related.stockQuantity,
    availability: related.availability,
    imageUrl: related.imageUrl ?? related.images[0]?.url ?? null,
    images: related.images.map((image) => ({
      id: image.id,
      url: image.url,
      publicId: image.publicId,
      sortOrder: image.sortOrder,
    })),
    category: formatCategory(related.category),
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const rateLimit = checkPublicRateLimit(request, "product-details");
  if (!rateLimit.allowed) {
    return jsonError(
      "Too many product requests. Please try again shortly.",
      429,
      rateLimit.headers,
    );
  }

  try {
    const { id } = await params;
    const productId = typeof id === "string" ? id.trim() : "";
    if (!productId || productId.length > MAX_PRODUCT_ID_LENGTH) {
      return jsonError("Invalid product ID.", 400, rateLimit.headers);
    }

    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        status: "ACTIVE",
        deletedAt: null,
        business: { is: { status: "ACTIVE", deletedAt: null } },
      },
      select: {
        id: true,
        name: true,
        description: true,
        price: true,
        originalPrice: true,
        stockQuantity: true,
        availability: true,
        imageUrl: true,
        keywords: true,
        shippingWeightKg: true,
        shippingLengthCm: true,
        shippingWidthCm: true,
        shippingHeightCm: true,
        createdAt: true,
        updatedAt: true,
        category: {
          select: {
            id: true,
            name: true,
            isActive: true,
            iconKey: true,
            imageUrl: true,
            sortOrder: true,
            parentId: true,
            parent: {
              select: {
                id: true,
                name: true,
                isActive: true,
                imageUrl: true,
                iconKey: true,
                sortOrder: true,
              },
            },
          },
        },
        images: {
          select: {
            id: true,
            url: true,
            publicId: true,
            sortOrder: true,
            createdAt: true,
          },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        business: {
          select: {
            id: true,
            name: true,
            ownerName: true,
            description: true,
            imageUrl: true,
            availability: true,
            verification: true,
            showContactInfo: true,
            location: {
              select: {
                id: true,
                area: true,
                street: true,
                address: true,
                verification: true,
              },
            },
            categories: {
              where: { category: { isActive: true } },
              select: {
                category: {
                  select: {
                    id: true,
                    name: true,
                    isActive: true,
                    parentId: true,
                    imageUrl: true,
                    iconKey: true,
                    sortOrder: true,
                    parent: {
                      select: {
                        id: true,
                        name: true,
                        isActive: true,
                        imageUrl: true,
                        iconKey: true,
                        sortOrder: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!product) {
      return jsonError("Product not found.", 404, rateLimit.headers);
    }

    // A single admin-managed public contact list is shared by all sellers and products.
    const publicContacts = await prisma.adminPublicContact.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, label: true, phone: true, whatsappEnabled: true },
    });

    const seller = product.business;

    const businessCategories = seller.categories
      .map((item) => formatCategory(item.category))
      .filter((category): category is NonNullable<typeof category> => category !== null);

    const sellerCategories = businessCategories.map((category) => ({
      id: category.id,
      name: category.name,
    }));
    const [productRating, productReviewCount] = await Promise.all([
      prisma.productReview.aggregate({ where: { productId: product.id, status: "PUBLISHED" }, _avg: { rating: true } }),
      prisma.productReview.count({ where: { productId: product.id, status: "PUBLISHED" } }),
    ]);
    const hasShippingMeasurements = [
      product.shippingWeightKg,
      product.shippingLengthCm,
      product.shippingWidthCm,
      product.shippingHeightCm,
    ].every((value) => typeof value === "number" && Number.isFinite(value) && value > 0);
    const isPurchaseReady = product.availability === "AVAILABLE" &&
      product.price !== null && Number.isSafeInteger(product.price) && product.price > 0 &&
      hasShippingMeasurements &&
      (product.stockQuantity === null || (Number.isSafeInteger(product.stockQuantity) && product.stockQuantity > 0));

    const activeCategoryId = product.category?.isActive
      ? product.category.id
      : null;

    const recommendationAvailabilityWhere: Prisma.ProductWhereInput = {
      status: "ACTIVE",
      deletedAt: null,
      availability: { not: "UNAVAILABLE" },
      OR: [
        { stockQuantity: null },
        { stockQuantity: { gt: 0 } },
      ],
      business: { is: { status: "ACTIVE", deletedAt: null } },
    };

    // Keep same-seller discovery separate from cross-seller recommendations.
    // Products with no tracked stock (0) or explicitly unavailable products
    // are excluded so they are never presented as purchasable suggestions.
    const [sameSellerProducts, similarProducts] = await Promise.all([
      prisma.product.findMany({
        where: {
          ...recommendationAvailabilityWhere,
          id: { not: product.id },
          businessId: seller.id,
        },
        select: relatedProductSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: RELATED_PRODUCT_LIMIT,
      }),
      prisma.product.findMany({
        where: {
          AND: [
            buildRelatedProductWhere(
              product.id,
              [],
              seller.id,
              activeCategoryId,
              seller.location?.area,
            ),
            recommendationAvailabilityWhere,
          ],
        },
        select: relatedProductSelect,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: RELATED_PRODUCT_LIMIT,
      }),
    ]);

    const formattedProduct = {
      id: product.id,
      name: product.name,
      description: product.description,
      price: toMoneyNumber(product.price),
      originalPrice: getDisplayOriginalPrice(product.price, product.originalPrice),
      stockQuantity: product.stockQuantity,
      availability: product.availability,
      imageUrl: product.imageUrl ?? product.images[0]?.url ?? null,
      keywords: product.keywords,
      // Return the persisted package measurements as well as the readiness flag.
      // Product Details needs the actual values, not only a boolean indicating completeness.
      shippingWeightKg: product.shippingWeightKg,
      shippingLengthCm: product.shippingLengthCm,
      shippingWidthCm: product.shippingWidthCm,
      shippingHeightCm: product.shippingHeightCm,
      rating: productReviewCount > 0 ? productRating._avg.rating : null,
      reviewCount: productReviewCount,
      hasShippingMeasurements,
      isPurchaseReady,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
      category: formatCategory(product.category),
      images: product.images.map((image) => ({
        id: image.id,
        url: image.url,
        publicId: image.publicId,
        sortOrder: image.sortOrder,
      })),
      seller: {
        id: seller.id,
        name: seller.name,
        ownerName: seller.ownerName,
        description: seller.description,
        imageUrl: seller.imageUrl,
        availability: seller.availability,
        verification: seller.verification,
        verified: seller.verification === "VERIFIED",
        location: seller.location
          ? {
              id: seller.location.id,
              area: seller.location.area,
              ...(seller.showContactInfo ? {
                street: seller.location.street,
                address: seller.location.address,
              } : {}),
              verification: seller.location.verification,
            }
          : null,
        publicContacts: publicContacts.map((contact) => ({
          id: contact.id,
          label: contact.label,
          phone: contact.phone,
          whatsappEnabled: contact.whatsappEnabled,
        })),
        categories: sellerCategories,
        businessCategories,
        category: sellerCategories[0]?.name ?? "Uncategorised",
      },
    };

    return NextResponse.json(
      {
        product: formattedProduct,
        sameSellerProducts: sameSellerProducts.map(formatRelatedProduct),
        similarProducts: similarProducts.map(formatRelatedProduct),
        // Backwards-compatible field for any older client that still reads it.
        relatedProducts: [...similarProducts, ...sameSellerProducts].map(formatRelatedProduct),
      },
      { headers: responseHeaders(rateLimit.headers) },
    );
  } catch (error) {
    console.error("Public Product Details API error:", error);
    return jsonError(
      "Unable to load this product. Please try again.",
      500,
      rateLimit.headers,
    );
  }
}
