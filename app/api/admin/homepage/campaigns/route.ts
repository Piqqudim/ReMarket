import { CampaignStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
const validDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(new Date(value).getTime());

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const [campaigns, products] = await Promise.all([
      prisma.campaign.findMany({ orderBy: [{ startsAt: "desc" }, { createdAt: "desc" }], include: { products: { orderBy: { createdAt: "asc" }, select: { productId: true } }, _count: { select: { products: true, homepageSections: true } }, createdBy: { select: { name: true, email: true } } } }),
      prisma.product.findMany({ where: { status: "ACTIVE", deletedAt: null, business: { is: { status: "ACTIVE", deletedAt: null } } }, orderBy: { createdAt: "desc" }, take: 300, select: { id: true, name: true, price: true, originalPrice: true, business: { select: { name: true } } } }),
    ]);
    const now = new Date();
    const scheduledCampaigns = campaigns.map((campaign) => ({
      ...campaign,
      status: campaign.status === CampaignStatus.DISABLED ? CampaignStatus.DISABLED : !campaign.isPublished ? CampaignStatus.DRAFT : campaign.endsAt <= now ? CampaignStatus.COMPLETED : campaign.startsAt > now ? CampaignStatus.SCHEDULED : CampaignStatus.ACTIVE,
    }));
    return reply({ campaigns: scheduledCampaigns, products });
  } catch (error) {
    console.error("ADMIN_CAMPAIGNS_GET_ERROR:", error);
    return reply({ error: "Unable to load campaigns." }, 500);
  }
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return reply({ error: "Invalid request body." }, 400);
    const value = body as Record<string, unknown>;
    const name = typeof value.name === "string" ? value.name.trim() : "";
    const description = typeof value.description === "string" ? value.description.trim() : "";
    const bannerImageUrl = typeof value.bannerImageUrl === "string" ? value.bannerImageUrl.trim() : "";
    if (!name || name.length > 120) return reply({ error: "Campaign name is required and must be 120 characters or fewer." }, 400);
    const startsAtValue = value.startsAt;
    const endsAtValue = value.endsAt;
    if (!validDate(startsAtValue) || !validDate(endsAtValue)) {
      return reply({ error: "Choose a valid campaign start and end time." }, 400);
    }
    const startsAt = new Date(startsAtValue);
    const endsAt = new Date(endsAtValue);
    if (endsAt.getTime() <= startsAt.getTime()) {
      return reply({ error: "Choose a valid campaign start and end time." }, 400);
    }
    if (bannerImageUrl && (!/^https:\/\//i.test(bannerImageUrl) || bannerImageUrl.length > 2000)) return reply({ error: "Campaign banner must be a secure HTTPS URL." }, 400);
    const productIds = Array.isArray(value.productIds) ? [...new Set(value.productIds.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
    if (productIds.length > 200) return reply({ error: "A campaign can contain at most 200 selected products." }, 400);
    if (productIds.length) {
      const count = await prisma.product.count({ where: { id: { in: productIds }, status: "ACTIVE", deletedAt: null, business: { is: { status: "ACTIVE", deletedAt: null } } } });
      if (count !== productIds.length) return reply({ error: "One or more selected products are no longer active." }, 400);
    }
    const published = value.isPublished === true;
    const campaign = await prisma.campaign.create({
      data: {
        name, description: description || null, bannerImageUrl: bannerImageUrl || null,
        startsAt, endsAt, isPublished: published,
        status: published ? (startsAt.getTime() > Date.now() ? CampaignStatus.SCHEDULED : CampaignStatus.ACTIVE) : CampaignStatus.DRAFT,
        createdById: auth.user.id,
        products: { create: productIds.map((productId) => ({ productId })) },
      },
      include: { _count: { select: { products: true, homepageSections: true } } },
    });
    return reply({ campaign }, 201);
  } catch (error) {
    console.error("ADMIN_CAMPAIGNS_POST_ERROR:", error);
    return reply({ error: "Unable to create campaign." }, 500);
  }
}
