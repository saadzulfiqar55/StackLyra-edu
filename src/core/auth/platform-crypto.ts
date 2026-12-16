import crypto from "node:crypto";
import { getJwtSecret, MIN_JWT_SECRET_LENGTH } from "./jwt";

/**
 * Cryptographic helpers for Platform Admin 2FA:
 * - Uses `PLATFORM_SECRET` (>= 32 chars) if set, otherwise derives domain-separated
 *   HKDF keys from `JWT_SECRET` so tenant JWT keys and platform 2FA keys never overlap.
 * - AES-256-GCM encryption for TOTP secrets at rest (`v1.<iv>.<tag>.<ciphertext>`).
 * - HMAC-SHA256 signed short-lived challenge cookie between password check and 2FA step.
 * - 10 one-time recovery codes hashed with SHA-256.
 */

export const PLATFORM_CHALLENGE_COOKIE_NAME = "stacklyra_edu_platform_2fa";
export const PLATFORM_CHALLENGE_TTL_SEC = 10 * 60; // 10 minutes

function rootPlatformSecret(): string {
  const dedicated = process.env.PLATFORM_SECRET?.trim();
  if (dedicated && dedicated.length >= MIN_JWT_SECRET_LENGTH) {
    return dedicated;
  }
  return getJwtSecret();
}

function deriveKey(label: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(rootPlatformSecret()),
      Buffer.from("stacklyra-edu-platform"),
      Buffer.from(label),
      32
    )
  );
}

/** Stored 2FA secret cannot be decrypted (usually because PLATFORM_SECRET/JWT_SECRET changed). */
export class SecretKeyMismatchError extends Error {
  constructor() {
    super("Stored 2FA secret cannot be decrypted with the current server key.");
    this.name = "SecretKeyMismatchError";
  }
}

/** AES-256-GCM encryption for TOTP secrets at rest. Format: `v1.<iv>.<tag>.<ciphertext>`. */
export function encryptTotpSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey("totp-secret-v1"), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    enc.toString("base64url"),
  ].join(".");
}

export function decryptTotpSecret(sealed: string): string {
  const [v, iv, tag, data] = String(sealed || "").split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new SecretKeyMismatchError();
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      deriveKey("totp-secret-v1"),
      Buffer.from(iv, "base64url")
    );
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(data, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SecretKeyMismatchError();
  }
}

export interface PlatformChallengePayload {
  aid: string; // platform_users.id
  stage: "TOTP" | "ENROLL";
  sec?: string; // encrypted pending secret during ENROLL
  exp: number; // unix epoch ms
}

export function signChallengePayload(payload: PlatformChallengePayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", deriveKey("login-challenge-v1"))
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyChallengePayload(
  token: string | undefined
): PlatformChallengePayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = crypto
    .createHmac("sha256", deriveKey("login-challenge-v1"))
    .update(body)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8")
    ) as PlatformChallengePayload;
    if (!parsed || typeof parsed.aid !== "string" || typeof parsed.exp !== "number") {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    if (parsed.stage !== "TOTP" && parsed.stage !== "ENROLL") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** 10 one-time recovery codes like "k7m2q-9xw4p" (no ambiguous 0/o/1/l/i chars). */
export function generateRecoveryCodes(count = 10): string[] {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: count }, () => {
    const bytes = crypto.randomBytes(10);
    const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}

export function normalizeRecoveryCode(code: string): string {
  return String(code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function hashRecoveryCode(code: string): string {
  return sha256Hex(`recovery:${normalizeRecoveryCode(code)}`);
}
