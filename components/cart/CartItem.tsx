"use client";

import Link from "next/link";
import { LoaderCircle, Minus, Package, Plus, Trash2 } from "lucide-react";
import { productPath } from "@/lib/seo";

export type CartItemData = {
  id: string;
  productId: string;
  name: string;
  description: string | null;
  unitPrice: number | null;
  originalPrice: number | null;
  quantity: number;
  lineTotal: number | null;
  availability: string;
  stockQuantity: number | null;
  imageUrl: string | null;
  business: {
    id: string;
    name: string;
    status: string;
    deletedAt: string | null;
  };
  purchasable: boolean;
  unavailableReason: string | null;
};

type CartItemProps = {
  item: CartItemData;
  busy: boolean;
  quantityPending?: boolean;
  onQuantityChange: (itemId: string, quantity: number) => void;
  onRemove: (itemId: string) => void;
};

function formatNaira(amount: number | null): string {
  if (amount === null) return "Price unavailable";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function CartItem({
  item,
  busy,
  quantityPending = false,
  onQuantityChange,
  onRemove,
}: CartItemProps) {
  const maxQuantity = item.stockQuantity === null ? 50 : Math.min(50, item.stockQuantity);
  const canReduceQuantity = item.purchasable || item.unavailableReason?.toLowerCase().includes("stock") === true;
  const hasDiscount = item.unitPrice !== null
    && item.unitPrice > 0
    && item.originalPrice !== null
    && Number.isSafeInteger(item.originalPrice)
    && item.originalPrice > item.unitPrice;

  return (
    <article className="rm2-line" data-busy={busy || undefined}>
      <Link href={productPath(item.productId, item.name)} className="rm2-line-img" aria-label={`View ${item.name}`}>
        {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" decoding="async" /> : <Package aria-hidden="true" />}
      </Link>

      <div className="rm2-line-body">
        <div className="flex items-start gap-2">
          <Link href={productPath(item.productId, item.name)} className="rm2-line-title min-w-0 flex-1">
            {item.name}
          </Link>
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            disabled={busy || quantityPending}
            aria-label={`Remove ${item.name} from cart`}
            className="rm2-line-remove -mr-1 -mt-1"
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
          </button>
        </div>

        <div className="rm2-line-price">
          <strong>{formatNaira(item.unitPrice)}</strong>
          {hasDiscount && <del>{formatNaira(item.originalPrice)}</del>}
          {item.stockQuantity !== null && item.stockQuantity > 0 && item.stockQuantity <= 5 && item.purchasable && (
            <span className="text-[12px] font-semibold text-[#b54708]">Only {item.stockQuantity} left</span>
          )}
        </div>

        <div className="rm2-line-foot">
          <div className="flex items-center gap-2">
            <div className="rm2-qty rm2-qty--sm" role="group" aria-label={`Quantity of ${item.name}`}>
              <button
                type="button"
                onClick={() => onQuantityChange(item.id, item.quantity - 1)}
                disabled={busy || item.quantity <= 1 || !canReduceQuantity}
                aria-label={`Decrease quantity of ${item.name}`}
              >
                <Minus />
              </button>
              <output aria-live="polite">{item.quantity}</output>
              <button
                type="button"
                onClick={() => onQuantityChange(item.id, item.quantity + 1)}
                disabled={busy || !item.purchasable || item.quantity >= maxQuantity}
                aria-label={`Increase quantity of ${item.name}`}
              >
                <Plus />
              </button>
            </div>
            {quantityPending && (
              <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--rm2-orange-700)]" role="status">
                <LoaderCircle className="h-3 w-3 animate-spin" /> Saving
              </span>
            )}
          </div>
          <p className="rm2-line-total">
            {item.quantity > 1 && <span className="mr-1">{item.quantity} ×</span>}
            <strong>{formatNaira(item.lineTotal)}</strong>
          </p>
        </div>

        {!item.purchasable && (
          <p role="alert" className="rm2-line-warn">
            {item.unavailableReason ?? "This product cannot currently be purchased."}
          </p>
        )}
      </div>
    </article>
  );
}
