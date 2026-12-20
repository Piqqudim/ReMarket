import { getServerSession } from "next-auth";

import { json, jsonError } from "@/lib/api-utils";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getTopSearches, getUnmetSearches } from "@/lib/search-insights";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Sellers and admins: top searches with zero results (and admins: top searches overall). */
export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = typeof session?.user?.id === "string" ? session.user.id : null;
  if (!userId) return jsonError("Please sign in.", 401);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "SELLER" && user?.role !== "ADMIN") return jsonError("Sellers only.", 403);
  try {
    const [unmet, top] = await Promise.all([getUnmetSearches(30, 30), user.role === "ADMIN" ? getTopSearches(30, 30) : Promise.resolve([])]);
    return json({ unmet, top });
  } catch (error) {
    console.error("UNMET_SEARCHES_ERROR:", error);
    return jsonError("Unable to load search insights.", 500);
  }
}
