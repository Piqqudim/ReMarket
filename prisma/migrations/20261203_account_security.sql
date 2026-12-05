-- ReMarket account security migration.
-- Safe/additive: preserves all existing users and financial/order records.
-- Existing accounts are grandfathered as already verified; only accounts
-- created after this migration require email verification.

-- Backfill only when this migration first introduces the column. This is
-- intentionally safe to execute again: newly registered, unverified users
-- must not be marked verified by a repeated manual migration run.
DO $$
DECLARE
  email_verified_column_existed BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'User'
      AND column_name = 'emailVerifiedAt'
  ) INTO email_verified_column_existed;

  ALTER TABLE "User"
    ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP(3);

  IF NOT email_verified_column_existed THEN
    UPDATE "User"
    SET "emailVerifiedAt" = COALESCE("createdAt", CURRENT_TIMESTAMP)
    WHERE "emailVerifiedAt" IS NULL;
  END IF;
END $$;

DO $$ BEGIN
  CREATE TYPE "AccountSecurityTokenType" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "AccountSecurityToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" "AccountSecurityTokenType" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountSecurityToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AccountSecurityToken_tokenHash_key"
  ON "AccountSecurityToken"("tokenHash");
CREATE INDEX IF NOT EXISTS "AccountSecurityToken_userId_type_createdAt_idx"
  ON "AccountSecurityToken"("userId", "type", "createdAt");
CREATE INDEX IF NOT EXISTS "AccountSecurityToken_type_expiresAt_idx"
  ON "AccountSecurityToken"("type", "expiresAt");

DO $$ BEGIN
  ALTER TABLE "AccountSecurityToken"
    ADD CONSTRAINT "AccountSecurityToken_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
