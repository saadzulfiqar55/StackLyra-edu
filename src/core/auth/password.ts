import crypto from "node:crypto";

const KEY_LENGTH = 64;
// OWASP-aligned scrypt cost parameters (32 MiB RAM, safe for Vercel serverless).
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

function scryptPromise(
  plain: string,
  salt: string,
  opts?: crypto.ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (opts) {
      crypto.scrypt(plain, salt, KEY_LENGTH, opts, (err, derived) =>
        err ? reject(err) : resolve(derived)
      );
    } else {
      crypto.scrypt(plain, salt, KEY_LENGTH, (err, derived) =>
        err ? reject(err) : resolve(derived)
      );
    }
  });
}

/**
 * Hashes a user password with a random 16-byte salt using versioned scrypt2 KDF
 * (`scrypt2$N=32768,r=8,p=1$<salt>$<hex>`). Async so concurrent logins never
 * block the event loop.
 */
export async function hashPassword(plain: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptPromise(plain, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt2$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

/** Returns true if a stored hash uses legacy scrypt defaults and should be rehashed on login. */
export function needsPasswordRehash(storedHash?: string | null): boolean {
  if (!storedHash) return false;
  return storedHash.startsWith("scrypt$");
}

/**
 * Constant-time verification supporting both `scrypt2$N=...,r=...,p=...$<salt>$<hex>`
 * and legacy `scrypt$<salt>$<hex>` hashes.
 */
export async function verifyPassword(
  plain: string,
  storedHash?: string | null
): Promise<boolean> {
  if (!plain || !storedHash) return false;
  const parts = storedHash.split("$");

  try {
    let derived: Buffer;
    let expectedHex: string;

    if (parts.length === 4 && parts[0] === "scrypt2") {
      const [, paramStr, salt, hex] = parts;
      if (!salt || !hex) return false;
      const params = Object.fromEntries(
        paramStr.split(",").map((kv) => {
          const [k, v] = kv.split("=");
          return [k, Number(v)];
        })
      );
      const N = Number(params.N);
      const r = Number(params.r);
      const p = Number(params.p);
      if (
        !Number.isInteger(N) ||
        N < 16384 ||
        N > 131072 ||
        !Number.isInteger(r) ||
        r < 1 ||
        r > 16 ||
        !Number.isInteger(p) ||
        p < 1 ||
        p > 8
      ) {
        return false;
      }
      derived = await scryptPromise(plain, salt, {
        N,
        r,
        p,
        maxmem: Math.max(SCRYPT_MAXMEM, 128 * N * r * 2),
      });
      expectedHex = hex;
    } else if (parts.length === 3 && parts[0] === "scrypt") {
      const [, salt, hex] = parts;
      if (!salt || !hex) return false;
      derived = await scryptPromise(plain, salt);
      expectedHex = hex;
    } else {
      return false;
    }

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
  `scrypt2$N=${SCRYPT_N},r=${SCRYPT_R},p=${SCRYPT_P}$00000000000000000000000000000000$` +
  "0".repeat(KEY_LENGTH * 2);

export async function burnPasswordCheck(plain: string): Promise<void> {
  await verifyPassword(plain || "x", DUMMY_HASH);
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}
