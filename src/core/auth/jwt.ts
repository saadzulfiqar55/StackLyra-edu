import crypto from "node:crypto";
import type { PlatformRole } from "@/db/schema/platform";
import type { TenantRole } from "@/db/schema/tenant";

export const TENANT_COOKIE_NAME = "stacklyra_edu_tenant_jwt";
export const PLATFORM_COOKIE_NAME = "stacklyra_edu_platform_jwt";

export const MIN_JWT_SECRET_LENGTH = 32;
const DEV_ONLY_JWT_SECRET = "stacklyra_edu_dev_only_hmac_secret_not_for_production";

let warnedDevSecret = false;

/**
 * Production fails closed: a missing or short JWT_SECRET throws instead of silently
 * generating a per-process key (which logged users out across instances).
 * Outside production a fixed dev key is used with a warning.
 */
export function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= MIN_JWT_SECRET_LENGTH) return configured;

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `JWT_SECRET must be set to at least ${MIN_JWT_SECRET_LENGTH} characters in production (generate one with: openssl rand -hex 32).`
    );
  }

  if (!warnedDevSecret) {
    warnedDevSecret = true;
    console.warn(
      "[Security] JWT_SECRET is missing or too short; using the development-only signing key."
    );
  }
  return DEV_ONLY_JWT_SECRET;
}

export interface TenantJWTPayload {
  scope: "tenant";
  sub: string;
  tenantId: string;
  tenantSlug: string;
  campusId: string | null;
  username: string;
  fullName: string;
  role: TenantRole;
  tv?: number;
  sid: string;
  iat: number;
  exp: number;
}

export interface PlatformJWTPayload {
  scope: "platform";
  sub: string;
  username: string;
  fullName: string;
  role: PlatformRole;
  tv?: number;
  sid: string;
  iat: number;
  exp: number;
}

type AnyJwtPayload = TenantJWTPayload | PlatformJWTPayload;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(input: string): string {
  let str = input.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4 !== 0) {
    str += "=";
  }
  return Buffer.from(str, "base64").toString("utf-8");
}

function signHs256<T extends AnyJwtPayload>(
  payload: Omit<T, "iat" | "exp" | "sid">,
  expiresInSeconds: number
): { token: string; fullPayload: T } {
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    sid: crypto.randomUUID(),
    iat: now,
    exp: now + expiresInSeconds,
  } as T;

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac("sha256", getJwtSecret())
    .update(signingInput)
    .digest();
  const encodedSignature = base64UrlEncode(signature);

  return {
    token: `${signingInput}.${encodedSignature}`,
    fullPayload,
  };
}

function verifyHs256<T extends AnyJwtPayload>(
  token: string,
  expectedScope: T["scope"]
): T | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    const expectedBuf = Buffer.from(
      base64UrlEncode(
        crypto
          .createHmac("sha256", getJwtSecret())
          .update(signingInput)
          .digest()
      ),
      "utf-8"
    );
    const actualBuf = Buffer.from(encodedSignature, "utf-8");

    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      return null;
    }

    const header = JSON.parse(base64UrlDecode(encodedHeader)) as { alg?: unknown; typ?: unknown };
    if (header?.alg !== "HS256" || header?.typ !== "JWT") return null;

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as T;
    const now = Math.floor(Date.now() / 1000);

    if (payload.scope !== expectedScope) return null;
    if (typeof payload.exp !== "number" || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function signTenantJwt(
  payload: Omit<TenantJWTPayload, "scope" | "iat" | "exp" | "sid">,
  expiresInSeconds = 12 * 60 * 60
) {
  return signHs256<TenantJWTPayload>(
    { ...payload, scope: "tenant" },
    expiresInSeconds
  );
}

export function verifyTenantJwt(token: string): TenantJWTPayload | null {
  return verifyHs256<TenantJWTPayload>(token, "tenant");
}

export function signPlatformJwt(
  payload: Omit<PlatformJWTPayload, "scope" | "iat" | "exp" | "sid">,
  expiresInSeconds = 8 * 60 * 60
) {
  return signHs256<PlatformJWTPayload>(
    { ...payload, scope: "platform" },
    expiresInSeconds
  );
}

export function verifyPlatformJwt(token: string): PlatformJWTPayload | null {
  return verifyHs256<PlatformJWTPayload>(token, "platform");
}
