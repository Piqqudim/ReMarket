import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const VALID_STATUSES = ["ACTIVE", "INACTIVE", "PENDING"] as const;
const VALID_AVAILABILITIES = ["AVAILABLE", "ASK_SELLER", "UNAVAILABLE"] as const;

type ProductStatus = (typeof VALID_STATUSES)[number];
type ProductAvailability = (typeof VALID_AVAILABILITIES)[number];

const noStore = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
};

function isProductStatus(value: string): value is ProductStatus {
  return VALID_STATUSES.includes(value as ProductStatus);
}

function isProductAvailability(value: string): value is ProductAvailability {
  return VALID_AVAILABILITIES.includes(value as ProductAvailability);
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  try {
    const params = request.nextUrl.searchParams;
    const q = params.get("q")?.trim() ?? "";
    const status = params.get("status") ?? "";
    const availability = params.get("availability") ?? "";
    const rawPage = params.get("page");
    const rawPageSize = params.get("pageSize");
    const requestedPage = rawPage === null ? 1 : Number(rawPage);
    const requestedPageSize = rawPageSize === null ? 25 : Number(rawPageSize);

    if (q.length > 200) {
      return NextResponse.json(
        { error: "Search query must not exceed 200 characters." },
        { status: 400, headers: noStore },
      );
    }

    if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
      return NextResponse.json(
        { error: "Page must be a positive whole number." },
        { status: 400, headers: noStore },
      );
    }

    if (![10, 25, 50, 100].includes(requestedPageSize)) {
      return NextResponse.json(
        { error: "Page size must be 10, 25, 50 or 100." },
        { status: 400, headers: noStore },
      );
    }

    const pageSize = requestedPageSize;
    const where: Prisma.ProductWhereInput = {};

    if (isProductStatus(status)) where.status = status;
    if (isProductAvailability(availability)) where.availability = availability;

    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        { business: { name: { contains: q, mode: "insensitive" } } },
        { business: { location: { area: { contains: q, mode: "insensitive" } } } },
        {
          category: {
            is: {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                {
                  parent: {
                    is: { name: { contains: q, mode: "insensitive" } },
                  },
                },
              ],
            },
          },
        },
      ];
    }

    const totalItems = await prisma.product.count({ where });
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const page = Math.min(requestedPage, totalPages);

    const products = await prisma.product.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        business: {
          select: {
            id: true,
            name: true,
            deletedAt: true,
            location: { select: { area: true } },
          },
        },
        category: {
          select: {
            id: true,
            name: true,
            parentId: true,
            iconKey: true,
            imageUrl: true,
            sortOrder: true,
            parent: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });

    return NextResponse.json(
      {
        products: products.map((product) => ({
          id: product.id,
          name: product.name,
          description: product.description,
          price: product.price,
          priceMin: product.priceMin,
          priceMax: product.priceMax,
          originalPrice: product.originalPrice,
          availability: product.availability,
          status: product.status,
          stockQuantity: product.stockQuantity,
          shippingWeightKg: product.shippingWeightKg,
          shippingLengthCm: product.shippingLengthCm,
          shippingWidthCm: product.shippingWidthCm,
          shippingHeightCm: product.shippingHeightCm,
          condition: product.condition,
          keywords: product.keywords,
          attributes: product.attributes,
          imageUrl: product.imageUrl,
          deletedAt: product.deletedAt,
          business: {
            id: product.business.id,
            name: product.business.name,
            area: product.business.location?.area ?? "Location not added",
            deletedAt: product.business.deletedAt,
          },
          category: product.category
            ? {
                id: product.category.id,
                name: product.category.name,
                parentId: product.category.parentId,
                parent: product.category.parent
                  ? {
                      id: product.category.parent.id,
                      name: product.category.parent.name,
                    }
                  : null,
                iconKey: product.category.iconKey,
                imageUrl: product.category.imageUrl,
                sortOrder: product.category.sortOrder,
              }
            : null,
          updatedAt: product.updatedAt,
        })),
        pagination: {
          page,
          pageSize,
          totalItems,
          totalPages,
          hasPreviousPage: page > 1,
          hasNextPage: page < totalPages,
        },
      },
      { headers: noStore },
    );
  } catch (error) {
    console.error("Admin products GET error:", error);
    return NextResponse.json(
      { error: "Unable to load admin products." },
      { status: 500, headers: noStore },
    );
  }
}
