import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: noStore });
type Context = { params: Promise<{ packageId: string }> };

export async function PATCH(request: Request, context: Context) {
  const auth = await requireAdmin();
  if (!auth.authorized) return reply({ error: "Forbidden." }, auth.response.status);
  try {
    const { packageId } = await context.params;
    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return reply({ error: "Invalid request body." }, 400);
    const value = body as Record<string, unknown>;
    const data: { name?: string; description?: string | null; slotCount?: number; price?: number; sortOrder?: number; isActive?: boolean } = {};
    if (value.name !== undefined) {
      if (typeof value.name !== "string" || !value.name.trim() || value.name.trim().length > 100) return reply({ error: "Enter a valid package name." }, 400);
      data.name = value.name.trim();
    }
    if (value.description !== undefined) data.description = typeof value.description === "string" && value.description.trim() ? value.description.trim() : null;
    if (value.slotCount !== undefined) {
      const count = Number(value.slotCount);
      if (!Number.isSafeInteger(count) || count < 1 || count > 10000) return reply({ error: "Enter a valid slot quantity." }, 400);
      data.slotCount = count;
    }
    if (value.price !== undefined) {
      const price = Number(value.price);
      if (!Number.isSafeInteger(price) || price < 1 || price > 1000000000) return reply({ error: "Enter a valid price in whole naira." }, 400);
      data.price = price;
    }
    if (value.sortOrder !== undefined) {
      const order = Number(value.sortOrder);
      if (!Number.isSafeInteger(order) || order < 0) return reply({ error: "Enter a valid display order." }, 400);
      data.sortOrder = order;
    }
    if (value.isActive !== undefined) {
      if (typeof value.isActive !== "boolean") return reply({ error: "Invalid package status." }, 400);
      data.isActive = value.isActive;
    }
    const updated = await prisma.productSlotPackage.update({ where: { id: packageId }, data });
    return reply({ package: updated });
  } catch (error) {
    console.error("ADMIN_PRODUCT_SLOT_PACKAGES_PATCH_ERROR:", error);
    return reply({ error: "Unable to update product slot package." }, 500);
  }
}
