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
    const [packages, purchases] = await Promise.all([
      prisma.productSlotPackage.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }], include: { _count: { select: { purchases: true } } } }),
      prisma.productSlotPurchase.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, packageName: true, slotCount: true, amount: true, currency: true, status: true, providerReference: true, createdAt: true, paidAt: true, seller: { select: { id: true, name: true, email: true } } } }),
    ]);
    return reply({ packages, purchases });
  } catch (error) {
    console.error("ADMIN_PRODUCT_SLOT_PACKAGES_GET_ERROR:", error);
    return reply({ error: "Unable to load product slot packages." }, 500);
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
    const slotCount = Number(value.slotCount);
    const price = Number(value.price);
    const sortOrder = Number.isSafeInteger(Number(value.sortOrder)) ? Number(value.sortOrder) : 0;
    if (!name || name.length > 100) return reply({ error: "Package name is required and must be 100 characters or fewer." }, 400);
    if (!Number.isSafeInteger(slotCount) || slotCount < 1 || slotCount > 10000) return reply({ error: "Enter a valid slot quantity." }, 400);
    if (!Number.isSafeInteger(price) || price < 1 || price > 1000000000) return reply({ error: "Enter a valid price in whole naira." }, 400);
    const slotPackage = await prisma.productSlotPackage.create({ data: { name, description: description || null, slotCount, price, currency: "NGN", sortOrder, isActive: value.isActive !== false } });
    return reply({ package: slotPackage }, 201);
  } catch (error) {
    console.error("ADMIN_PRODUCT_SLOT_PACKAGES_POST_ERROR:", error);
    return reply({ error: "Unable to create product slot package." }, 500);
  }
}
