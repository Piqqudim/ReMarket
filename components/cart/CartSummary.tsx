"use client";

import Link from "next/link";

import {
  ArrowRight,
  ShoppingBag,
  ShieldCheck,
} from "lucide-react";

type CartSummaryProps = {
  itemCount: number;
  subtotal: number;
  unavailableCount: number;
};

function formatNaira(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function CartSummary({
  itemCount,
  subtotal,
  unavailableCount,
}: CartSummaryProps) {
  const canCheckout =
    itemCount > 0 &&
    unavailableCount === 0 &&
    Number.isSafeInteger(subtotal) &&
    subtotal > 0;

  return (
    <div>
      <div className="rm2-summary-row"><span>Items</span><strong>{itemCount}</strong></div>
      <div className="rm2-summary-row"><span>Subtotal</span><strong>{formatNaira(subtotal)}</strong></div>
      <div className="rm2-summary-row"><span>Delivery</span><span className="font-semibold">Calculated at checkout</span></div>

      <div className="rm2-summary-total">
        <span>Total</span>
        <strong>{formatNaira(subtotal)}</strong>
      </div>
      <p className="mt-1 text-[12px] text-[var(--rm2-muted)]">Before delivery. You&apos;ll confirm the final amount before paying.</p>

      {unavailableCount > 0 && (
        <p role="alert" className="rm2-notice mt-4" data-tone="warning">
          {unavailableCount} {unavailableCount === 1 ? "product isn't" : "products aren't"} ready for checkout. Remove {unavailableCount === 1 ? "it" : "them"} to continue.
        </p>
      )}

      {canCheckout ? (
        <Link href="/checkout" className="rm2-btn rm2-btn-primary rm2-btn-lg rm2-btn-block mt-5">
          Checkout <ArrowRight className="h-4 w-4" />
        </Link>
      ) : (
        <button type="button" disabled className="rm2-btn rm2-btn-ghost rm2-btn-lg rm2-btn-block mt-5">
          <ShoppingBag className="h-4 w-4" />
          {itemCount === 0 ? "Your cart is empty" : unavailableCount > 0 ? "Resolve unavailable products" : "Review your cart"}
        </button>
      )}

      <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-[var(--rm2-muted)]">
        <ShieldCheck className="h-4 w-4 text-[var(--rm2-green)]" /> Secure checkout with Paystack
      </p>
    </div>
  );
}
