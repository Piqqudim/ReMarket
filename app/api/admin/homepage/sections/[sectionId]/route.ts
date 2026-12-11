import { HomepageSectionType } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
type Context = { params: Promise<{ sectionId: string }> };

export async function PATCH(request: Request, context: Context) {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const { sectionId } = await context.params;
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return reply({ error: "Invalid request body." }, 400);
    const value = body as Record<string, unknown>;
    const current = await prisma.homepageSection.findUnique({ where: { id: sectionId }, select: { id: true, type: true, minPrice: true, maxPrice: true, categoryId: true, businessId: true, campaignId: true, startsAt: true, endsAt: true } });
    if (!current) return reply({ error: "Homepage section not found." }, 404);
    const data: Record<string, unknown> = {};
    if (value.title !== undefined) {
      if (typeof value.title !== "string" || !value.title.trim() || value.title.trim().length > 120) return reply({ error: "Enter a valid section title." }, 400);
      data.title = value.title.trim();
    }
    if (value.description !== undefined) data.description = typeof value.description === "string" && value.description.trim() ? value.description.trim() : null;
    if (value.type !== undefined) {
      if (!Object.values(HomepageSectionType).includes(value.type as HomepageSectionType)) return reply({ error: "Choose a valid section type." }, 400);
      data.type = value.type;
    }
    if (value.isActive !== undefined) {
      if (typeof value.isActive !== "boolean") return reply({ error: "Invalid section status." }, 400);
      data.isActive = value.isActive;
    }
    for (const field of ["sortOrder", "productLimit", "minPrice", "maxPrice"] as const) {
      if (value[field] === undefined) continue;
      const v = value[field] === null || value[field] === "" ? null : Number(value[field]);
      if (field === "minPrice" || field === "maxPrice") {
        if (v !== null && (!Number.isSafeInteger(v) || v < 0)) return reply({ error: `${field} must be a non-negative whole number.` }, 400);
      } else if (v === null || !Number.isSafeInteger(v) || v < (field === "productLimit" ? 1 : 0) || v > (field === "productLimit" ? 48 : 100000)) return reply({ error: `Invalid ${field}.` }, 400);
      data[field] = v;
    }
    const finalType = (data.type as HomepageSectionType | undefined) ?? current.type;
    const finalMin = (data.minPrice as number | null | undefined) ?? (value.minPrice === null || value.minPrice === "" ? null : current.minPrice);
    const finalMax = (data.maxPrice as number | null | undefined) ?? (value.maxPrice === null || value.maxPrice === "" ? null : current.maxPrice);
    const finalCategory = value.categoryId === undefined ? current.categoryId : (typeof value.categoryId === "string" && value.categoryId ? value.categoryId : null);
    const finalBusiness = value.businessId === undefined ? current.businessId : (typeof value.businessId === "string" && value.businessId ? value.businessId : null);
    const finalCampaign = value.campaignId === undefined ? current.campaignId : (typeof value.campaignId === "string" && value.campaignId ? value.campaignId : null);
    if (finalMin !== null && finalMax !== null && finalMax < finalMin) return reply({ error: "Maximum price must be greater than or equal to minimum price." }, 400);
    if (finalType === HomepageSectionType.PRICE_BELOW && finalMax === null) return reply({ error: "Set a maximum price for a below-price section." }, 400);
    if (finalType === HomepageSectionType.PRICE_RANGE && finalMin === null && finalMax === null) return reply({ error: "Set at least one price boundary for a price-range section." }, 400);
    if (finalType === HomepageSectionType.CATEGORY && !finalCategory) return reply({ error: "Choose a category for this section." }, 400);
    if (finalType === HomepageSectionType.SELLER && !finalBusiness) return reply({ error: "Choose a seller for this section." }, 400);
    if (finalType === HomepageSectionType.CAMPAIGN && !finalCampaign && value.productIds !== undefined && (!Array.isArray(value.productIds) || value.productIds.length === 0)) return reply({ error: "Choose a campaign or select products for this section." }, 400);
    if (value.categoryId !== undefined && finalCategory) {
      const category = await prisma.category.findFirst({ where: { id: finalCategory, isActive: true }, select: { id: true } });
      if (!category) return reply({ error: "Choose an active category." }, 400);
    }
    if (value.businessId !== undefined && finalBusiness) {
      const business = await prisma.business.findFirst({ where: { id: finalBusiness, status: "ACTIVE", deletedAt: null }, select: { id: true } });
      if (!business) return reply({ error: "Choose an active business." }, 400);
    }
    if (value.campaignId !== undefined && finalCampaign) {
      const campaign = await prisma.campaign.findUnique({ where: { id: finalCampaign }, select: { id: true } });
      if (!campaign) return reply({ error: "Choose a valid campaign." }, 400);
    }
    const dateValue = (v: unknown) => v === null || v === "" ? null : typeof v === "string" && Number.isFinite(new Date(v).getTime()) ? new Date(v) : undefined;
    if (value.startsAt !== undefined) { const d = dateValue(value.startsAt); if (d === undefined) return reply({ error: "Invalid section start time." }, 400); data.startsAt = d; }
    if (value.endsAt !== undefined) { const d = dateValue(value.endsAt); if (d === undefined) return reply({ error: "Invalid section end time." }, 400); data.endsAt = d; }
    const finalStartsAt = value.startsAt === undefined ? current.startsAt : (data.startsAt as Date | null);
    const finalEndsAt = value.endsAt === undefined ? current.endsAt : (data.endsAt as Date | null);
    if (finalStartsAt && finalEndsAt && finalEndsAt <= finalStartsAt) return reply({ error: "Section end time must be after its start time." }, 400);
    for (const field of ["categoryId", "businessId", "campaignId"] as const) if (value[field] !== undefined) data[field] = typeof value[field] === "string" && value[field] ? value[field] : null;
    if (value.productIds !== undefined) {
      if (!Array.isArray(value.productIds)) return reply({ error: "Selected products must be a list." }, 400);
      const productIds = [...new Set(value.productIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
      if (productIds.length > 200) return reply({ error: "A section can contain at most 200 selected products." }, 400);
      if (productIds.length) {
        const count = await prisma.product.count({ where: { id: { in: productIds }, status: "ACTIVE", deletedAt: null, business: { is: { status: "ACTIVE", deletedAt: null } } } });
        if (count !== productIds.length) return reply({ error: "One or more selected products are no longer active." }, 400);
      }
      data.products = { deleteMany: {}, create: productIds.map((productId, index) => ({ productId, sortOrder: index })) };
    }
    const section = await prisma.homepageSection.update({ where: { id: sectionId }, data: data as never, include: { _count: { select: { products: true } } } });
    return reply({ section });
  } catch (error) {
    console.error("ADMIN_HOMEPAGE_SECTION_PATCH_ERROR:", error);
    return reply({ error: "Unable to update homepage section." }, 500);
  }
}
