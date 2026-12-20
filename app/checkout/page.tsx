"use client";

import CouponField, { type AppliedCoupon } from "@/components/checkout/CouponField";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  CreditCard,
  LoaderCircle,
  MapPin,
  Package,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Store,
  Truck,
} from "lucide-react";

import StorefrontShell from "@/components/layout/StorefrontShell";
import AreaAutocomplete, { type AreaSelection } from "@/components/filters/AreaAutocomplete";
import { EmptyState, ErrorState, Notice, PageHeading, StatusPill } from "@/components/storefront/ui";

/* =========================================================
   CONSTANTS
========================================================= */

const MAX_QUANTITY_PER_PRODUCT = 50;
const MAX_ORDER_TOTAL = 2_147_483_647;
const CART_CHANGED_EVENT = "remarket-cart-changed";
const CHECKOUT_IDEMPOTENCY_STORAGE_KEY = "remarket-checkout-idempotency";
const QUOTE_EXPIRY_WARNING_MS = 5 * 60 * 1000;

const noStoreHeaders = {
  Accept: "application/json",
  "Cache-Control": "no-store",
};

/* =========================================================
   TYPES
========================================================= */

type CheckoutCartItem = {
  id: string;
  productId: string;
  businessId: string;
  businessName: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number | null;
  originalPrice: number | null;
  lineTotal: number | null;
  purchasable: boolean;
  unavailableReason: string | null;
};

type CartGroup = {
  businessId: string;
  businessName: string;
  items: CheckoutCartItem[];
};

type DeliveryForm = {
  deliveryRecipient: string;
  deliveryPhone: string;
  deliveryAddress: string;
  deliveryArea: string;
  deliveryLga: string;
  deliveryState: string;
  deliveryLandmark: string;
  deliveryNotes: string;
};

type StoredCheckoutAttempt = {
  key: string;
  fingerprint: string;
};

type CourierRate = {
  courierId: string;
  courierName: string;
  serviceCode: string;
  serviceType: string | null;
  amount: number;
  currency: string;
  eta: string | null;
  pickupEta: string | null;
};

type DeliveryQuotePackage = {
  id: string;
  businessId: string;
  businessName: string;
  parcelNumber: number;
  categoryId: number;
  categoryName: string | null;
  items: Array<{ productId: string; productName: string; quantity: number }>;
  rates: CourierRate[];
  selectedCourierId?: string | null;
  selectedServiceCode?: string | null;
  selectedDeliveryFee?: number | null;
  selectedCourierName?: string | null;
  selectedDeliveryEta?: string | null;
};

type DeliveryQuote = {
  id: string;
  quoteCode: string;
  expiresAt: string;
  itemsSubtotal: number;
  packages: DeliveryQuotePackage[];
};

type QuoteSelection = {
  packageId: string;
  courierId: string;
  serviceCode: string;
};

type CheckoutApiResult = {
  orderId: string;
  orderCode: string;
  authorizationUrl: string | null;
  paymentStatus: string | null;
};

type CartResponse = {
  items: CheckoutCartItem[];
  itemCount: number;
  subtotal: number;
  currency: string;
};

/* =========================================================
   INITIAL STATE
========================================================= */

const initialDeliveryForm: DeliveryForm = {
  deliveryRecipient: "",
  deliveryPhone: "",
  deliveryAddress: "",
  deliveryArea: "",
  deliveryLga: "",
  deliveryState: "",
  deliveryLandmark: "",
  deliveryNotes: "",
};

/* =========================================================
   GENERAL HELPERS
========================================================= */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(value: unknown, fallback: string | null = null): string | null {
  if (typeof value !== "string") return fallback;
  const cleaned = value.trim();
  return cleaned || fallback;
}

function getSafeInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function isNotDeleted(value: unknown): boolean {
  return value === null || value === undefined;
}

function formatNaira(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);
}

function dispatchCartChanged() {
  window.dispatchEvent(new Event(CART_CHANGED_EVENT));
}

function rateKey(rate: CourierRate): string {
  return `${rate.courierId}::${rate.serviceCode}`;
}

function formatEta(value: string | null): string {
  return value || "Delivery estimate provided by courier";
}

function parseApiError(payload: unknown, fallback: string): string {
  if (isRecord(payload) && typeof payload.error === "string") return payload.error;
  if (isRecord(payload) && typeof payload.message === "string") return payload.message;
  return fallback;
}

function createCartFingerprint(items: CheckoutCartItem[]): string {
  const snapshot = items
    .map((item) => ({
      cartItemId: item.id,
      productId: item.productId,
      businessId: item.businessId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    }))
    .sort((a, b) => a.cartItemId.localeCompare(b.cartItemId));
  return JSON.stringify(snapshot);
}

function createCheckoutFingerprint(
  cartFingerprint: string,
  quoteId: string,
  form: DeliveryForm,
): string {
  return JSON.stringify({
    cartFingerprint,
    quoteId,
    deliveryRecipient: form.deliveryRecipient.trim(),
    deliveryPhone: form.deliveryPhone.trim(),
    deliveryAddress: form.deliveryAddress.trim(),
    deliveryArea: form.deliveryArea.trim(),
    deliveryLga: form.deliveryLga.trim(),
    deliveryState: form.deliveryState.trim(),
    deliveryLandmark: form.deliveryLandmark.trim(),
    deliveryNotes: form.deliveryNotes.trim(),
  });
}

/* =========================================================
   CART RESPONSE PARSER
========================================================= */

function getValidOriginalPrice(raw: unknown, unitPrice: number | null): number | null {
  const originalPrice = getSafeInteger(raw);
  if (
    unitPrice === null ||
    unitPrice <= 0 ||
    originalPrice === null ||
    originalPrice <= unitPrice ||
    originalPrice > MAX_ORDER_TOTAL
  ) return null;
  return originalPrice;
}

