import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;
const noStore = { "Cache-Control": "public, max-age=60, stale-while-revalidate=120" };
const productSelect = {
  id: true, name: true, description: true, price: true, originalPrice: true,
  availability: true, imageUrl: true, stockQuantity: true,
  shippingWeightKg: true, shippingLengthCm: true, shippingWidthCm: true, shippingHeightCm: true,
  category: { select: { name: true, isActive: true } },
  images: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], take: 1, select: { url: true } },
  business: { select: { id: true, name: true, verification: true, location: { select: { area: true } } } },
} satisfies Prisma.ProductSelect;

export async function GET() {
  const now = new Date();
  try {
    const [sections, campaigns] = await Promise.all([
      prisma.homepageSection.findMany({
        where: {
          isActive: true,
          AND: [
            { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
            { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
          ],
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        take: 20,
        include: {
          category: { select: { id: true, name: true } },
          business: { select: { id: true, name: true } },
          campaign: { select: { id: true, name: true, description: true, bannerImageUrl: true, startsAt: true, endsAt: true, isPublished: true, status: true, products: { include: { product: { select: { id: true } } } } } },
          products: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { product: { select: { id: true } } } },
        },
      }),
      prisma.campaign.findMany({
        where: { isPublished: true, status: { in: ["SCHEDULED", "ACTIVE"] }, startsAt: { lte: now }, endsAt: { gt: now } },
        orderBy: [{ startsAt: "asc" }, { createdAt: "desc" }], take: 5,
        select: { id: true, name: true, description: true, bannerImageUrl: true, startsAt: true, endsAt: true },
      }),
    ]);

    const baseWhere: Prisma.ProductWhereInput = {
      status: "ACTIVE", deletedAt: null, availability: { not: "UNAVAILABLE" },
      business: { is: { status: "ACTIVE", deletedAt: null } },
    };
    const output = await Promise.all(sections.map(async (section) => {
      let ids: string[] = section.products.map((item) => item.product.id);
      let dynamicWhere: Prisma.ProductWhereInput | null = null;
      let orderBy: Prisma.ProductOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
      switch (section.type) {
        case "PRICE_BELOW": dynamicWhere = { price: { not: null, lte: section.maxPrice ?? Number.MAX_SAFE_INTEGER } }; break;
        case "PRICE_RANGE": dynamicWhere = { price: { not: null, ...(section.minPrice !== null ? { gte: section.minPrice } : {}), ...(section.maxPrice !== null ? { lte: section.maxPrice } : {}) } }; break;
        case "CATEGORY": dynamicWhere = section.categoryId ? { categoryId: section.categoryId, category: { is: { isActive: true } } } : null; break;
        case "SELLER": dynamicWhere = section.businessId ? { businessId: section.businessId } : null; break;
        case "DISCOUNTED":
          dynamicWhere = { price: { not: null }, originalPrice: { not: null } };
          break;
        case "CAMPAIGN":
          if (section.campaign?.isPublished && ["SCHEDULED", "ACTIVE"].includes(section.campaign.status) && section.campaign.startsAt <= now && section.campaign.endsAt > now) ids = section.campaign.products.map((entry) => entry.product.id);
          else ids = [];
          break;
        case "CUSTOM":
        case "FEATURED":
          // These sections are explicitly curated by an administrator.
          break;
        default:
          // Popularity metrics are not currently part of Product. Until they exist,
          // generic dynamic sections are ordered by recency rather than inventing a rank.
          break;
      }
      if (section.type === "DISCOUNTED") {
        const discounted = await prisma.product.findMany({ where: { ...baseWhere, ...(dynamicWhere ?? {}) }, select: productSelect, orderBy, take: Math.min(section.productLimit * 3, 120) });
        return { id: section.id, title: section.title, description: section.description, type: section.type, campaignId: section.campaignId, products: discounted.filter((product) => product.price !== null && product.originalPrice !== null && product.originalPrice > product.price).slice(0, section.productLimit).map(formatProduct) };
      }
      let products;
      if (section.type === "CUSTOM" || section.type === "FEATURED" || section.type === "CAMPAIGN") {
        products = await prisma.product.findMany({ where: { ...baseWhere, id: { in: ids } }, select: productSelect, orderBy, take: section.productLimit });
        const position = new Map(ids.map((id, index) => [id, index]));
        products.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
      } else {
        products = await prisma.product.findMany({ where: { ...baseWhere, ...(dynamicWhere ?? {}) }, select: productSelect, orderBy, take: section.productLimit });
      }
      return { id: section.id, title: section.title, description: section.description, type: section.type, campaignId: section.campaignId, products: products.map(formatProduct) };
    }));

    return NextResponse.json({ sections: output.filter((section) => section.products.length > 0), campaigns }, { headers: noStore });
  } catch (error) {
    console.error("PUBLIC_HOMEPAGE_SECTIONS_ERROR:", error);
    return NextResponse.json({ sections: [], campaigns: [], error: "Unable to load homepage collections." }, { status: 500, headers: noStore });
  }
}

function formatProduct(product: Prisma.ProductGetPayload<{ select: typeof productSelect }>) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    price: product.price,
    originalPrice: product.originalPrice,
    availability: product.availability,
    imageUrl: product.images[0]?.url ?? product.imageUrl,
    stockQuantity: product.stockQuantity,
    hasShippingMeasurements: product.shippingWeightKg !== null && product.shippingLengthCm !== null && product.shippingWidthCm !== null && product.shippingHeightCm !== null,
    category: product.category?.isActive ? product.category.name : null,
    area: product.business.location?.area ?? null,
    verified: product.business.verification === "VERIFIED",
  };
}
