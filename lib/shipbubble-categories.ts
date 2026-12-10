/**
 * Shipbubble package categories returned by ReMarket's configured Shipbubble
 * account. These IDs are used only for package classification; courier
 * availability is still determined by the live fetch_rates response.
 */
export const SHIPBUBBLE_PACKAGE_CATEGORIES = [
  { id: 98190590, name: "Hot food" },
  { id: 24032950, name: "Dry food and supplements" },
  { id: 77179563, name: "Electronics and gadgets" },
  { id: 2178251, name: "Groceries" },
  { id: 67658572, name: "Sensitive items (ATM cards, documents)" },
  { id: 20754594, name: "Light weight items" },
  { id: 67008831, name: "Machinery" },
  { id: 57487393, name: "Medical supplies" },
  { id: 99652979, name: "Health and beauty" },
  { id: 25590994, name: "Furniture and fittings" },
  { id: 74794423, name: "Fashion wears" },
] as const;

export type ShipbubbleCategoryId = (typeof SHIPBUBBLE_PACKAGE_CATEGORIES)[number]["id"];

export function isShipbubbleCategoryId(value: unknown): value is ShipbubbleCategoryId {
  return typeof value === "number" && Number.isSafeInteger(value) &&
    SHIPBUBBLE_PACKAGE_CATEGORIES.some((category) => category.id === value);
}

export function getShipbubbleCategoryName(categoryId: number): string | null {
  return SHIPBUBBLE_PACKAGE_CATEGORIES.find((category) => category.id === categoryId)?.name ?? null;
}

export type ReMarketCategoryMapping = {
  shipbubbleCategoryId?: number | null;
  parent?: { shipbubbleCategoryId?: number | null } | null;
};

/** Prefer the exact product category, then its parent category. */
export function getMappedShipbubbleCategoryId(
  category: ReMarketCategoryMapping | null | undefined,
): number | null {
  const direct = category?.shipbubbleCategoryId;
  if (isShipbubbleCategoryId(direct)) return direct;
  const parent = category?.parent?.shipbubbleCategoryId;
  if (isShipbubbleCategoryId(parent)) return parent;
  return null;
}