function parseCheckoutCart(value: unknown): CartResponse | null {
  if (!isRecord(value) || !Array.isArray(value.items)) return null;

  const items: CheckoutCartItem[] = [];

  for (const rawItem of value.items) {
    if (!isRecord(rawItem)) continue;
    const product = isRecord(rawItem.product) ? rawItem.product : null;
    const business = product && isRecord(product.business) ? product.business : null;
    const quantity = getSafeInteger(rawItem.quantity);
    const productId = getString(rawItem.productId) ?? getString(product?.id);

    if (typeof rawItem.id !== "string" || !productId || quantity === null || quantity < 1) continue;

    const businessName = getString(business?.name, "Business unavailable")!;
    const businessId = getString(business?.id, `business:${businessName}`)!;
    const name = getString(product?.name, "Product unavailable")!;
    const unitPrice = getSafeInteger(product?.price);
    const originalPrice = getValidOriginalPrice(product?.originalPrice, unitPrice);

    const stockFieldExists = product !== null && Object.prototype.hasOwnProperty.call(product, "stockQuantity");
    const rawStock = product?.stockQuantity;
    const stock = rawStock === null ? null : getSafeInteger(rawStock);
    const validStock = stockFieldExists && (rawStock === null || (stock !== null && stock >= 0));
    const enoughStock = validStock && (stock === null || (stock !== null && stock >= quantity));

    const productAvailable = Boolean(
      product &&
      product.status === "ACTIVE" &&
      isNotDeleted(product.deletedAt) &&
      product.availability === "AVAILABLE" &&
      business &&
      business.status === "ACTIVE" &&
      isNotDeleted(business.deletedAt),
    );

    const validPrice = unitPrice !== null && unitPrice > 0 && unitPrice <= MAX_ORDER_TOTAL;
    const validQuantity = quantity <= MAX_QUANTITY_PER_PRODUCT;
    const lineTotalCalculated = validPrice && unitPrice !== null ? unitPrice * quantity : null;
    const validLineTotal = lineTotalCalculated !== null &&
      Number.isSafeInteger(lineTotalCalculated) &&
      lineTotalCalculated > 0 &&
      lineTotalCalculated <= MAX_ORDER_TOTAL;

    const apiLineExists = rawItem.lineTotal !== null && rawItem.lineTotal !== undefined;
    const apiLineTotal = getSafeInteger(rawItem.lineTotal);
    const apiLineMatches = !apiLineExists || (apiLineTotal !== null && apiLineTotal === lineTotalCalculated);

    const purchasable = Boolean(
      rawItem.purchasable === true &&
      productAvailable &&
      validPrice &&
      validQuantity &&
      validStock &&
      enoughStock &&
      validLineTotal &&
      apiLineMatches,
    );

    const images = Array.isArray(product?.images) ? product.images : [];
    const firstImage = images.find(isRecord);
    const imageUrl = getString(product?.imageUrl) ?? getString(firstImage?.url) ?? getString(firstImage?.imageUrl);

    let unavailableReason: string | null = null;
    if (!validQuantity) unavailableReason = `You can purchase up to ${MAX_QUANTITY_PER_PRODUCT} units of one product.`;
    else if (!productAvailable) unavailableReason = "This product or its business is no longer available.";
    else if (!validPrice) unavailableReason = "This product does not have a confirmed fixed price.";
    else if (!validStock) unavailableReason = "The stock information for this product is unavailable.";
    else if (!enoughStock) unavailableReason = "The requested quantity exceeds the available stock.";
    else if (!validLineTotal || !apiLineMatches) unavailableReason = "The product price or total has changed. Refresh your cart.";
    else if (!purchasable) unavailableReason = getString(rawItem.unavailableReason, "This product is unavailable for checkout.");

    items.push({
      id: rawItem.id,
      productId,
      businessId,
      businessName,
      name,
      imageUrl,
      quantity,
      unitPrice,
      originalPrice,
      lineTotal: validLineTotal ? lineTotalCalculated : null,
      purchasable,
      unavailableReason,
    });
  }

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce((sum, item) => sum + (item.purchasable ? item.lineTotal ?? 0 : 0), 0);

  return {
    items,
    itemCount,
    subtotal,
    currency: typeof value.currency === "string" ? value.currency : "NGN",
  };
}

/* =========================================================
   DELIVERY QUOTE RESPONSE PARSER
========================================================= */

function parseCourierRate(value: unknown): CourierRate | null {
  if (!isRecord(value)) return null;
  const courierId = getString(value.courierId ?? value.courier_id);
  const serviceCode = getString(value.serviceCode ?? value.service_code);
  const courierName = getString(value.courierName ?? value.courier_name, "Delivery partner")!;
  const rawAmount = value.amount ?? value.total ?? value.rate_card_amount;
  const amount = getSafeInteger(rawAmount);

  if (!courierId || !serviceCode || amount === null || amount < 0 || amount > MAX_ORDER_TOTAL) return null;

  return {
    courierId,
    courierName,
    serviceCode,
    serviceType: getString(value.serviceType ?? value.service_type),
    amount,
    currency: getString(value.currency ?? value.rate_card_currency, "NGN")!,
    eta: getString(value.eta ?? value.delivery_eta ?? value.delivery_eta_time),
    pickupEta: getString(value.pickupEta ?? value.pickup_eta ?? value.pickup_eta_time),
  };
}

