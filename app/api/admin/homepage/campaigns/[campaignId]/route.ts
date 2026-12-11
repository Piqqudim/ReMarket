import { CampaignStatus } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
const validDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(new Date(value).getTime());
type Context = { params: Promise<{ campaignId: string }> };

export async function PATCH(request: Request, context: Context) {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const { campaignId } = await context.params;
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return reply({ error: "Invalid request body." }, 400);
    const value = body as Record<string, unknown>;
    const current = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { startsAt: true, endsAt: true, status: true, isPublished: true } });
    if (!current) return reply({ error: "Campaign not found." }, 404);
    const startsAt = value.startsAt === undefined ? current.startsAt : validDate(value.startsAt) ? new Date(value.startsAt) : null;
    const endsAt = value.endsAt === undefined ? current.endsAt : validDate(value.endsAt) ? new Date(value.endsAt) : null;
    if (!startsAt || !endsAt || endsAt <= startsAt) return reply({ error: "Choose a valid campaign start and end time." }, 400);
    const data: Record<string, unknown> = { startsAt, endsAt };
    if (value.name !== undefined) {
      if (typeof value.name !== "string" || !value.name.trim() || value.name.trim().length > 120) return reply({ error: "Enter a valid campaign name." }, 400);
      data.name = value.name.trim();
    }
    if (value.description !== undefined) data.description = typeof value.description === "string" && value.description.trim() ? value.description.trim() : null;
    if (value.bannerImageUrl !== undefined) {
      const url = typeof value.bannerImageUrl === "string" ? value.bannerImageUrl.trim() : "";
      if (url && (!/^https:\/\//i.test(url) || url.length > 2000)) return reply({ error: "Campaign banner must be a secure HTTPS URL." }, 400);
      data.bannerImageUrl = url || null;
    }
    if (value.isPublished !== undefined) {
      if (typeof value.isPublished !== "boolean") return reply({ error: "Invalid publish setting." }, 400);
      data.isPublished = value.isPublished;
    }
    if (value.status !== undefined) {
      if (!Object.values(CampaignStatus).includes(value.status as CampaignStatus)) return reply({ error: "Invalid campaign status." }, 400);
      data.status = value.status;
    } else {
      const published = typeof value.isPublished === "boolean" ? value.isPublished : current.isPublished;
      const status = !published ? CampaignStatus.DRAFT : endsAt.getTime() <= Date.now() ? CampaignStatus.COMPLETED : startsAt.getTime() > Date.now() ? CampaignStatus.SCHEDULED : CampaignStatus.ACTIVE;
      data.status = status;
    }
    if (value.productIds !== undefined) {
      if (!Array.isArray(value.productIds)) return reply({ error: "Selected products must be a list." }, 400);
      const productIds = [...new Set(value.productIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
      if (productIds.length > 200) return reply({ error: "A campaign can contain at most 200 selected products." }, 400);
      if (productIds.length) {
        const count = await prisma.product.count({ where: { id: { in: productIds }, status: "ACTIVE", deletedAt: null, business: { is: { status: "ACTIVE", deletedAt: null } } } });
        if (count !== productIds.length) return reply({ error: "One or more selected products are no longer active." }, 400);
      }
      data.products = { deleteMany: {}, create: productIds.map((productId) => ({ productId })) };
    }
    const campaign = await prisma.campaign.update({ where: { id: campaignId }, data: data as never, include: { _count: { select: { products: true, homepageSections: true } } } });
    return reply({ campaign });
  } catch (error) {
    console.error("ADMIN_CAMPAIGN_PATCH_ERROR:", error);
    return reply({ error: "Unable to update campaign." }, 500);
  }
}
