import { prisma } from "@/lib/prisma";

/**
 * "What buyers searched for and couldn't find" — the demand signal eBay and
 * Temu use to recruit supply. Built from SearchEvent rows with no results.
 */
export async function getUnmetSearches(days = 30, limit = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.$queryRaw<Array<{ term: string; searches: bigint; lastSearched: Date; locations: string[] | null }>>`
    SELECT lower(trim("query")) AS term,
           COUNT(*) AS searches,
           MAX("createdAt") AS "lastSearched",
           ARRAY_REMOVE(ARRAY_AGG(DISTINCT "location"), NULL) AS locations
    FROM "SearchEvent"
    WHERE "createdAt" >= ${since} AND "resultCount" = 0 AND length(trim("query")) >= 2
    GROUP BY lower(trim("query"))
    HAVING COUNT(*) >= 2
    ORDER BY searches DESC, "lastSearched" DESC
    LIMIT ${limit}`;
  return rows.map((row) => ({
    term: row.term,
    searches: Number(row.searches),
    lastSearched: row.lastSearched,
    locations: (row.locations ?? []).slice(0, 5),
  }));
}

export async function getTopSearches(days = 30, limit = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.$queryRaw<Array<{ term: string; searches: bigint; avgResults: number }>>`
    SELECT lower(trim("query")) AS term, COUNT(*) AS searches, AVG("resultCount")::float AS "avgResults"
    FROM "SearchEvent"
    WHERE "createdAt" >= ${since} AND length(trim("query")) >= 2
    GROUP BY lower(trim("query"))
    ORDER BY searches DESC
    LIMIT ${limit}`;
  return rows.map((row) => ({ term: row.term, searches: Number(row.searches), avgResults: Math.round(row.avgResults) }));
}
