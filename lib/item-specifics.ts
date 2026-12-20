import { Prisma, ProductCondition } from "@prisma/client";

/**
 * Item specifics (eBay-style "name: value" facts such as Brand or Size) and
 * item condition. Stored on Product.attributes as a flat string map so they
 * can power filters, search matching and Google structured data.
 */

export const MAX_SPECIFICS = 15;
const MAX_KEY_LENGTH = 40;
const MAX_VALUE_LENGTH = 80;

export const CONDITION_LABELS: Record<ProductCondition, string> = {
  NEW: "Brand new",
  FOREIGN_USED: "Foreign used (Tokunbo)",
  USED_LIKE_NEW: "Used — like new",
  USED_GOOD: "Used — good",
  USED_FAIR: "Used — fair",
  REFURBISHED: "Refurbished",
};

/** schema.org itemCondition for Google merchant listings. */
export function schemaCondition(condition: ProductCondition | string | null | undefined): string {
  if (condition === "REFURBISHED") return "https://schema.org/RefurbishedCondition";
  if (condition && condition !== "NEW") return "https://schema.org/UsedCondition";
  return "https://schema.org/NewCondition";
}

export function parseCondition(value: unknown): { valid: boolean; value: ProductCondition } {
  if (value === undefined || value === null || value === "") return { valid: true, value: ProductCondition.NEW };
  return typeof value === "string" && value in CONDITION_LABELS
    ? { valid: true, value: value as ProductCondition }
    : { valid: false, value: ProductCondition.NEW };
}

function titleCaseKey(key: string): string {
  return key.replace(/\s+/g, " ").trim().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * Accepts { "Brand": "Zara" } or [{ name, value }]. Returns null to clear.
 */
export function parseAttributes(value: unknown): { valid: true; value: Record<string, string> | null } | { valid: false; error: string } {
  if (value === undefined || value === null) return { valid: true, value: null };
  const pairs: Array<[unknown, unknown]> = Array.isArray(value)
    ? value.map((item) => (typeof item === "object" && item !== null ? [(item as Record<string, unknown>).name, (item as Record<string, unknown>).value] : [null, null]))
    : typeof value === "object"
      ? Object.entries(value as Record<string, unknown>)
      : [];
  if (!Array.isArray(value) && typeof value !== "object") return { valid: false, error: "Item specifics must be a list of name/value pairs." };

  const result: Record<string, string> = {};
  for (const [rawKey, rawValue] of pairs) {
    if (typeof rawKey !== "string" || (typeof rawValue !== "string" && typeof rawValue !== "number")) continue;
    const key = titleCaseKey(rawKey);
    const text = String(rawValue).replace(/\s+/g, " ").trim();
    if (!key || !text) continue;
    if (key.length > MAX_KEY_LENGTH || text.length > MAX_VALUE_LENGTH) {
      return { valid: false, error: `Each item specific name must be under ${MAX_KEY_LENGTH} characters and value under ${MAX_VALUE_LENGTH}.` };
    }
    result[key] = text;
    if (Object.keys(result).length > MAX_SPECIFICS) return { valid: false, error: `Add at most ${MAX_SPECIFICS} item specifics.` };
  }
  return { valid: true, value: Object.keys(result).length ? result : null };
}

export function attributesForPrisma(value: Record<string, string> | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value ? (value as Prisma.InputJsonValue) : Prisma.DbNull;
}

export function readAttributes(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

export { suggestedSpecifics } from "@/lib/item-specifics-shared";
