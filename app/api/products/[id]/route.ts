import { NextRequest, NextResponse } from "next/server";
import { getPublicProductDetails, MAX_PRODUCT_ID_LENGTH } from "@/lib/product-details";
import { checkPublicRateLimit } from "@/lib/rate-limit";
import { idFromSlugParam } from "@/lib/seo";

function responseHeaders(baseHeaders?: HeadersInit): Headers {
  const headers = new Headers(baseHeaders);
  headers.set("Cache-Control", "no-store, max-age=0, must-revalidate");
  headers.set("Pragma", "no-cache");
  headers.set("Expires", "0");
  return headers;
}

function jsonError(message: string, status: number, headers?: HeadersInit) {
  return NextResponse.json(
    { product: null, relatedProducts: [], error: message },
    { status, headers: responseHeaders(headers) },
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const rateLimit = checkPublicRateLimit(request, "product-details");
  if (!rateLimit.allowed) {
    return jsonError(
      "Too many product requests. Please try again shortly.",
      429,
      rateLimit.headers,
    );
  }

  try {
    const { id } = await params;
    // Accept both a bare id and the "slug--id" form used in public URLs.
    const productId = idFromSlugParam(typeof id === "string" ? id : "");
    if (!productId || productId.length > MAX_PRODUCT_ID_LENGTH) {
      return jsonError("Invalid product ID.", 400, rateLimit.headers);
    }

    const details = await getPublicProductDetails(productId);
    if (!details) {
      return jsonError("Product not found.", 404, rateLimit.headers);
    }

    return NextResponse.json(details, { headers: responseHeaders(rateLimit.headers) });
  } catch (error) {
    console.error("Public Product Details API error:", error);
    return jsonError(
      "Unable to load this product. Please try again.",
      500,
      rateLimit.headers,
    );
  }
}
