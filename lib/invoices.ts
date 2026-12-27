import { InvoiceEmailStatus, InvoiceStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendNotificationEmail } from "@/lib/email-notifications";

function jsonObject(value: unknown): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;
}

function safeString(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function invoiceNumberFor(orderCode: string): string {
  const normalized = orderCode.toUpperCase().replace(/[^A-Z0-9-]/g, "-").slice(0, 70);
  return `RM-INV-${normalized}`;
}

function sellerDocumentNumberFor(sellerOrderCode: string): string {
  const normalized = sellerOrderCode.toUpperCase().replace(/[^A-Z0-9-]/g, "-").slice(0, 65);
  return `RM-SALES-${normalized}`;
}

/**
 * Creates an immutable buyer invoice and seller-specific sales documents for a
 * fully verified, paid order. This is deliberately idempotent: retrying the
 * payment callback cannot create a second invoice or seller document.
 */
export async function ensureInvoiceForPaidOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      buyer: { select: { id: true, name: true, email: true } },
      payments: {
        where: { status: "SUCCESS" },
        orderBy: { paidAt: "asc" },
        select: {
          id: true,
          amount: true,
          currency: true,
          provider: true,
          providerReference: true,
          method: true,
          paidAt: true,
          metadata: true,
        },
      },
      sellerOrders: {
        include: {
          seller: { select: { id: true, name: true, email: true } },
          business: {
            select: {
              id: true,
              name: true,
              phone: true,
              location: { select: { area: true, address: true, street: true } },
            },
          },
          items: {
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              productId: true,
              productName: true,
              productImageUrl: true,
              unitPrice: true,
              originalUnitPrice: true,
              discountTotal: true,
              quantity: true,
              lineTotal: true,
            },
          },
          settlement: {
            select: {
              grossSalesAmount: true,
              commissionRateBps: true,
              commissionAmount: true,
              adjustmentAmount: true,
              netPayoutAmount: true,
              status: true,
              paidAt: true,
            },
          },
        },
      },
    },
  });

  if (!order || !order.paidAt || order.status === "PENDING_PAYMENT" || order.payments.length === 0) {
    return null;
  }

  const needsManualReview = order.payments.some((payment) => {
    const metadata = payment.metadata;
    return typeof metadata === "object" && metadata !== null && !Array.isArray(metadata) &&
      "requiresManualReview" in metadata && metadata.requiresManualReview === true;
  });
  if (needsManualReview) return null;

  const amountPaid = order.payments.reduce((total, payment) => total + payment.amount, 0);
  if (!Number.isSafeInteger(amountPaid) || amountPaid < order.totalAmount) return null;

  const issuedAt = order.paidAt;
  const issuer = {
    brand: "ReMarket",
    legalName: safeString(process.env.REMARKET_LEGAL_NAME) || null,
    address: safeString(process.env.REMARKET_BUSINESS_ADDRESS) || null,
    email: safeString(process.env.REMARKET_BILLING_EMAIL) || null,
    phone: safeString(process.env.REMARKET_BILLING_PHONE) || null,
    registrationNumber: safeString(process.env.REMARKET_REGISTRATION_NUMBER) || null,
    taxIdentificationNumber: safeString(process.env.REMARKET_TAX_ID) || null,
  };

  const items = order.sellerOrders.flatMap((sellerOrder) => sellerOrder.items.map((item) => ({
    sellerOrderCode: sellerOrder.sellerOrderCode,
    sellerName: sellerOrder.business.name,
    productId: item.productId,
    productName: item.productName,
    productImageUrl: item.productImageUrl,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    originalUnitPrice: item.originalUnitPrice ?? item.unitPrice,
    discountTotal: item.discountTotal,
    lineTotal: item.lineTotal,
  })));

  const snapshot = jsonObject({
    documentType: "BUYER_INVOICE",
    issuer,
    invoiceNumber: invoiceNumberFor(order.orderCode),
    order: {
      id: order.id,
      orderCode: order.orderCode,
      createdAt: order.createdAt.toISOString(),
      paidAt: issuedAt.toISOString(),
      currency: order.currency,
      itemsSubtotal: order.itemsSubtotal,
      deliveryFee: order.deliveryFee,
      couponDiscount: order.discountTotal,
      couponCode: order.couponCode,
      totalAmount: order.totalAmount,
      amountPaid,
      outstandingAmount: Math.max(0, order.totalAmount - amountPaid),
    },
    buyer: {
      id: order.buyer.id,
      name: order.buyer.name,
      email: order.buyer.email,
    },
    delivery: {
      recipient: order.deliveryRecipient,
      phone: order.deliveryPhone,
      address: order.deliveryAddress,
      area: order.deliveryArea,
      lga: order.deliveryLga,
      state: order.deliveryState,
      landmark: order.deliveryLandmark,
      notes: order.deliveryNotes,
    },
    items,
    payments: order.payments.map((payment) => ({
      provider: payment.provider,
      reference: payment.providerReference,
      method: payment.method,
      amount: payment.amount,
      currency: payment.currency,
      paidAt: payment.paidAt?.toISOString() ?? null,
    })),
    notes: "Generated from ReMarket's verified order and payment records. This document preserves the order prices recorded at checkout.",
  });

  const invoice = await prisma.$transaction(async (tx) => {
    const storedInvoice = await tx.invoice.upsert({
      where: { orderId: order.id },
      create: {
        invoiceNumber: invoiceNumberFor(order.orderCode),
        orderId: order.id,
        buyerId: order.buyerId,
        status: InvoiceStatus.PAID,
        currency: order.currency,
        itemsSubtotal: order.itemsSubtotal,
        deliveryFee: order.deliveryFee,
        totalAmount: order.totalAmount,
        amountPaid,
        outstandingAmount: Math.max(0, order.totalAmount - amountPaid),
        snapshot,
        issuedAt,
      },
      // Issued invoice snapshots are immutable. A retry must not rewrite them.
      update: {},
    });

    for (const sellerOrder of order.sellerOrders) {
      const sellerSnapshot = jsonObject({
        documentType: "SELLER_SALES_STATEMENT",
        documentNumber: sellerDocumentNumberFor(sellerOrder.sellerOrderCode),
        orderCode: order.orderCode,
        sellerOrderCode: sellerOrder.sellerOrderCode,
        seller: { id: sellerOrder.seller.id, name: sellerOrder.business.name, email: sellerOrder.seller.email },
        business: {
          id: sellerOrder.business.id,
          name: sellerOrder.business.name,
          phone: sellerOrder.business.phone,
          location: sellerOrder.business.location,
        },
        currency: order.currency,
        grossSalesAmount: sellerOrder.subtotal,
        items: sellerOrder.items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          originalUnitPrice: item.originalUnitPrice ?? item.unitPrice,
          discountTotal: item.discountTotal,
          lineTotal: item.lineTotal,
        })),
        settlement: sellerOrder.settlement ? {
          grossSalesAmount: sellerOrder.settlement.grossSalesAmount,
          commissionRateBps: sellerOrder.settlement.commissionRateBps,
          commissionAmount: sellerOrder.settlement.commissionAmount,
          adjustmentAmount: sellerOrder.settlement.adjustmentAmount,
          netPayoutAmount: sellerOrder.settlement.netPayoutAmount,
          status: sellerOrder.settlement.status,
          paidAt: sellerOrder.settlement.paidAt?.toISOString() ?? null,
        } : null,
        issuedAt: issuedAt.toISOString(),
      });

      await tx.sellerSalesDocument.upsert({
        where: { sellerOrderId: sellerOrder.id },
        create: {
          documentNumber: sellerDocumentNumberFor(sellerOrder.sellerOrderCode),
          sellerOrderId: sellerOrder.id,
          sellerId: sellerOrder.sellerId,
          businessId: sellerOrder.businessId,
          currency: order.currency,
          grossSalesAmount: sellerOrder.subtotal,
          commissionAmount: sellerOrder.settlement?.commissionAmount ?? null,
          netPayoutAmount: sellerOrder.settlement?.netPayoutAmount ?? null,
          snapshot: sellerSnapshot,
          issuedAt,
        },
        update: {},
      });
    }

    return storedInvoice;
  });

  await deliverInvoiceEmail(invoice.id, order.buyer.email, order.orderCode, invoice.invoiceNumber, invoice.totalAmount, invoice.currency);

  // Sellers receive only a link to their own sales record, never the buyer's
  // consolidated invoice or another seller's items.
  const sellerEmails = await Promise.allSettled(order.sellerOrders.map(async (sellerOrder) => {
    const email = safeString(sellerOrder.seller.email).toLowerCase();
    if (!email) return;
    await sendNotificationEmail({
      to: email,
      title: `Sales record available for ${sellerOrder.sellerOrderCode}`,
      message: `A seller-specific sales record for order ${sellerOrder.sellerOrderCode} is available in your ReMarket dashboard.`,
      href: "/seller/sales-documents",
      idempotencyKey: `remarket-sales-document-email-${sellerOrder.id}`,
    });
  }));
  for (const result of sellerEmails) {
    if (result.status === "rejected") console.error("REMARKET_SELLER_SALES_DOCUMENT_EMAIL_ERROR:", result.reason);
  }
  return invoice;
}

