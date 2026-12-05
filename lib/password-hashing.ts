import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";

const HASH_PREFIX = "remarket-bcrypt-sha256$v1$";
const BCRYPT_ROUNDS = 12;

function prehashPassword(password: string): string {
  // SHA-256 pre-hashing keeps bcrypt's input below its 72-byte ceiling while
  // preserving support for longer passphrases and generated passwords.
  return createHash("sha256")
    .update("ReMarket/password/v1\0", "utf8")
    .update(password, "utf8")
    .digest("hex");
}

export function isVersionedPasswordHash(value: string): boolean {
  return value.startsWith(HASH_PREFIX);
}

export async function hashUserPassword(password: string): Promise<string> {
  const hash = await bcrypt.hash(prehashPassword(password), BCRYPT_ROUNDS);
  return `${HASH_PREFIX}${hash}`;
}

export async function verifyUserPassword(password: string, storedHash: string): Promise<boolean> {
  if (isVersionedPasswordHash(storedHash)) {
    return bcrypt.compare(prehashPassword(password), storedHash.slice(HASH_PREFIX.length));
  }

  // Backwards compatibility for the existing ReMarket bcrypt hashes. These
  // legacy hashes are transparently upgraded after a successful login.
  return bcrypt.compare(password, storedHash);
}
