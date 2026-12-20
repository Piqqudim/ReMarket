/**
 * Business verification through a Nigerian KYC provider (Dojah).
 * Looks up a CAC registration (RC/BN number) and compares the registered
 * name with the store name. Disabled until DOJAH_APP_ID and DOJAH_SECRET_KEY
 * are set. Endpoint and response fields follow Dojah's public KYB docs
 * (GET /api/v1/kyc/cac); confirm against your Dojah dashboard before launch.
 */

export type CacLookupResult =
  | { ok: true; companyName: string; rcNumber: string; status: string | null; raw: unknown }
  | { ok: false; reason: "NOT_CONFIGURED" | "NOT_FOUND" | "PROVIDER_ERROR"; message: string };

export function kycConfigured(): boolean {
  return Boolean(process.env.DOJAH_APP_ID?.trim() && process.env.DOJAH_SECRET_KEY?.trim());
}

export function normalizeCacNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.toUpperCase().replace(/\s+/g, "").replace(/^RC[-:]?/, "").replace(/^BN[-:]?/, "BN");
  return /^(BN)?\d{4,9}$/.test(cleaned) ? cleaned : null;
}

export async function lookupCac(cacNumber: string): Promise<CacLookupResult> {
  if (!kycConfigured()) return { ok: false, reason: "NOT_CONFIGURED", message: "Business verification is not configured yet." };
  const base = process.env.DOJAH_BASE_URL?.trim() || "https://api.dojah.io";
  const isBusinessName = cacNumber.startsWith("BN");
  const url = new URL("/api/v1/kyc/cac", base);
  url.searchParams.set("rc_number", isBusinessName ? cacNumber.slice(2) : cacNumber);
  url.searchParams.set("company_type", isBusinessName ? "BUSINESS_NAME" : "COMPANY");

  try {
    const response = await fetch(url, {
      headers: { AppId: process.env.DOJAH_APP_ID!.trim(), Authorization: process.env.DOJAH_SECRET_KEY!.trim(), Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    const payload = (await response.json().catch(() => null)) as { entity?: Record<string, unknown>; error?: string } | null;
    if (response.status === 404) return { ok: false, reason: "NOT_FOUND", message: "No CAC record matches that number." };
    if (!response.ok || !payload?.entity) {
      return { ok: false, reason: response.status === 400 ? "NOT_FOUND" : "PROVIDER_ERROR", message: payload?.error ?? "The verification provider did not respond." };
    }
    const entity = payload.entity;
    const companyName = typeof entity.company_name === "string" ? entity.company_name : typeof entity.name === "string" ? entity.name : "";
    if (!companyName) return { ok: false, reason: "NOT_FOUND", message: "No CAC record matches that number." };
    return {
      ok: true,
      companyName,
      rcNumber: typeof entity.rc_number === "string" ? entity.rc_number : cacNumber,
      status: typeof entity.status === "string" ? entity.status : null,
      raw: entity,
    };
  } catch (error) {
    console.error("CAC_LOOKUP_ERROR:", error);
    return { ok: false, reason: "PROVIDER_ERROR", message: "The verification provider did not respond." };
  }
}

const STOP_WORDS = new Set(["ltd", "limited", "nig", "nigeria", "enterprise", "enterprises", "ventures", "global", "services", "and", "the", "co", "company", "plc", "store", "stores", "int", "intl", "international"]);

function nameTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

/** 0..1 overlap between the registered CAC name and the store name. */
export function nameMatchScore(registered: string, storeName: string): number {
  const a = new Set(nameTokens(registered));
  const b = new Set(nameTokens(storeName));
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const token of b) if (a.has(token)) shared += 1;
  return shared / Math.min(a.size, b.size);
}
