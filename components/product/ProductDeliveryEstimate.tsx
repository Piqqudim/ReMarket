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
    <section aria-labelledby="product-delivery-heading" className="rm2-panel rm2-panel--pad">
      <div className="rm2-step-head">
        <span className="rm2-step-num" aria-hidden="true"><Truck /></span>
        <div className="min-w-0">
          <h2 id="product-delivery-heading" className="rm2-step-title">Delivery</h2>
          <p className="text-[12.5px] text-[var(--rm2-muted)]">
            {canRequestQuote ? "Real courier prices for your address, shown before you pay." : "Delivery estimate not available yet"}
          </p>
        </div>
      </div>

      {canRequestQuote ? (
        <ul className="rm2-assure mt-4" role="list">
          <li>
            <MapPin aria-hidden="true" />
            <span><strong>Fee calculated from your address</strong>Enter your address at checkout to compare couriers.</span>
          </li>
          <li>
            <Clock3 aria-hidden="true" />
            <span><strong>Arrival estimate from the courier</strong>Each courier shows its own delivery time.</span>
          </li>
          <li>
            <ShieldCheck aria-hidden="true" />
            <span><strong>No surprises</strong>Items from different sellers may ship as separate parcels, each with its own fee.</span>
          </li>
        </ul>
      ) : (
        <p role="status" className="mt-3 text-[13px] leading-relaxed text-[var(--rm2-muted)]">
          {!hasShippingMeasurements
            ? "The seller needs to add the package weight and size before courier rates can be requested."
            : "This product isn't ready for online checkout yet. Delivery options appear once it is."}
        </p>
      )}
    </section>
  );
}