function parseDeliveryQuote(value: unknown): DeliveryQuote | null {
  if (!isRecord(value)) return null;
  const rawQuote = isRecord(value.quote) ? value.quote : isRecord(value.data) ? value.data : value;
  const id = getString(rawQuote.id ?? rawQuote.quoteId);
  const expiresAt = getString(rawQuote.expiresAt ?? rawQuote.expires_at);
  const quoteCode = getString(rawQuote.quoteCode ?? rawQuote.quote_code, id ?? "")!;
  const rawPackages = Array.isArray(rawQuote.packages) ? rawQuote.packages : null;
  const itemsSubtotal = getSafeInteger(rawQuote.itemsSubtotal ?? rawQuote.items_subtotal);

  if (!id || !expiresAt || !rawPackages || itemsSubtotal === null) return null;
  if (!Number.isFinite(new Date(expiresAt).getTime())) return null;

  const packages: DeliveryQuotePackage[] = [];
  for (const rawPackage of rawPackages) {
    if (!isRecord(rawPackage)) continue;
    const id = getString(rawPackage.id ?? rawPackage.packageId ?? rawPackage.package_id);
    const businessId = getString(rawPackage.businessId ?? rawPackage.business_id);
    if (!id || !businessId) continue;
    const rawRates = Array.isArray(rawPackage.rates)
      ? rawPackage.rates
      : Array.isArray(rawPackage.availableRates)
        ? rawPackage.availableRates
        : Array.isArray(rawPackage.available_rates)
          ? rawPackage.available_rates
          : [];
    const rates = rawRates.map(parseCourierRate).filter((rate): rate is CourierRate => rate !== null);
    const rawItems = Array.isArray(rawPackage.items) ? rawPackage.items : [];
    const items = rawItems.flatMap((item) => {
      if (!isRecord(item)) return [];
      const productId = getString(item.productId ?? item.product_id);
      const productName = getString(item.productName ?? item.product_name);
      const quantity = getSafeInteger(item.quantity);
      if (!productId || !productName || quantity === null || quantity < 1) return [];
      return [{ productId, productName, quantity }];
    });

    packages.push({
      id,
      businessId,
      businessName: getString(rawPackage.businessName ?? rawPackage.business_name, "Seller")!,
      parcelNumber: getSafeInteger(rawPackage.parcelNumber ?? rawPackage.parcel_number) ?? 1,
      categoryId: getSafeInteger(rawPackage.categoryId ?? rawPackage.category_id) ?? 0,
      categoryName: getString(rawPackage.categoryName ?? rawPackage.category_name),
      items,
      rates,
      selectedCourierId: getString(rawPackage.selectedCourierId ?? rawPackage.selected_courier_id),
      selectedServiceCode: getString(rawPackage.selectedServiceCode ?? rawPackage.selected_service_code),
      selectedDeliveryFee: getSafeInteger(rawPackage.selectedDeliveryFee ?? rawPackage.selected_delivery_fee),
      selectedCourierName: getString(rawPackage.selectedCourierName ?? rawPackage.selected_courier_name),
      selectedDeliveryEta: getString(rawPackage.selectedDeliveryEta ?? rawPackage.selected_delivery_eta),
    });
  }

  if (packages.length === 0) return null;
  return { id, quoteCode, expiresAt, itemsSubtotal, packages };
}

/* =========================================================
   CHECKOUT RESPONSE PARSER
========================================================= */

function parseCheckoutApiResult(value: unknown): CheckoutApiResult | null {
  if (!isRecord(value) || !isRecord(value.order) || typeof value.order.id !== "string" || typeof value.order.orderCode !== "string") {
    return null;
  }
  const payment = isRecord(value.payment) ? value.payment : null;
  return {
    orderId: value.order.id,
    orderCode: value.order.orderCode,
    authorizationUrl: getString(payment?.authorizationUrl),
    paymentStatus: getString(payment?.status),
  };
}

/* =========================================================
   STORE GROUPING
========================================================= */

function groupCartItems(items: CheckoutCartItem[]): CartGroup[] {
  const groups = new Map<string, CartGroup>();
  for (const item of items) {
    if (!groups.has(item.businessId)) {
      groups.set(item.businessId, {
        businessId: item.businessId,
        businessName: item.businessName,
        items: [],
      });
    }
    groups.get(item.businessId)!.items.push(item);
  }
  return Array.from(groups.values());
}

/* =========================================================
   CHECKOUT PROGRESS
========================================================= */

