import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { NotificationPriority, NotificationType } from "@prisma/client";
import { requireSeller } from "@/lib/seller-auth";
import { prisma } from "@/lib/prisma";
import { initializePaystackTransaction, PaystackError } from "@/lib/paystack";
import { getGrantedProductSlotBonus } from "@/lib/referrals";
import { getPurchasedProductSlotCount, BASE_PRODUCT_SLOT_ALLOWANCE } from "@/lib/product-slots";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };

export async function GET() {
  const auth = await requireSeller();
  if (!auth.authorized) return auth.response;
  const [packages, activeCount, referralBonusSlots, purchasedSlots, purchases] = await Promise.all([
    prisma.productSlotPackage.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { price: "asc" }], select: { id: true, name: true, description: true, slotCount: true, price: true, currency: true } }),
    prisma.product.count({ where: { businessId: auth.business.id, status: "ACTIVE", deletedAt: null } }),
    getGrantedProductSlotBonus(auth.user.id),
    getPurchasedProductSlotCount(auth.user.id),
    prisma.productSlotPurchase.findMany({ where: { sellerId: auth.user.id }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, packageName: true, slotCount: true, amount: true, currency: true, status: true, providerReference: true, paidAt: true, createdAt: true } }),
  ]);
  const maxActiveProducts = BASE_PRODUCT_SLOT_ALLOWANCE + referralBonusSlots + purchasedSlots;
  return NextResponse.json({
    packages,
    capacity: { baseMaxActiveProducts: BASE_PRODUCT_SLOT_ALLOWANCE, referralBonusSlots, purchasedSlots, activeCount, maxActiveProducts, remainingSlots: Math.max(0, maxActiveProducts - activeCount) },
    purchases,
  }, { headers: noStore });
}

export async function POST(request: Request) {
  const auth = await requireSeller();
  if (!auth.authorized) return auth.response;
  const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (idempotencyKey.length < 12 || idempotencyKey.length > 100 || !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)) {
    return NextResponse.json({ error: "A valid payment idempotency key is required." }, { status: 400, headers: noStore });
  }
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400, headers: noStore }); }
  const packageId = typeof body === "object" && body !== null && "packageId" in body && typeof body.packageId === "string" ? body.packageId.trim() : "";
  if (!packageId || packageId.length > 100) return NextResponse.json({ error: "Select a valid product slot package." }, { status: 400, headers: noStore });

  const keyedId = `${auth.user.id}:${idempotencyKey}`;
  const existing = await prisma.productSlotPurchase.findUnique({ where: { idempotencyKey: keyedId } });
  if (existing) {
    if (existing.status === "SUCCESS") return NextResponse.json({ success: true, alreadyPaid: true, message: "These product slots have already been added." }, { headers: noStore });
    if (existing.authorizationUrl && existing.status === "PENDING") return NextResponse.json({ authorizationUrl: existing.authorizationUrl, reference: existing.providerReference }, { headers: noStore });
    if (existing.status === "PENDING") return NextResponse.json({ error: "This purchase is already being initialized. Refresh your slot purchase page." }, { status: 409, headers: noStore });
  }

  const slotPackage = await prisma.productSlotPackage.findFirst({ where: { id: packageId, isActive: true } });
  if (!slotPackage || !Number.isSafeInteger(slotPackage.slotCount) || slotPackage.slotCount < 1 || !Number.isSafeInteger(slotPackage.price) || slotPackage.price < 1) {
    return NextResponse.json({ error: "This package is unavailable or has invalid settings." }, { status: 404, headers: noStore });
  }
  const amountKobo = slotPackage.price * 100;
  if (!Number.isSafeInteger(amountKobo)) return NextResponse.json({ error: "The package price is outside the supported payment range." }, { status: 400, headers: noStore });

  const reference = `rmkt_slots_${randomUUID().replace(/-/g, "")}`;
  const purchase = await prisma.productSlotPurchase.create({
    data: {
      sellerId: auth.user.id,
      packageId: slotPackage.id,
      packageName: slotPackage.name,
      slotCount: slotPackage.slotCount,
      amount: slotPackage.price,
      currency: slotPackage.currency,
      status: "PENDING",
      provider: "PAYSTACK",
      providerReference: reference,
      idempotencyKey: keyedId,
      metadata: { packageId: slotPackage.id, packageName: slotPackage.name, slotCount: slotPackage.slotCount },
    },
  });

  try {
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim();
    if (!baseUrl) throw new Error("Set NEXT_PUBLIC_APP_URL or NEXTAUTH_URL before initializing product slot payments.");
    const callbackUrl = new URL("/seller/product-slots", baseUrl).toString();
    const initialized = await initializePaystackTransaction({
      email: auth.user.email,
      amountKobo,
      reference,
      callbackUrl,
      metadata: { purpose: "REMARKET_PRODUCT_SLOTS", purchaseId: purchase.id, sellerId: auth.user.id, slotCount: slotPackage.slotCount },
    });
    await prisma.productSlotPurchase.update({
      where: { id: purchase.id },
      data: { providerAccessCode: initialized.access_code, authorizationUrl: initialized.authorization_url },
    });
    return NextResponse.json({ authorizationUrl: initialized.authorization_url, reference }, { headers: noStore });
  } catch (error) {
    await prisma.productSlotPurchase.update({ where: { id: purchase.id }, data: { status: "FAILED", failureReason: error instanceof Error ? error.message.slice(0, 500) : "Payment initialization failed." } }).catch((updateError) => console.error("PRODUCT_SLOT_PURCHASE_STATUS_ERROR:", updateError));
    const message = error instanceof PaystackError ? error.message : error instanceof Error ? error.message : "Unable to initialize product slot payment.";
    return NextResponse.json({ error: message }, { status: error instanceof PaystackError ? error.status : 502, headers: noStore });
  }
}
