import { eq, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { getDb } from "@/db";
import { tenants } from "@/db/schema/platform";
import { schoolPreferences } from "@/db/schema/admissions";
import { withTenantDb } from "@/core/db/tenant-db";
import type { TenantBranding } from "@/core/branding";

export const DEV_TENANT_COOKIE = "stacklyra_dev_tenant_slug";

export interface HostContext {
  kind: "platform" | "tenant" | "marketing";
  slug: string | null;
  customDomain: string | null;
  host: string;
}

function getRootDomain(): string {
  return (
    process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim().toLowerCase() ||
    "edu.stacklyra.com"
  );
}

/**
 * Safely parses a raw Host header into a normalized lowercase hostname,
 * rejecting comma-separated multi-hop headers / whitespace and handling IPv6 literals.
 */
export function normalizeHostname(rawHost: string | null): string {
  if (!rawHost) return "";
  const trimmed = rawHost.trim();
  if (!trimmed || trimmed.includes(",") || /\s/.test(trimmed)) return "";
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    return close > 1 ? trimmed.slice(1, close).toLowerCase() : "";
  }
  const colon = trimmed.indexOf(":");
  const hostOnly = colon >= 0 ? trimmed.slice(0, colon) : trimmed;
  return hostOnly.toLowerCase();
}

/**
 * Prefers `host` over `x-forwarded-host` unless `TRUST_FORWARDED_HOST=true`
 * is explicitly set for a reverse proxy guaranteed to overwrite `x-forwarded-host`.
 */
export function extractRequestHost(hdrs: { get(name: string): string | null }): string {
  const trustForwarded = process.env.TRUST_FORWARDED_HOST?.trim() === "true";
  const raw = trustForwarded
    ? hdrs.get("x-forwarded-host") || hdrs.get("host")
    : hdrs.get("host") || hdrs.get("x-forwarded-host");
  return normalizeHostname(raw);
}

export function parseHostHeader(rawHost: string | null): HostContext {
  const host = normalizeHostname(rawHost);
  const rootDomain = getRootDomain();
  const configuredAdminHost = process.env.PLATFORM_ADMIN_HOST?.trim().toLowerCase() || null;

  const isDev = process.env.NODE_ENV !== "production";

  if (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === rootDomain ||
    host === `www.${rootDomain}` ||
    host.endsWith(".vercel.app")
  ) {
    return { kind: "marketing", slug: null, customDomain: null, host };
  }

  if (
    (configuredAdminHost && host === configuredAdminHost) ||
    host === `admin.${rootDomain}` ||
    (isDev && host === "admin.localhost")
  ) {
    return { kind: "platform", slug: null, customDomain: null, host };
  }

  if (host.endsWith(`.${rootDomain}`)) {
    const sub = host.slice(0, -(`.${rootDomain}`.length));
    if (sub && !sub.includes(".")) {
      return { kind: "tenant", slug: sub, customDomain: null, host };
    }
  }

  if (isDev && host.endsWith(".localhost")) {
    const sub = host.slice(0, -".localhost".length);
    if (sub && !sub.includes(".")) {
      return { kind: "tenant", slug: sub, customDomain: null, host };
    }
  }

  // Custom Enterprise Domain
  return { kind: "tenant", slug: null, customDomain: host, host };
}

/**
 * Extracts the host-bound tenant hint (subdomain slug or custom domain) from
 * request headers/cookies WITHOUT querying the database.
 */
export async function readRequestHostHint(): Promise<{
  slug: string | null;
  customDomain: string | null;
}> {
  const hdrs = await headers();
  const parsed = parseHostHeader(extractRequestHost(hdrs));

  let slug = parsed.slug;
  const customDomain = parsed.customDomain;

  if (!slug && !customDomain && process.env.NODE_ENV !== "production") {
    const headerSlug = hdrs.get("x-tenant-slug")?.trim().toLowerCase();
    if (headerSlug) {
      slug = headerSlug;
    } else {
      const cookieStore = await cookies();
      const cookieSlug = cookieStore.get(DEV_TENANT_COOKIE)?.value?.trim().toLowerCase();
      if (cookieSlug) slug = cookieSlug;
    }
  }

  return { slug, customDomain };
}

/**
 * Resolves the active tenant for the current HTTP request from:
 * 1) Subdomain / Custom Domain Host header (production & *.localhost)
 * 2) In non-production only: `x-tenant-slug` header or `stacklyra_dev_tenant_slug` cookie
 */
export async function resolveRequestTenant(): Promise<
  typeof tenants.$inferSelect | null
> {
  const { slug, customDomain } = await readRequestHostHint();

  if (!slug && !customDomain) return null;

  const db = getDb();
  if (slug) {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, slug))
      .limit(1);
    return tenant ?? null;
  }

  if (customDomain) {
    const [tenant] = await db
      .select()
      .from(tenants)
      .where(sql`lower(${tenants.customDomain}) = ${customDomain}`)
      .limit(1);
    if (tenant && tenant.customDomainVerifiedAt) {
      return tenant;
    }
  }

  return null;
}

export interface HostTenantBranding {
  slug: string;
  schoolName: string;
  branding: TenantBranding;
}

/**
 * Resolves public branding for the current request's bound school host (subdomain or verified custom domain),
 * so `/`, `/login`, and `/workspace` splash screens display the school's name & logo before login.
 */
export async function resolveHostTenantBranding(): Promise<HostTenantBranding | null> {
  try {
    const tenant = await resolveRequestTenant();
    if (!tenant) return null;
    const branding = await withTenantDb(tenant.id, async (tx) => {
      const [row] = await tx
        .select({
          useCustomBranding: schoolPreferences.useCustomBranding,
          brandName: schoolPreferences.brandName,
          brandLogoUrl: schoolPreferences.brandLogoUrl,
        })
        .from(schoolPreferences)
        .where(eq(schoolPreferences.tenantId, tenant.id))
        .limit(1);
      return {
        useCustomBranding: row?.useCustomBranding ?? false,
        brandName: row?.brandName ?? "",
        brandLogoUrl: row?.brandLogoUrl ?? "",
      };
    });
    return {
      slug: tenant.slug,
      schoolName: tenant.name,
      branding,
    };
  } catch {
    return null;
  }
}
