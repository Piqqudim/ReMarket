
require("dotenv").config();

const { PrismaClient } = require("@prisma/client");

if (!process.env.DIRECT_URL) {
  console.error("DIRECT_URL is missing from your .env file.");
  process.exit(1);
}

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DIRECT_URL,
    },
  },
});

async function main() {
  const table = await prisma.$queryRaw`
    SELECT to_regclass('public."_prisma_migrations"') AS migration_table
  `;

  console.log("Migration table:", table[0].migration_table);

  if (!table[0].migration_table) {
    console.log("Prisma migration history table was not found.");
    return;
  }

  const summary = await prisma.$queryRaw`
    SELECT
      COUNT(*) FILTER (
        WHERE finished_at IS NOT NULL
        AND rolled_back_at IS NULL
      )::int AS applied_migrations,

      COUNT(*) FILTER (
        WHERE finished_at IS NULL
        AND rolled_back_at IS NULL
      )::int AS unfinished_migrations,

      COUNT(*) FILTER (
        WHERE rolled_back_at IS NOT NULL
      )::int AS rolled_back_migrations
    FROM public."_prisma_migrations"
  `;

  console.log("\nMigration summary:");
  console.table(summary);

  const recent = await prisma.$queryRaw`
    SELECT migration_name, finished_at, rolled_back_at
    FROM public."_prisma_migrations"
    ORDER BY started_at DESC
    LIMIT 10
  `;

  console.log("\nRecent migrations:");
  console.table(recent);
}

main()
  .catch((error) => {
    console.error("Migration check failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