function CheckoutSteps({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Address", "Delivery", "Payment"] as const;

  return (
    <ol className="rm2-steps" aria-label="Checkout progress">
      {steps.map((label, index) => {
        const number = (index + 1) as 1 | 2 | 3;
        const state = number < step ? "done" : number === step ? "active" : "todo";
        return (
          <li key={label} data-state={state} aria-current={state === "active" ? "step" : undefined}>
            <div className="rm2-steps-label">
              <span className="rm2-steps-dot">{state === "done" ? <Check aria-hidden="true" /> : number}</span>
              <span>{label}</span>
            </div>
            <div className="rm2-steps-bar"><span /></div>
          </li>
        );
      })}
    </ol>
  );
}

/* =========================================================
   MAIN CHECKOUT PAGE
========================================================= */

export default function CheckoutPage() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const idempotencyKeyRef = useRef<StoredCheckoutAttempt | null>(null);

  const [items, setItems] = useState<CheckoutCartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const [form, setForm] = useState<DeliveryForm>(initialDeliveryForm);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [quoteCartFingerprint, setQuoteCartFingerprint] = useState<string | null>(null);
  const [selectedRateKeys, setSelectedRateKeys] = useState<Record<string, string>>({});
  const [confirmedQuoteId, setConfirmedQuoteId] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());

  const [quoting, setQuoting] = useState(false);
  const [confirmingRates, setConfirmingRates] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [quoteError, setQuoteError] = useState("");
  const [submitError, setSubmitError] = useState("");

  /* -------------------- Cart calculations -------------------- */

  const itemCount = useMemo(() => items.reduce((sum, item) => sum + item.quantity, 0), [items]);
  const subtotal = useMemo(() => items.reduce((sum, item) => sum + (item.purchasable ? item.lineTotal ?? 0 : 0), 0), [items]);
  const unavailableItems = useMemo(() => items.filter((item) => !item.purchasable), [items]);
  const groups = useMemo(() => groupCartItems(items), [items]);
  const cartFingerprint = useMemo(() => createCartFingerprint(items), [items]);

  const selectedRates = useMemo(() => {
    if (!quote) return [] as Array<{ packageId: string; rate: CourierRate }>;
    return quote.packages.flatMap((pack) => {
      const selectedKey = selectedRateKeys[pack.id];
      const rate = pack.rates.find((candidate) => rateKey(candidate) === selectedKey);
      return rate ? [{ packageId: pack.id, rate }] : [];
    });
  }, [quote, selectedRateKeys]);

  const selectedDeliveryFee = selectedRates.reduce((sum, item) => sum + item.rate.amount, 0);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const couponDiscount = appliedCoupon ? Math.min(appliedCoupon.discount, Math.max(0, subtotal + selectedDeliveryFee - 100)) : 0;
  const displayedTotal = subtotal + selectedDeliveryFee - couponDiscount;
  const quoteExpired = Boolean(quote && new Date(quote.expiresAt).getTime() <= clockNow);
  const quoteMatchesCart = Boolean(quote && quoteCartFingerprint === cartFingerprint);
  const allPackagesSelected = Boolean(quote && quote.packages.length > 0 && selectedRates.length === quote.packages.length);
  const quoteConfirmed = Boolean(quote && quoteMatchesCart && confirmedQuoteId === quote.id && allPackagesSelected && !quoteExpired);
  const quoteAlmostExpired = Boolean(quote && new Date(quote.expiresAt).getTime() - clockNow < QUOTE_EXPIRY_WARNING_MS && !quoteExpired);

  const validCart = items.length > 0 && unavailableItems.length === 0 &&
    items.every((item) => item.lineTotal !== null && Number.isSafeInteger(item.lineTotal) && item.lineTotal > 0) &&
    Number.isSafeInteger(subtotal) && subtotal > 0 && subtotal <= MAX_ORDER_TOTAL;

  const canSubmitPayment = validCart && quoteConfirmed && !quoting && !confirmingRates && !submitting;

  /* -------------------- Checkout key -------------------- */

  const getOrCreateCheckoutKey = useCallback((fingerprint: string): string => {
    if (idempotencyKeyRef.current?.fingerprint === fingerprint) return idempotencyKeyRef.current.key;

    try {
      const saved = window.sessionStorage.getItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (isRecord(parsed) && typeof parsed.key === "string" && /^[A-Za-z0-9._:-]{16,100}$/.test(parsed.key) && parsed.fingerprint === fingerprint) {
          idempotencyKeyRef.current = { key: parsed.key, fingerprint };
          return parsed.key;
        }
      }
    } catch {
      // Storage may be unavailable; use an in-memory key.
    }

    const randomPart = typeof window.crypto?.randomUUID === "function"
      ? window.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const record = { key: `rm-${randomPart}`, fingerprint };
    idempotencyKeyRef.current = record;
    try {
      window.sessionStorage.setItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // The in-memory key still protects retry attempts in this page.
    }
    return record.key;
  }, []);

  /* -------------------- Load cart -------------------- */

  const loadCart = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/cart", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: noStoreHeaders,
        signal,
      });
      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(parseApiError(payload, "Unable to load your cart."));
      const parsed = parseCheckoutCart(payload);
      if (!parsed) throw new Error("We could not read your cart information.");
      if (signal.aborted) return;
      setItems(parsed.items);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (!signal.aborted) {
        console.error("Checkout cart error:", error);
        setLoadError(error instanceof Error ? error.message : "Unable to load your cart.");
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();
    void loadCart(controller.signal);
    return () => controller.abort();
  }, [loadCart, refreshKey]);

  useEffect(() => {
    const refreshCart = () => setRefreshKey((value) => value + 1);
    window.addEventListener(CART_CHANGED_EVENT, refreshCart);
    return () => window.removeEventListener(CART_CHANGED_EVENT, refreshCart);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  /* -------------------- Reset quotes when address changes -------------------- */

  function updateField(field: keyof DeliveryForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setQuote(null);
    setQuoteCartFingerprint(null);
    setSelectedRateKeys({});
    setConfirmedQuoteId(null);
    setQuoteError("");
    setSubmitError("");
    idempotencyKeyRef.current = null;
  }

  function validateDeliveryForm(): boolean {
    if (!formRef.current?.reportValidity()) return false;
    const phoneDigits = form.deliveryPhone.replace(/\D/g, "");
    if (phoneDigits.length < 7 || phoneDigits.length > 15) {
      setQuoteError("Enter a valid delivery phone number.");
      return false;
    }
    if (form.deliveryLga.trim().length < 2) {
      setQuoteError("Enter the delivery Local Government Area (LGA).");
      return false;
    }
    if (form.deliveryState.trim().length < 2) {
      setQuoteError("Enter the delivery state.");
      return false;
    }
    return true;
  }

  /* -------------------- Request Shipbubble delivery rates -------------------- */

  async function handleGetDeliveryRates() {
    if (quoting || !validCart || !validateDeliveryForm()) return;
    setQuoting(true);
    setQuoteError("");
    setSubmitError("");
    setQuote(null);
    setQuoteCartFingerprint(null);
    setSelectedRateKeys({});
    setConfirmedQuoteId(null);

    try {
      const response = await fetch("/api/shipping/quotes", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...noStoreHeaders },
        body: JSON.stringify({
          deliveryRecipient: form.deliveryRecipient.trim(),
          deliveryPhone: form.deliveryPhone.trim(),
          deliveryAddress: form.deliveryAddress.trim(),
          deliveryArea: form.deliveryArea.trim(),
          deliveryLga: form.deliveryLga.trim(),
          deliveryState: form.deliveryState.trim(),
          deliveryLandmark: form.deliveryLandmark.trim() || null,
          deliveryNotes: form.deliveryNotes.trim() || null,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(parseApiError(payload, "We could not retrieve delivery options."));
      const parsed = parseDeliveryQuote(payload);
      if (!parsed) throw new Error("Shipbubble returned an incomplete delivery quote. Please try again.");
      if (parsed.itemsSubtotal !== subtotal) throw new Error("Your cart total changed while delivery was being calculated. Refresh checkout and try again.");
      if (parsed.packages.length < groups.length || parsed.packages.length > items.length) {
        throw new Error("Delivery options were not returned for every seller parcel in your cart.");
      }

      const expectedProducts = new Map(items.map((item) => [item.productId, item]));
      const coveredQuantities = new Map<string, number>();
      const packageIds = new Set<string>();
      for (const pack of parsed.packages) {
        if (!groups.some((group) => group.businessId === pack.businessId) || packageIds.has(pack.id) || pack.items.length === 0) {
          throw new Error("The delivery quote contains an invalid or duplicate parcel. Please request rates again.");
        }
        packageIds.add(pack.id);
        for (const parcelItem of pack.items) {
          const expected = expectedProducts.get(parcelItem.productId);
          if (!expected || expected.businessId !== pack.businessId) {
            throw new Error("The delivery quote does not match the products in your cart. Please request rates again.");
          }
          const total = (coveredQuantities.get(parcelItem.productId) ?? 0) + parcelItem.quantity;
          if (total > expected.quantity) throw new Error("A delivery parcel contains duplicate product quantities. Please request rates again.");
          coveredQuantities.set(parcelItem.productId, total);
        }
      }
      if (items.some((item) => coveredQuantities.get(item.productId) !== item.quantity)) {
        throw new Error("The delivery quote does not cover every product quantity in your cart. Please request rates again.");
      }
      if (parsed.packages.some((pack) => pack.rates.length === 0)) {
        const noRate = parsed.packages.find((pack) => pack.rates.length === 0);
        throw new Error(`No delivery services are currently available for ${noRate?.businessName ?? "one of your sellers"}. Try another delivery address or contact support.`);
      }
      if (parsed.packages.some((pack) => pack.rates.some((rate) => rate.currency.toUpperCase() !== "NGN"))) {
        throw new Error("A delivery option was returned in an unsupported currency. Please contact support.");
      }

      // The buyer must actively choose one courier for every seller parcel.
      setQuote(parsed);
      setQuoteCartFingerprint(cartFingerprint);
      setSelectedRateKeys({});
    } catch (error) {
      console.error("Shipbubble delivery quote error:", error);
      setQuoteError(error instanceof Error ? error.message : "Unable to load delivery options.");
    } finally {
      setQuoting(false);
    }
  }

  /* -------------------- Courier selection -------------------- */

  function selectCourier(packageId: string, selectedKey: string) {
    setSelectedRateKeys((current) => ({ ...current, [packageId]: selectedKey }));
    setConfirmedQuoteId(null);
    setSubmitError("");
  }

  /* -------------------- Persist courier choices -------------------- */

  async function handleConfirmDeliveryOptions() {
    if (!quote || !quoteMatchesCart || !allPackagesSelected || quoteExpired || confirmingRates) return;
    setConfirmingRates(true);
    setQuoteError("");
    setSubmitError("");

    const selections: QuoteSelection[] = quote.packages.flatMap((pack) => {
      const selectedKey = selectedRateKeys[pack.id];
      const rate = pack.rates.find((candidate) => rateKey(candidate) === selectedKey);
      return rate ? [{ packageId: pack.id, courierId: rate.courierId, serviceCode: rate.serviceCode }] : [];
    });

    try {
      const response = await fetch("/api/shipping/quotes/select", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...noStoreHeaders },
        body: JSON.stringify({ quoteId: quote.id, selections }),
      });
      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(parseApiError(payload, "We could not save your delivery choices."));

      const returnedQuote = parseDeliveryQuote(payload);
      if (!returnedQuote || returnedQuote.id !== quote.id || returnedQuote.packages.length !== quote.packages.length ||
        returnedQuote.packages.some((pack) => !quote.packages.some((original) => original.id === pack.id))) {
        throw new Error("The server could not confirm every selected delivery service. Please request rates again.");
      }
      setConfirmedQuoteId(quote.id);
    } catch (error) {
      console.error("Confirm delivery options error:", error);
      setQuoteError(error instanceof Error ? error.message : "Unable to confirm delivery options.");
    } finally {
      setConfirmingRates(false);
    }
  }

  /* -------------------- Start Paystack checkout -------------------- */

  async function handlePayNow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmitPayment || !quote || !quoteMatchesCart) return;
    if (!validateDeliveryForm()) return;
    if (quoteExpired) {
      setQuoteError("Your delivery quote has expired. Request new delivery rates before paying.");
      setConfirmedQuoteId(null);
      return;
    }

    setSubmitting(true);
    setSubmitError("");

    // The coupon is part of the checkout identity: changing it starts a new attempt.
    const fingerprint = createCheckoutFingerprint(cartFingerprint, appliedCoupon ? `${quote.id}|${appliedCoupon.code}` : quote.id, form);
    const idempotencyKey = getOrCreateCheckoutKey(fingerprint);

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...noStoreHeaders,
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          deliveryRecipient: form.deliveryRecipient.trim(),
          deliveryPhone: form.deliveryPhone.trim(),
          deliveryAddress: form.deliveryAddress.trim(),
          deliveryArea: form.deliveryArea.trim(),
          deliveryLga: form.deliveryLga.trim(),
          deliveryState: form.deliveryState.trim(),
          deliveryLandmark: form.deliveryLandmark.trim() || null,
          deliveryNotes: form.deliveryNotes.trim() || null,
          deliveryQuoteId: quote.id,
          couponCode: appliedCoupon?.code ?? null,
        }),
      });

      if (response.status === 401 || response.status === 403) {
        router.replace("/buyer/login");
        return;
      }

      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(parseApiError(payload, "We could not prepare your payment. Please try again."));

      const checkout = parseCheckoutApiResult(payload);
      if (!checkout) throw new Error("We received an unexpected checkout response. Please retry using the same checkout session.");

      if (checkout.authorizationUrl) {
        // Paystack's hosted checkout is the payment collection surface.
        window.location.assign(checkout.authorizationUrl);
        return;
      }

      if (checkout.paymentStatus === "SUCCESS") {
        dispatchCartChanged();
        router.replace(`/orders/${encodeURIComponent(checkout.orderId)}`);
        return;
      }

      throw new Error("Your order was prepared, but Paystack did not return a payment link. Please retry or contact support with your order reference.");
    } catch (error) {
      console.error("Paystack checkout error:", error);
      setSubmitError(error instanceof Error ? error.message : "Unable to start payment. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  /* =====================================================
     SHARED PAGE SHELLS
  ===================================================== */

  function resetQuoteState() {
    setQuote(null);
    setQuoteCartFingerprint(null);
    setSelectedRateKeys({});
    setConfirmedQuoteId(null);
    setQuoteError("");
    setSubmitError("");
    idempotencyKeyRef.current = null;
  }

  if (loading) {
    return (
      <StorefrontShell footer="none" cartDrawer={false}>
        <div className="rm2-narrow mt-6">
          <EmptyState
            icon={<LoaderCircle className="animate-spin" />}
            title="Preparing your checkout"
            body="Checking your products, prices and stock."
          />
        </div>
      </StorefrontShell>
    );
  }

  if (loadError) {
    return (
      <StorefrontShell footer="none" cartDrawer={false}>
        <div className="rm2-narrow mt-6">
          <ErrorState title="Checkout unavailable" message={loadError} onRetry={() => setRefreshKey((value) => value + 1)} />
          <p className="mt-4 text-center"><Link href="/cart" className="rm2-link"><ArrowLeft /> Return to cart</Link></p>
        </div>
      </StorefrontShell>
    );
  }

  if (items.length === 0) {
    return (
      <StorefrontShell footer="none" cartDrawer={false}>
        <div className="rm2-narrow mt-6">
          <EmptyState
            icon={<PackageCheck />}
            title="Your cart is empty"
            body="Add products to your cart before checking out."
            action={<Link href="/shop" className="rm2-btn rm2-btn-primary">Explore products <ArrowRight className="h-4 w-4" /></Link>}
          />
        </div>
      </StorefrontShell>
    );
  }

  /* =====================================================
     MAIN CHECKOUT EXPERIENCE
  ===================================================== */

  const currentStep: 1 | 2 | 3 = !quote ? 1 : !quoteConfirmed ? 2 : 3;
  const req = <span className="rm2-req" aria-hidden="true"> *</span>;

  return (
    <StorefrontShell footer="compact" cartDrawer={false} stickyBar>
      <PageHeading
        crumbs={[{ label: "Home", href: "/" }, { label: "Cart", href: "/cart" }, { label: "Checkout" }]}
        title="Checkout"
        subtitle="Confirm your address, pick delivery for each seller and pay once."
        actions={<Link href="/cart" className="rm2-btn rm2-btn-ghost rm2-btn-sm"><ArrowLeft className="h-4 w-4" />Back to cart</Link>}
      />

      <CheckoutSteps step={currentStep} />

      {unavailableItems.length > 0 && (
        <div className="mb-4">
          <Notice tone="warning">
            <strong>Some products need attention.</strong> Remove or update these before requesting delivery prices:
            <ul className="mt-2 space-y-1">
              {unavailableItems.map((item) => (
                <li key={item.id}><strong>{item.name}</strong> — {item.unavailableReason}</li>
              ))}
            </ul>
            <Link href="/cart" className="mt-2 inline-flex items-center gap-1 font-extrabold underline-offset-2 hover:underline">Update cart <ArrowRight className="h-3.5 w-3.5" /></Link>
          </Notice>
        </div>
      )}

      <div className="rm2-cart-layout">
        <form ref={formRef} onSubmit={handlePayNow} className="rm2-stack min-w-0" noValidate={false}>
          {/* ------------------------------------------------ Step 1 */}
          <section className="rm2-panel rm2-panel--pad" aria-labelledby="checkout-address-heading">
            <div className="rm2-step-head mb-4">
              <span className="rm2-step-num" data-state={currentStep > 1 ? "done" : undefined}>{currentStep > 1 ? <Check /> : <MapPin />}</span>
              <div className="min-w-0">
                <p className="rm2-step-kicker">Step 1</p>
                <h2 id="checkout-address-heading" className="rm2-step-title">Where should we deliver?</h2>
              </div>
            </div>

            <div className="rm2-form-grid rm2-form-grid--2">
              <div className="rm2-field">
                <label htmlFor="deliveryRecipient" className="rm2-label">Recipient full name{req}</label>
                <input id="deliveryRecipient" name="deliveryRecipient" value={form.deliveryRecipient} onChange={(event) => updateField("deliveryRecipient", event.target.value)} placeholder="Who will receive the order" autoComplete="name" minLength={2} maxLength={100} required className="rm2-input" />
              </div>
              <div className="rm2-field">
                <label htmlFor="deliveryPhone" className="rm2-label">Phone number{req}</label>
                <input id="deliveryPhone" name="deliveryPhone" type="tel" inputMode="tel" value={form.deliveryPhone} onChange={(event) => updateField("deliveryPhone", event.target.value)} placeholder="0801 234 5678" autoComplete="tel" maxLength={30} pattern="[+]?[0-9() -]{7,30}" required className="rm2-input" />
              </div>
              <div className="rm2-field rm2-span-2">
                <label htmlFor="deliveryAddress" className="rm2-label">Street address{req}</label>
                <textarea id="deliveryAddress" name="deliveryAddress" value={form.deliveryAddress} onChange={(event) => updateField("deliveryAddress", event.target.value)} placeholder="House number, street, estate or building" autoComplete="street-address" rows={2} minLength={5} maxLength={300} required className="rm2-textarea" style={{ minHeight: 72 }} />
              </div>
              <div className="rm2-field rm2-span-2">
                <label htmlFor="deliveryArea" className="rm2-label">Area / neighbourhood{req}</label>
                <AreaAutocomplete
                  id="deliveryArea"
                  value={form.deliveryArea}
                  onChange={(value) => {
                    setForm((current) => ({ ...current, deliveryArea: value, deliveryLga: "", deliveryState: "" }));
                    resetQuoteState();
                  }}
                  onSelect={(selected: AreaSelection) => {
                    setForm((current) => ({ ...current, deliveryArea: selected.area, deliveryLga: selected.lga, deliveryState: selected.state }));
                    resetQuoteState();
                  }}
                  placeholder="Search your area, e.g. Lekki Phase 1"
                />
                <p className="rm2-hint">Pick a suggestion to fill the LGA and state, or type them below.</p>
              </div>
              <div className="rm2-field">
                <label htmlFor="deliveryLga" className="rm2-label">LGA{req}</label>
                <input id="deliveryLga" name="deliveryLga" value={form.deliveryLga} onChange={(event) => updateField("deliveryLga", event.target.value)} placeholder="e.g. Ikeja" autoComplete="address-level3" minLength={2} maxLength={100} required className="rm2-input" />
              </div>
              <div className="rm2-field">
                <label htmlFor="deliveryState" className="rm2-label">State{req}</label>
                <input id="deliveryState" name="deliveryState" value={form.deliveryState} onChange={(event) => updateField("deliveryState", event.target.value)} placeholder="e.g. Lagos" autoComplete="address-level1" minLength={2} maxLength={100} required className="rm2-input" />
              </div>
              <div className="rm2-field">
                <label htmlFor="deliveryLandmark" className="rm2-label">Nearby landmark <span className="rm2-optional">(optional)</span></label>
                <input id="deliveryLandmark" name="deliveryLandmark" value={form.deliveryLandmark} onChange={(event) => updateField("deliveryLandmark", event.target.value)} placeholder="e.g. Opposite the filling station" maxLength={150} className="rm2-input" />
              </div>
              <div className="rm2-field">
                <label htmlFor="deliveryNotes" className="rm2-label">Delivery notes <span className="rm2-optional">(optional)</span></label>
                <input id="deliveryNotes" name="deliveryNotes" value={form.deliveryNotes} onChange={(event) => updateField("deliveryNotes", event.target.value)} placeholder="Gate code, best time to call…" maxLength={300} className="rm2-input" />
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-[#f8f9fa] p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-[var(--rm2-muted)]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm2-green)]" aria-hidden="true" />
                Shared with the courier only to deliver this order.
              </p>
              <button type="button" onClick={handleGetDeliveryRates} disabled={!validCart || quoting} className="rm2-btn rm2-btn-primary shrink-0">
                {quoting ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Finding couriers…</> : <><Truck className="h-4 w-4" aria-hidden="true" />{quote ? "Update delivery options" : "Get delivery options"}</>}
              </button>
            </div>
          </section>

          {/* ------------------------------------------------ Step 2 */}
          <section className="rm2-panel rm2-panel--pad" aria-labelledby="checkout-delivery-heading">
            <div className="rm2-step-head mb-4">
              <span className="rm2-step-num" data-state={quoteConfirmed ? "done" : undefined}>{quoteConfirmed ? <Check /> : <Truck />}</span>
              <div className="min-w-0 flex-1">
                <p className="rm2-step-kicker">Step 2</p>
                <h2 id="checkout-delivery-heading" className="rm2-step-title">Choose delivery for each seller</h2>
              </div>
              {quote && (
                <button type="button" onClick={handleGetDeliveryRates} disabled={quoting} className="rm2-btn rm2-btn-quiet rm2-btn-sm">
                  <RefreshCw className={`h-4 w-4 ${quoting ? "animate-spin" : ""}`} aria-hidden="true" />Refresh
                </button>
              )}
            </div>

            {!quote ? (
              <div className="rounded-2xl border border-dashed border-[var(--rm2-line-strong)] px-4 py-8 text-center">
                <Package className="mx-auto h-7 w-7 text-[var(--rm2-orange)]" aria-hidden="true" />
                <p className="mt-2 text-[14px] font-bold text-[var(--rm2-ink)]">No delivery prices yet</p>
                <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-relaxed text-[var(--rm2-muted)]">Fill in your address above and tap “Get delivery options” to compare couriers.</p>
              </div>
            ) : (
              <div className="rm2-stack">
                {quote.packages.map((pack, index) => {
                  const group = groups.find((item) => item.businessId === pack.businessId);
                  const selectedKey = selectedRateKeys[pack.id] ?? "";
                  return (
                    <fieldset key={pack.id} className="min-w-0 rounded-2xl bg-[#fafafa] p-3 sm:p-4">
                      <legend className="sr-only">Delivery for {group?.businessName ?? pack.businessName}</legend>
                      <div className="mb-3 flex items-center gap-2.5">
                        <span className="rm2-store-icon"><Store aria-hidden="true" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-extrabold text-[var(--rm2-ink)]">{group?.businessName ?? pack.businessName}</p>
                          <p className="truncate text-[12px] text-[var(--rm2-muted)]">
                            Parcel {pack.parcelNumber || index + 1} · {pack.items.map((item) => `${item.productName} × ${item.quantity}`).join(", ")}
                          </p>
                        </div>
                      </div>
                      <div className="rm2-rate-grid">
                        {pack.rates.map((rate) => {
                          const key = rateKey(rate);
                          const selected = selectedKey === key;
                          return (
                            <label key={key} className="rm2-rate">
                              <input type="radio" name={`courier-${pack.id}`} value={key} checked={selected} onChange={() => selectCourier(pack.id, key)} />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-start justify-between gap-2">
                                  <span className="text-[13.5px] font-bold text-[var(--rm2-ink)]">{rate.courierName}</span>
                                  <span className="text-[14.5px] font-extrabold tabular-nums text-[var(--rm2-ink)]">{formatNaira(rate.amount)}</span>
                                </span>
                                {rate.serviceType && <span className="mt-0.5 block text-[12px] text-[var(--rm2-muted)]">{rate.serviceType}</span>}
                                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--rm2-muted)]">
                                  <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />{formatEta(rate.eta)}</span>
                                  {rate.pickupEta && <span>Pickup: {rate.pickupEta}</span>}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  );
                })}

                {!quoteMatchesCart && <Notice tone="warning">Your cart changed since these rates were calculated. Refresh delivery options to continue.</Notice>}
                {quoteAlmostExpired && <Notice tone="warning">These delivery rates expire soon. Confirm and pay now, or refresh them.</Notice>}
                {quoteExpired && <Notice tone="error">These delivery rates have expired. Refresh them to continue.</Notice>}

                <div className="flex flex-col gap-3 rounded-2xl bg-[#f8f9fa] p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-[12px] font-semibold text-[var(--rm2-muted)]">Delivery total</p>
                    <p className="text-[20px] font-extrabold tabular-nums text-[var(--rm2-ink)]">{formatNaira(selectedDeliveryFee)}</p>
                  </div>
                  <button type="button" onClick={handleConfirmDeliveryOptions} disabled={!quoteMatchesCart || !allPackagesSelected || quoteExpired || confirmingRates} className={`rm2-btn ${quoteConfirmed ? "rm2-btn-green" : "rm2-btn-dark"}`}>
                    {confirmingRates ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Saving…</> : quoteConfirmed ? <><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Delivery confirmed</> : <>{allPackagesSelected ? "Confirm delivery" : `Pick ${quote.packages.length - selectedRates.length} more`}<ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* ------------------------------------------------ Step 3 */}
          <section className="rm2-secure" aria-labelledby="checkout-pay-heading">
            <span className="rm2-step-num" data-state="done"><ShieldCheck /></span>
            <div className="min-w-0">
              <p className="rm2-step-kicker">Step 3</p>
              <h2 id="checkout-pay-heading" className="rm2-step-title">Pay securely with Paystack</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--rm2-muted)]">One payment covers every product and delivery. ReMarket confirms it with Paystack before your order is processed.</p>
              <div className="rm2-paymethods"><span>Card</span><span>Bank transfer</span><span>USSD</span></div>
            </div>
          </section>

          {quoteError && <Notice tone="error">{quoteError}</Notice>}
          {submitError && <Notice tone="error">{submitError}</Notice>}
        </form>

        {/* ------------------------------------------------ Summary */}
        <aside className="rm2-cart-aside">
          <section className="rm2-panel" aria-labelledby="checkout-summary-heading">
            <header className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
              <h2 id="checkout-summary-heading" className="rm2-panel-title">Order summary</h2>
              <StatusPill tone="brand">{itemCount} {itemCount === 1 ? "item" : "items"}</StatusPill>
            </header>

            <div className="max-h-[340px] overflow-y-auto px-4 pt-2 sm:px-5">
              {groups.map((group) => (
                <div key={group.businessId} className="py-2">
                  <p className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--rm2-muted)]"><Store className="h-3.5 w-3.5" aria-hidden="true" />{group.businessName}</p>
                  {group.items.map((item) => (
                    <div key={item.id} className="rm2-mini-line">
                      <span className="rm2-mini-img">
                        {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" /> : <Package aria-hidden="true" />}
                        <span className="rm2-mini-qty">{item.quantity}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--rm2-ink)]">{item.name}</span>
                        <span className="text-[12px] text-[var(--rm2-muted)]">{item.unitPrice !== null ? `${formatNaira(item.unitPrice)} each` : "Price unavailable"}</span>
                      </span>
                      <span className="text-[13.5px] font-bold tabular-nums text-[var(--rm2-ink)]">{item.lineTotal !== null ? formatNaira(item.lineTotal) : "—"}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="border-t border-[var(--rm2-line)] p-4 sm:p-5">
              <div className="rm2-summary-row"><span>Products</span><strong>{formatNaira(subtotal)}</strong></div>
              <div className="rm2-summary-row"><span>Delivery</span><strong>{quote && allPackagesSelected ? formatNaira(selectedDeliveryFee) : "—"}</strong></div>
              {couponDiscount > 0 && (
                <div className="rm2-summary-row text-[var(--rm2-green)]"><span>Discount ({appliedCoupon?.code})</span><strong>-{formatNaira(couponDiscount)}</strong></div>
              )}
              <div className="my-2">
                <CouponField applied={appliedCoupon} deliveryFee={selectedDeliveryFee} disabled={submitting} onApply={setAppliedCoupon} />
              </div>
              <div className="rm2-summary-total">
                <span>Total to pay</span>
                <strong>{formatNaira(quote && allPackagesSelected ? displayedTotal : subtotal - couponDiscount)}</strong>
              </div>
              <p className={`mt-2 text-[12.5px] leading-relaxed ${quoteConfirmed ? "text-[var(--rm2-green)]" : "text-[var(--rm2-muted)]"}`}>
                {quoteConfirmed
                  ? "Delivery confirmed. This exact amount goes to Paystack."
                  : quote
                    ? "Confirm each seller’s delivery to finalise your total."
                    : "Delivery isn’t included yet. Get delivery options to see your final total."}
              </p>

              <button type="button" onClick={() => formRef.current?.requestSubmit()} disabled={!canSubmitPayment} className="rm2-btn rm2-btn-primary rm2-btn-lg rm2-btn-block mt-4">
                {submitting ? <><LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />Connecting to Paystack…</> : <><CreditCard className="h-4 w-4" aria-hidden="true" />Pay {formatNaira(quoteConfirmed ? displayedTotal : subtotal)}</>}
              </button>
              {!validCart && <p className="mt-2 text-center text-[12px] text-[#b42318]">Resolve unavailable products before checkout.</p>}
              {validCart && !quoteConfirmed && <p className="mt-2 text-center text-[12px] text-[var(--rm2-muted)]">{quote ? "Confirm delivery to enable payment." : "Get delivery options to continue."}</p>}
              <p className="mt-3 flex items-start gap-2 text-[11.5px] leading-relaxed text-[var(--rm2-muted)]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--rm2-green)]" aria-hidden="true" />
                Paid on Paystack. ReMarket never sees or stores your card PIN or full card details.
              </p>
            </div>
          </section>
        </aside>
      </div>

      {/* Mobile pay bar (the tab bar is hidden on checkout, so it sits flush at the bottom) */}
      <div className="rm2-checkoutbar" data-bottom="flush" role="region" aria-label="Payment">
        <div className="rm2-checkoutbar-total">
          <p>{quoteConfirmed ? "Total to pay" : currentStep === 1 ? "Products · add address next" : "Products · confirm delivery"}</p>
          <strong>{formatNaira(quoteConfirmed ? displayedTotal : subtotal)}</strong>
        </div>
        <button type="button" onClick={() => formRef.current?.requestSubmit()} disabled={!canSubmitPayment} className="rm2-btn rm2-btn-primary">
          {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CreditCard className="h-4 w-4" aria-hidden="true" />}
          {submitting ? "Connecting…" : "Pay now"}
        </button>
      </div>
    </StorefrontShell>
  );
}
