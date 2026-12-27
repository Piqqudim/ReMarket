/**
 * Read a small request body without buffering an unbounded payload.
 * Use for security-sensitive JSON and multipart endpoints with a known cap.
 */
export type LimitedBytesResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "too_large" | "read_error" };

export type LimitedBodyResult =
  | { ok: true; text: string }
  | { ok: false; reason: "too_large" | "invalid_utf8" | "read_error" };

export async function readBytesBodyLimited(
  request: Request,
  maxBytes: number,
): Promise<LimitedBytesResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new Error("maxBytes must be a positive safe integer.");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      return { ok: false, reason: "read_error" };
    }
    if (declaredLength > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  if (!request.body) return { ok: true, bytes: new Uint8Array() };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "read_error" };
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}

export async function readTextBodyLimited(
  request: Request,
  maxBytes: number,
): Promise<LimitedBodyResult> {
  const result = await readBytesBodyLimited(request, maxBytes);
  if (!result.ok) return result;

  try {
    return {
      ok: true,
      text: new TextDecoder("utf-8", { fatal: true }).decode(result.bytes),
    };
  } catch {
    return { ok: false, reason: "invalid_utf8" };
  }
}
