import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/seller-auth";
import { prisma } from "@/lib/prisma";
import { confirmProductSlotPurchase } from "@/lib/product-slot-payment";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";
const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };

export async function GET(request: Request) {
  const auth = await requireSeller();
  if (!auth.authorized) return auth.response;
  const reference = (new URL(request.url).searchParams.get("reference") ?? "").trim();
  if (!reference || reference.length > 120) return NextResponse.json({ error: "A valid payment reference is required." }, { status: 400, headers: noStore });
  const purchase = await prisma.productSlotPurchase.findUnique({ where: { providerReference: reference }, select: { id: true, sellerId: true } });
  if (!purchase || purchase.sellerId !== auth.user.id) return NextResponse.json({ error: "Product slot payment not found." }, { status: 404, headers: noStore });
  try {
    const result = await confirmProductSlotPurchase(reference);
    if (!result.handled) return NextResponse.json({ error: "Product slot payment not found." }, { status: 404, headers: noStore });
    if (result.success) return NextResponse.json({ success: true, status: result.status, slotsAdded: result.slotsAdded }, { headers: noStore });
    return NextResponse.json({ success: false, status: result.status, message: result.message }, { headers: noStore });
  } catch (error) {
    console.error("PRODUCT_SLOT_PAYMENT_VERIFICATION_ERROR:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to verify this product slot payment right now." }, { status: 502, headers: noStore });
  }
}
