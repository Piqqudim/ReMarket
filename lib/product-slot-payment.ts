import { NotificationPriority, NotificationType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { verifyPaystackTransaction } from "@/lib/paystack";
import { createNotification } from "@/lib/notifications";

/**
 * Verify a ReMarket product-slot charge directly with Paystack and allocate
 * the package once. The signed webhook is only a signal to re-check Paystack;
 * provider verification remains authoritative.
 */
export async function confirmProductSlotPurchase(reference: string) {
  const purchase = await prisma.productSlotPurchase.findUnique({
    where: { providerReference: reference },
    include: { seller: { select: { id: true, email: true } } },
  });
  if (!purchase || purchase.provider !== "PAYSTACK") return { handled: false as const };
  if (purchase.status === "SUCCESS") return { handled: true as const, success: true, status: "SUCCESS", slotsAdded: purchase.slotCount };
  if (purchase.status !== "PENDING") return { handled: true as const, success: false, status: purchase.status, message: purchase.failureReason || "This purchase is no longer pending." };

  const verified = await verifyPaystackTransaction(reference);
  if (verified.reference !== reference) throw new Error("The verified payment reference does not match this purchase.");
  const providerStatus = String(verified.status).toLowerCase();
  if (providerStatus !== "success") {
    const terminal = ["failed", "reversed", "abandoned"].includes(providerStatus);
    if (terminal) await prisma.productSlotPurchase.updateMany({
      where: { id: purchase.id, status: "PENDING" },
      data: { status: "FAILED", failureReason: `Paystack status: ${verified.status}` },
    });
    return { handled: true as const, success: false, status: terminal ? "FAILED" : "PENDING", message: "Paystack has not confirmed this payment yet." };
  }
  if (verified.amount !== purchase.amount * 100 || verified.currency !== purchase.currency) {
    throw new Error("The verified payment amount or currency does not match this slot purchase. No slots were added.");
  }
  const verifiedEmail = verified.customer?.email?.trim().toLowerCase();
  if (verifiedEmail && verifiedEmail !== purchase.seller.email.trim().toLowerCase()) {
    throw new Error("The payment email does not match the seller account. No slots were added.");
  }
  const paidAt = verified.paid_at ? new Date(verified.paid_at) : new Date();
  if (!Number.isFinite(paidAt.getTime())) throw new Error("Paystack returned an invalid payment timestamp.");

  const updated = await prisma.productSlotPurchase.updateMany({
    where: { id: purchase.id, status: "PENDING" },
    data: {
      status: "SUCCESS",
      paidAt,
      providerTransactionId: Number.isSafeInteger(verified.id) ? String(verified.id) : null,
      failureReason: null,
      metadata: {
        packageId: purchase.packageId,
        packageName: purchase.packageName,
        slotCount: purchase.slotCount,
        verifiedAt: new Date().toISOString(),
        paystackChannel: verified.channel ?? null,
      },
    },
  });

  if (updated.count === 1) {
    try {
      await createNotification({
        userId: purchase.sellerId,
        type: NotificationType.PAYMENT_SUCCESS,
        title: "Product slots added",
        message: `${purchase.slotCount} additional product slots have been added to your ReMarket seller account.`,
        priority: NotificationPriority.HIGH,
        dedupeKey: `product-slot-purchase:${purchase.id}:success`,
        data: { purchaseId: purchase.id, href: "/seller/product-slots" },
      });
    } catch (error) {
      console.error("PRODUCT_SLOT_SUCCESS_NOTIFICATION_ERROR:", error);
    }
  } else {
    const latest = await prisma.productSlotPurchase.findUnique({ where: { id: purchase.id }, select: { status: true } });
    if (latest?.status !== "SUCCESS") throw new Error("The purchase changed during verification. Try again.");
  }
  return { handled: true as const, success: true, status: "SUCCESS", slotsAdded: purchase.slotCount };
}
