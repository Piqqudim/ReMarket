import {
  NextRequest,
  NextResponse,
} from "next/server";

import { prisma } from "@/lib/prisma";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { getProductRatingSummaries } from "@/lib/product-ratings";

const MAX_BUSINESS_ID_LENGTH = 100;

function getResponseHeaders(rateLimitHeaders: Headers): Headers {
  const headers = new Headers(rateLimitHeaders);
  headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
  return headers;
}

function getValidOriginalPrice(
  price: number | null,
  originalPrice: number | null,
): number | null {
  if (
    price === null ||
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    originalPrice === null ||
    !Number.isSafeInteger(originalPrice) ||
    originalPrice <= price
  ) {
    return null;
  }

  return originalPrice;
}

function formatCategory(category: {
  id: string;
  name: string;
  iconKey: string;
  imageUrl: string | null;
  parentId: string | null;
  isActive: boolean;
  sortOrder: number;
  parent: {
    id: string;
    name: string;
    isActive: boolean;
  } | null;
}) {
  if (!category.isActive) return null;

  return {
    id: category.id,
    name: category.name,
    iconKey: category.iconKey,
    imageUrl: category.imageUrl,
    parentId: category.parentId,
    sortOrder: category.sortOrder,
    parent:
      category.parent?.isActive
        ? {
            id: category.parent.id,
            name: category.parent.name,
          }
        : null,
  };
}

