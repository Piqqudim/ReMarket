/**
 * Refund allocation for a SellerOrder excludes the parent order's delivery fee.
 * Delivery is priced at the parent order level and must be reviewed separately.
 */
export function getSellerOrderRefundableAmount(input: {
  subtotal: number;
  sellerFundedDiscount: number;
  platformFundedDiscount: number;
}): number {
  const values = [input.subtotal, input.sellerFundedDiscount, input.platformFundedDiscount];
  if (!values.every((value) => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error("Seller order refund allocation contains invalid monetary values.");
  }
  const amount = input.subtotal - input.sellerFundedDiscount - input.platformFundedDiscount;
  if (amount < 0) {
    throw new Error("Seller order discounts exceed its item subtotal.");
  }
  return amount;
}


/**
 * Determines when Admin may initiate a refund for one SellerOrder.
 * Before dispatch, refunds are allowed only before any shipment is booked.
 * After dispatch or delivery, an active buyer dispute is mandatory. This
 * helper intentionally does not restore inventory or include delivery fees.
 */
export function getSellerOrderRefundEligibility(input: {
  status: string;
  shipmentCount: number;
  disputeStatus: string | null;
}) {
  const preDispatchStatuses = new Set([
    "PENDING_ACCEPTANCE",
    "ACCEPTED",
    "PROCESSING",
    "READY_FOR_DISPATCH",
  ]);
  const dispatchedStatuses = new Set(["DISPATCHED", "DELIVERED"]);
  const openDisputeStatuses = new Set(["OPEN", "SELLER_RESPONDED", "ESCALATED"]);
  const preDispatchRefundEligible =
    preDispatchStatuses.has(input.status) && input.shipmentCount === 0;
  const disputeRefundEligible =
    dispatchedStatuses.has(input.status) &&
    input.disputeStatus !== null &&
    openDisputeStatuses.has(input.disputeStatus);
  return {
    preDispatchRefundEligible,
    disputeRefundEligible,
    canRefund: preDispatchRefundEligible || disputeRefundEligible,
  };
}

export function summarizeSellerOrderRefunds(
  refunds: Array<{ amount: number; status: string }>,
) {
  const valid = refunds.filter((refund) => Number.isSafeInteger(refund.amount) && refund.amount > 0);
  const reservedAmount = valid
    .filter((refund) => refund.status !== "FAILED")
    .reduce((total, refund) => total + refund.amount, 0);
  const processedAmount = valid
    .filter((refund) => refund.status === "PROCESSED")
    .reduce((total, refund) => total + refund.amount, 0);
  const hasOpenRefund = valid.some((refund) =>
    refund.status === "PENDING" || refund.status === "PROCESSING" || refund.status === "NEEDS_ATTENTION",
  );
  return { reservedAmount, processedAmount, hasOpenRefund };
}


/**
 * Returns the part of a parent payment that is not allocated to seller items.
 * In the current checkout model this is primarily the shared delivery amount.
 * It is the maximum parent-scope refund once seller-order allocations are used.
 */
export function getParentOrderUnallocatedAmount(
  paymentAmount: number,
  sellerOrders: Array<{ subtotal: number; sellerFundedDiscount: number; platformFundedDiscount: number }>,
): number {
  if (!Number.isSafeInteger(paymentAmount) || paymentAmount < 0) {
    throw new Error("Parent payment amount is invalid.");
  }
  const sellerAllocation = sellerOrders.reduce((total, sellerOrder) => {
    const allocation = getSellerOrderRefundableAmount(sellerOrder);
    const next = total + allocation;
    if (!Number.isSafeInteger(next)) throw new Error("Seller-order allocation total is invalid.");
    return next;
  }, 0);
  if (sellerAllocation > paymentAmount) {
    throw new Error("Seller-order allocations exceed the parent payment amount.");
  }
  return paymentAmount - sellerAllocation;
}

export function getAvailableParentRefundAmount(input: {
  paymentAmount: number;
  totalReserved: number;
  parentReserved: number;
  parentCapacity: number;
  hasSellerOrderRefunds: boolean;
}): number {
  const values = [input.paymentAmount, input.totalReserved, input.parentReserved, input.parentCapacity];
  if (!values.every((value) => Number.isSafeInteger(value) && value >= 0)) return 0;
  const paymentRemaining = Math.max(0, input.paymentAmount - input.totalReserved);
  if (!input.hasSellerOrderRefunds) return paymentRemaining;
  const parentRemaining = Math.max(0, input.parentCapacity - input.parentReserved);
  return Math.min(paymentRemaining, parentRemaining);
}
