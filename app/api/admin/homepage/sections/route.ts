import { HomepageSectionType } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const [sections, categories, businesses, campaigns, products] = await Promise.all([
      prisma.homepageSection.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], include: { category: { select: { id: true, name: true } }, business: { select: { id: true, name: true } }, campaign: { select: { id: true, name: true, status: true } }, products: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { productId: true } }, _count: { select: { products: true } } } }),
      prisma.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
      prisma.business.findMany({ where: { status: "ACTIVE", deletedAt: null }, orderBy: { name: "asc" }, take: 300, select: { id: true, name: true } }),
      prisma.campaign.findMany({ orderBy: { startsAt: "desc" }, take: 200, select: { id: true, name: true, status: true } }),
      prisma.product.findMany({ where: { status: "ACTIVE", deletedAt: null, business: { is: { status: "ACTIVE", deletedAt: null } } }, orderBy: { createdAt: "desc" }, take: 500, select: { id: true, name: true, price: true, business: { select: { name: true } } } }),
    ]);
    return reply({ sections, categories, businesses, campaigns, products });
  } catch (error) {
    console.error("ADMIN_HOMEPAGE_SECTIONS_GET_ERROR:", error);
    return reply({ error: "Unable to load homepage sections." }, 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return reply({ error: "Invalid request body." }, 400);
    const value = body as Record<string, unknown>;
    const title = typeof value.title === "string" ? value.title.trim() : "";
    const description = typeof value.description === "string" ? value.description.trim() : "";
    const type = value.type as HomepageSectionType;
    if (!title || title.length > 120) return reply({ error: "Section title is required and must be 120 characters or fewer." }, 400);
    if (!Object.values(HomepageSectionType).includes(type)) return reply({ error: "Choose a valid homepage section type." }, 400);
    const numberOrNull = (v: unknown) => v === null || v === undefined || v === "" ? null : Number(v);
    const minPrice = numberOrNull(value.minPrice), maxPrice = numberOrNull(value.maxPrice);
    if (minPrice !== null && (!Number.isSafeInteger(minPrice) || minPrice < 0)) return reply({ error: "Minimum price must be a non-negative whole number." }, 400);
    if (maxPrice !== null && (!Number.isSafeInteger(maxPrice) || maxPrice < 0)) return reply({ error: "Maximum price must be a non-negative whole number." }, 400);
    if (minPrice !== null && maxPrice !== null && maxPrice < minPrice) return reply({ error: "Maximum price must be greater than or equal to minimum price." }, 400);
    const productLimit = Number(value.productLimit ?? 12);
    const sortOrder = Number(value.sortOrder ?? 0);
    if (!Number.isSafeInteger(productLimit) || productLimit < 1 || productLimit > 48) return reply({ error: "Product limit must be between 1 and 48." }, 400);
    if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) return reply({ error: "Enter a valid section order." }, 400);
    const categoryId = typeof value.categoryId === "string" && value.categoryId ? value.categoryId : null;
    const businessId = typeof value.businessId === "string" && value.businessId ? value.businessId : null;
    const campaignId = typeof value.campaignId === "string" && value.campaignId ? value.campaignId : null;
    if (type === HomepageSectionType.PRICE_BELOW && maxPrice === null) return reply({ error: "Set a maximum price for a below-price section." }, 400);
    if (type === HomepageSectionType.PRICE_RANGE && minPrice === null && maxPrice === null) return reply({ error: "Set at least one price boundary for a price-range section." }, 400);
    if (type === HomepageSectionType.CATEGORY && !categoryId) return reply({ error: "Choose a category for this section." }, 400);
    if (type === HomepageSectionType.SELLER && !businessId) return reply({ error: "Choose a seller for this section." }, 400);
    if (type === HomepageSectionType.CAMPAIGN && !campaignId && !(Array.isArray(value.productIds) && value.productIds.length)) return reply({ error: "Choose a campaign or select products for this section." }, 400);
    if (categoryId) {
      const category = await prisma.category.findFirst({ where: { id: categoryId, isActive: true }, select: { id: true } });
      if (!category) return reply({ error: "Choose an active category." }, 400);
    }
    if (businessId) {
      const business = await prisma.business.findFirst({ where: { id: businessId, status: "ACTIVE", deletedAt: null }, select: { id: true } });
      if (!business) return reply({ error: "Choose an active business." }, 400);
    }
    if (campaignId) {
      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { id: true } });
      if (!campaign) return reply({ error: "Choose a valid campaign." }, 400);
    }
    if ((type === HomepageSectionType.CUSTOM || type === HomepageSectionType.FEATURED) && !(Array.isArray(value.productIds) && value.productIds.length)) return reply({ error: "Select at least one product for this curated section." }, 400);
    const productIds = Array.isArray(value.productIds) ? [...new Set(value.productIds.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
    if (productIds.length > 200) return reply({ error: "A section can contain at most 200 selected products." }, 400);
    if (productIds.length) {
      const count = await prisma.product.count({ where: { id: { in: productIds }, status: "ACTIVE", deletedAt: null, business: { is: { status: "ACTIVE", deletedAt: null } } } });
      if (count !== productIds.length) return reply({ error: "One or more selected products are no longer active." }, 400);
    }
    const parseDate = (v: unknown) => v === null || v === undefined || v === "" ? null : typeof v === "string" && Number.isFinite(new Date(v).getTime()) ? new Date(v) : undefined;
    const startsAt = parseDate(value.startsAt), endsAt = parseDate(value.endsAt);
    if (startsAt === undefined || endsAt === undefined || (startsAt && endsAt && endsAt <= startsAt)) return reply({ error: "Section schedule is invalid." }, 400);
    const section = await prisma.homepageSection.create({
      data: {
        title, description: description || null, type,
        isActive: value.isActive !== false, sortOrder, productLimit,
        minPrice, maxPrice, startsAt, endsAt,
        categoryId,
        businessId,
        campaignId,
        createdById: auth.user.id,
        products: { create: productIds.map((productId, index) => ({ productId, sortOrder: index })) },
      },
      include: { _count: { select: { products: true } } },
    });
    return reply({ section }, 201);
  } catch (error) {
    console.error("ADMIN_HOMEPAGE_SECTION_POST_ERROR:", error);
    return reply({ error: "Unable to create homepage section." }, 500);
  }
}
