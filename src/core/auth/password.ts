import crypto from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(crypto.scrypt) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

const KEY_LENGTH = 64;

/**
 * Hashes a user password with a random 16-byte salt using Node's scrypt KDF.
 * Async (libuv thread pool) so concurrent logins never block the event loop.
 */
export async function hashPassword(plain: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(plain, salt, KEY_LENGTH);
  return `scrypt$${salt}$${derived.toString("hex")}`;
}

/**
 * Constant-time verification against a stored `scrypt$<salt>$<hex>` hash.
 */
export async function verifyPassword(
  plain: string,
  storedHash?: string | null
): Promise<boolean> {
  if (!plain || !storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = await scryptAsync(plain, salt, KEY_LENGTH);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// Fixed dummy hash so a login for an unknown user costs the same scrypt work
// as a real one; response timing then does not reveal which usernames exist.
const DUMMY_HASH =
  "scrypt$00000000000000000000000000000000$" + "0".repeat(KEY_LENGTH * 2);

export async function burnPasswordCheck(plain: string): Promise<void> {
  await verifyPassword(plain || "x", DUMMY_HASH);
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
