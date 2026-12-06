import { Clock3, MapPin, ShieldCheck, Truck } from "lucide-react";

type ProductDeliveryEstimateProps = {
  isPurchaseReady: boolean;
  hasShippingMeasurements: boolean;
};

/**
 * Product-page delivery information.
 *
 * ReMarket only receives a real Shipbubble fee and courier ETA at checkout,
 * after a buyer has supplied a complete delivery address and requested rates
 * for the current cart. This component deliberately does not invent a price
 * or delivery date on the product page.
 */
export default function ProductDeliveryEstimate({
  isPurchaseReady,
  hasShippingMeasurements,
}: ProductDeliveryEstimateProps) {
  const canRequestQuote = isPurchaseReady && hasShippingMeasurements;

  return (
    <section
      aria-labelledby="product-delivery-estimate-heading"
      className="overflow-hidden rounded-2xl border border-[var(--rm-border)] bg-white shadow-[var(--rm-shadow-card)]"
    >
      <div className="flex items-start gap-3 border-b border-[var(--rm-border)] px-4 py-4 sm:px-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--rm-coral-soft)] text-[var(--rm-coral-dark)]">
          <Truck className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--rm-coral-dark)]">
            Delivery information
          </p>
          <h2
            id="product-delivery-estimate-heading"
            className="mt-0.5 text-sm font-extrabold text-[var(--rm-ink)] sm:text-base"
          >
            Delivery fee &amp; estimated arrival
          </h2>
          <p className="mt-1 text-xs leading-5 text-[var(--rm-muted)]">
            Get current delivery options for your location before you pay.
          </p>
        </div>
      </div>

      {canRequestQuote ? (
        <div className="p-4 sm:p-5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex min-w-0 items-start gap-2.5 rounded-xl bg-[var(--rm-surface-muted)] p-3">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm-coral-dark)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold text-[var(--rm-muted)]">
                  Delivery fee
                </p>
                <p className="mt-0.5 text-xs font-extrabold text-[var(--rm-ink)]">
                  Calculated from your address
                </p>
              </div>
            </div>

            <div className="flex min-w-0 items-start gap-2.5 rounded-xl bg-[var(--rm-surface-muted)] p-3">
              <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm-coral-dark)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[10px] font-semibold text-[var(--rm-muted)]">
                  Estimated arrival
                </p>
                <p className="mt-0.5 text-xs font-extrabold text-[var(--rm-ink)]">
                  Provided by the selected courier
                </p>
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-[var(--rm-border)] bg-white p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm-green)]" aria-hidden="true" />
            <p className="text-[11px] leading-5 text-[var(--rm-muted)]">
              Add this product to your cart. At checkout, enter your delivery
              address to see available couriers, the actual delivery fee and
              the courier&apos;s estimated delivery time. You will see the quote
              before making payment.
            </p>
          </div>

          <p className="mt-3 text-[10px] leading-5 text-[var(--rm-muted)]">
            Delivery charges and arrival estimates depend on your destination,
            package measurements and available courier services. Products from
            different sellers may have separate delivery charges and arrive in
            separate parcels.
          </p>
        </div>
      ) : (
        <div className="p-4 sm:p-5">
          <div
            role="status"
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3"
          >
            <p className="text-xs font-bold text-[var(--rm-ink)]">
              Delivery estimate is not available yet
            </p>
            <p className="mt-1 text-[11px] leading-5 text-[var(--rm-muted)]">
              {!hasShippingMeasurements
                ? "The seller needs to provide valid package weight and dimensions before courier rates can be requested."
                : "This product is not currently ready for online checkout. Delivery options can be checked once it becomes eligible for purchase."}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