async function deliverInvoiceEmail(
  invoiceId: string,
  recipient: string,
  orderCode: string,
  invoiceNumber: string,
  totalAmount: number,
  currency: string,
) {
  const normalizedRecipient = recipient.trim().toLowerCase();
  if (!normalizedRecipient) return;

  const delivery = await prisma.invoiceEmailDelivery.upsert({
    where: { invoiceId_recipient: { invoiceId, recipient: normalizedRecipient } },
    create: { invoiceId, recipient: normalizedRecipient },
    update: {},
  });

  if (delivery.status === InvoiceEmailStatus.SENT) return;
  const staleProcessingBefore = new Date(Date.now() - 10 * 60 * 1000);
  const claimed = await prisma.invoiceEmailDelivery.updateMany({
    where: {
      id: delivery.id,
      OR: [
        { status: { in: [InvoiceEmailStatus.PENDING, InvoiceEmailStatus.FAILED] } },
        { status: InvoiceEmailStatus.PROCESSING, lastAttemptAt: { lt: staleProcessingBefore } },
      ],
    },
    data: {
      status: InvoiceEmailStatus.PROCESSING,
      attemptCount: { increment: 1 },
      lastAttemptAt: new Date(),
      lastError: null,
    },
  });
  if (claimed.count !== 1) return;

  try {
    const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.NEXTAUTH_URL?.trim();
    const invoiceUrl = base ? new URL(`/invoices/${encodeURIComponent(invoiceId)}`, base).toString() : undefined;
    await sendNotificationEmail({
      to: normalizedRecipient,
      title: `Your ReMarket invoice ${invoiceNumber}`,
      message: `Your invoice for order ${orderCode} has been issued. Total: ${currency} ${totalAmount.toLocaleString("en-NG")}. Open your ReMarket account to view or download the invoice.`,
      href: invoiceUrl ? `/invoices/${encodeURIComponent(invoiceId)}` : undefined,
      idempotencyKey: `remarket-invoice-email-${invoiceId}`,
    });
    await prisma.invoiceEmailDelivery.update({
      where: { id: delivery.id },
      data: { status: InvoiceEmailStatus.SENT, sentAt: new Date(), lastError: null },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invoice email could not be delivered.";
    await prisma.invoiceEmailDelivery.update({
      where: { id: delivery.id },
      data: { status: InvoiceEmailStatus.FAILED, lastError: message.slice(0, 1_000) },
    }).catch((updateError) => console.error("INVOICE_EMAIL_STATUS_UPDATE_ERROR:", updateError));
    console.error("REMARKET_INVOICE_EMAIL_ERROR:", { invoiceId, error });
  }
}
