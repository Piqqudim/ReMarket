import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import {
  GET as getAdminProduct,
  PATCH as patchAdminProduct,
  DELETE as deleteAdminProduct,
} from "../../../../products/[id]/route";

type RouteContext = {
  params: Promise<{ id: string; productId: string }>;
};

type CanonicalRouteContext = {
  params: Promise<{ id: string }>;
};

type ProductHandler = (
  request: Request,
  context: CanonicalRouteContext,
) => Promise<Response>;

const noStore = { "Cache-Control": "private, no-store, max-age=0, must-revalidate" };

/**
 * Preserve the business-scoped URL while routing all product detail operations
 * through the canonical Admin product handler. The scope check prevents a
 * product ID from being used through the wrong business URL.
 */
async function withBusinessProductScope(
  request: Request,
  context: RouteContext,
  handler: ProductHandler,
): Promise<Response> {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  try {
    const { id: businessId, productId } = await context.params;
    if (!businessId || !productId) {
      return NextResponse.json(
        { error: "Business ID and product ID are required." },
        { status: 400, headers: noStore },
      );
    }

    const product = await prisma.product.findFirst({
      where: { id: productId, businessId },
      select: { id: true },
    });

    if (!product) {
      return NextResponse.json(
        { error: "Product not found." },
        { status: 404, headers: noStore },
      );
    }

    return handler(request, {
      params: Promise.resolve({ id: productId }),
    });
  } catch (error) {
    console.error("Admin business-scoped product route error:", error);
    return NextResponse.json(
      { error: "Unable to process product request." },
      { status: 500, headers: noStore },
    );
  }
}

export async function GET(request: Request, context: RouteContext) {
  return withBusinessProductScope(request, context, getAdminProduct);
}

export async function PATCH(request: Request, context: RouteContext) {
  return withBusinessProductScope(request, context, patchAdminProduct);
}

export async function DELETE(request: Request, context: RouteContext) {
  return withBusinessProductScope(request, context, deleteAdminProduct);
}