export async function GET(
  request: NextRequest,
  {
    params,
  }: {
    params: Promise<{ id: string }>;
  },
) {
  const rateLimit = checkPublicRateLimit(request, "featured");

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many business requests. Please try again shortly." },
      {
        status: 429,
        headers: getResponseHeaders(rateLimit.headers),
      },
    );
  }

  try {
    const { id } = await params;

    if (!id || !id.trim()) {
      return NextResponse.json(
        { error: "Business ID is required." },
        {
          status: 400,
          headers: getResponseHeaders(rateLimit.headers),
        },
      );
    }

    if (id.length > MAX_BUSINESS_ID_LENGTH) {
      return NextResponse.json(
        { error: "Invalid business ID." },
        {
          status: 400,
          headers: getResponseHeaders(rateLimit.headers),
        },
      );
    }

    const business = await prisma.business.findFirst({
      where: {
        id,
        status: "ACTIVE",
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        ownerName: true,
        description: true,
        imageUrl: true,
        availability: true,
        verification: true,
        performanceLevel: true,

        location: {
          select: {
            id: true,
            area: true,
            street: true,
            address: true,
            lat: true,
            long: true,
            verification: true,
          },
        },

        categories: {
          where: {
            category: {
              isActive: true,
            },
          },
          select: {
            category: {
              select: {
                id: true,
                name: true,
                iconKey: true,
                imageUrl: true,
                parentId: true,
                isActive: true,
                sortOrder: true,
                parent: {
                  select: {
                    id: true,
                    name: true,
                    isActive: true,
                  },
                },
              },
            },
          },
        },

        products: {
          where: {
            status: "ACTIVE",
            deletedAt: null,
          },
          select: {
            id: true,
            name: true,
            description: true,
            price: true,
            originalPrice: true,
            availability: true,
            stockQuantity: true,
            shippingWeightKg: true,
            shippingLengthCm: true,
            shippingWidthCm: true,
            shippingHeightCm: true,
            imageUrl: true,
            keywords: true,
            category: {
              select: {
                id: true,
                name: true,
                iconKey: true,
                imageUrl: true,
                parentId: true,
                isActive: true,
                sortOrder: true,
                parent: {
                  select: {
                    id: true,
                    name: true,
                    isActive: true,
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
              orderBy: [
                { sortOrder: "asc" },
                { createdAt: "asc" },
              ],
            },
          },
          orderBy: {
            updatedAt: "desc",
          },
        },

        _count: {
          select: {
            products: {
              where: {
                status: "ACTIVE",
                deletedAt: null,
              },
            },
          },
        },

      },
    });

    if (!business) {
      return NextResponse.json(
        { error: "Business not found." },
        {
          status: 404,
          headers: getResponseHeaders(rateLimit.headers),
        },
      );
    }

    // The same administrator-managed contacts are shown on every business page.
    const publicContacts = await prisma.adminPublicContact.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, label: true, phone: true, whatsappEnabled: true },
    });

    const reviewSummary = await prisma.businessReview.aggregate({
      where: {
        businessId: business.id,
      },
      _avg: {
        rating: true,
      },
      _count: {
        _all: true,
      },
    });

    // Aggregate product reviews in one grouped query instead of issuing one query per card.
    const productRatingSummaries = await getProductRatingSummaries(
      business.products.map((product) => product.id),
    );

    const reviewCount = reviewSummary._count._all;
    const averageRating =
      reviewCount > 0 && reviewSummary._avg.rating !== null
        ? Number(reviewSummary._avg.rating.toFixed(1))
        : 0;

    const hasValidCoordinates = Boolean(
      business.location &&
        typeof business.location.lat === "number" &&
        Number.isFinite(business.location.lat) &&
        business.location.lat >= -90 &&
        business.location.lat <= 90 &&
        typeof business.location.long === "number" &&
        Number.isFinite(business.location.long) &&
        business.location.long >= -180 &&
        business.location.long <= 180,
    );

    const hasAddress = Boolean(business.location?.address?.trim());
    const hasDirections = hasValidCoordinates || hasAddress;

    const businessCategories = business.categories
      .map((item) => formatCategory(item.category))
      .filter((category): category is NonNullable<typeof category> => Boolean(category));

    const formattedBusiness = {
      id: business.id,
      name: business.name,
      ownerName: business.ownerName,
      description: business.description,
      imageUrl: business.imageUrl,

      location: {
        id: business.location?.id ?? null,
        area: business.location?.area ?? "Location not added",
        street: business.location?.street ?? null,
        address: business.location?.address ?? null,
        hasDirections,
        verification: business.location?.verification ?? "UNVERIFIED",
      },

      availability: business.availability,
      verification: business.verification,
      verified: business.verification === "VERIFIED",
      performanceLevel: business.performanceLevel,

      category: businessCategories[0]?.name ?? "Other",
      categories: businessCategories.map((category) => category.name),
      businessCategories,

      productCount: business._count.products,
      averageRating,
      reviewCount,

      products: business.products.map((product) => {
        const ratingSummary = productRatingSummaries.get(product.id);
        const hasShippingMeasurements = [
          product.shippingWeightKg,
          product.shippingLengthCm,
          product.shippingWidthCm,
          product.shippingHeightCm,
        ].every((value) => typeof value === "number" && Number.isFinite(value) && value > 0);
        const isPurchaseReady = product.availability === "AVAILABLE" &&
          typeof product.price === "number" && Number.isSafeInteger(product.price) && product.price > 0 &&
          hasShippingMeasurements &&
          (product.stockQuantity === null || (Number.isSafeInteger(product.stockQuantity) && product.stockQuantity > 0));

        return {
          id: product.id,
          name: product.name,
          description: product.description,
          price: product.price,
          originalPrice: getValidOriginalPrice(
            product.price,
            product.originalPrice,
          ),
          availability: product.availability,
          stockQuantity: product.stockQuantity,
          rating: ratingSummary?.rating ?? null,
          reviewCount: ratingSummary?.reviewCount ?? 0,
          hasShippingMeasurements,
          isPurchaseReady,
          imageUrl: product.imageUrl,
          keywords: product.keywords,
          category: product.category
            ? formatCategory(product.category)
            : null,
          images: product.images.map((image) => ({
            id: image.id,
            url: image.url,
            publicId: image.publicId,
            sortOrder: image.sortOrder,
          })),
        };
      }),

      publicContacts: publicContacts.map((contact) => ({
        id: contact.id, label: contact.label, phone: contact.phone, whatsappEnabled: contact.whatsappEnabled,
      })),
    };

    return NextResponse.json(
      { business: formattedBusiness },
      {
        headers: getResponseHeaders(rateLimit.headers),
      },
    );
  } catch (error) {
    console.error("Public Business API error:", error);

    return NextResponse.json(
      { error: "Unable to load business." },
      {
        status: 500,
        headers: getResponseHeaders(rateLimit.headers),
      },
    );
  }
}
