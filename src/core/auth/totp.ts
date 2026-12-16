import crypto from "node:crypto";

/**
 * Time-based One-Time Passwords (RFC 6238 / RFC 4226), compatible with Google Authenticator,
 * Microsoft Authenticator, Authy, 1Password, and Apple Passwords:
 * HMAC-SHA1, 6 digits, 30-second steps, ±1 step clock-drift tolerance.
 * Uses Node's built-in `node:crypto` only — zero third-party crypto dependencies.
 */

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_PERIOD_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160-bit random secret, base32 encoded (standard RFC 4226 length). */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function currentTotpStep(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

export function totpCodeAt(secretBase32: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac("sha1", base32Decode(secretBase32)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * Checks a 6-digit code against current step ±1 (clock drift).
 * Returns the matching step number so callers can persist it to block replay, or null.
 * `lastUsedStep`: codes at or before this step are strictly rejected.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  lastUsedStep: number | null = null,
  nowMs: number = Date.now()
): number | null {
  const clean = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const now = currentTotpStep(nowMs);
  let matched: number | null = null;
  for (const step of [now - 1, now, now + 1]) {
    const expected = Buffer.from(totpCodeAt(secretBase32, step));
    const given = Buffer.from(clean);
    // Constant-time comparison across all 3 windows (no early exit).
    if (crypto.timingSafeEqual(expected, given) && matched === null) {
      matched = step;
    }
  }
  if (matched === null) return null;
  if (lastUsedStep !== null && matched <= lastUsedStep) return null;
  return matched;
}

export function totpUri(
  secretBase32: string,
  account: string,
  issuer = "StackLyra Edu Platform"
): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
