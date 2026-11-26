import crypto from "node:crypto";
import type { PlatformRole } from "@/db/schema/platform";
import type { TenantRole } from "@/db/schema/tenant";

export const TENANT_COOKIE_NAME = "stacklyra_edu_tenant_jwt";
export const PLATFORM_COOKIE_NAME = "stacklyra_edu_platform_jwt";

declare global {
  // eslint-disable-next-line no-var
  var __stacklyraEduEphemeralJwtSecret: string | undefined;
}

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === "production") {
    if (!globalThis.__stacklyraEduEphemeralJwtSecret) {
      globalThis.__stacklyraEduEphemeralJwtSecret = crypto
        .randomBytes(32)
        .toString("hex");
      console.warn(
        "[Security] JWT_SECRET is not set in production; generated an ephemeral per-process HMAC key."
      );
    }
    return globalThis.__stacklyraEduEphemeralJwtSecret;
  }

  return "stacklyra_edu_dev_hmac_sha256_secret_2026";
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

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as T;
    const now = Math.floor(Date.now() / 1000);

    if (payload.scope !== expectedScope) return null;
    if (!payload.exp || payload.exp < now) return null;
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
