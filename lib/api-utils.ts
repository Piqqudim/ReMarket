import { NextResponse } from "next/server";

/** Small helpers shared by the growth-release API routes. */

export const noStoreHeaders = {
  "Cache-Control": "private, no-store, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noStoreHeaders });
}

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...(extra ?? {}) }, { status, headers: noStoreHeaders });
}

/** Wraps an auth helper's plain Response so it carries no-store headers. */
export function authFailure(response: Response): NextResponse {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(noStoreHeaders)) headers.set(key, value);
  return new NextResponse(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+\n/g, "\n").trim().slice(0, max) : "";
}

export function validId(value: unknown, max = 100): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= max ? trimmed : null;
}

export function positiveInt(value: unknown, { min = 1, max = 100_000_000 }: { min?: number; max?: number } = {}): number | null {
  const number = typeof value === "string" ? Number(value.trim()) : value;
  return typeof number === "number" && Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
}
