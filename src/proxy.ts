import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function getRootDomain(): string {
  return (
    process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim().toLowerCase() ||
    "edu.stacklyra.com"
  );
}

/**
 * Dedicated control-plane host (e.g. admin.edu.stacklyra.com). When set, the
 * platform admin UI/API is served ONLY there and school workspaces are never
 * served there, so the two logins can't share a host, page or cookie.
 * When unset (e.g. a *.vercel.app preview), both live on one host but on
 * separate pages: /login for schools, /platform-admin for operators.
 */
function getPlatformAdminHost(): string | null {
  return process.env.PLATFORM_ADMIN_HOST?.trim().toLowerCase() || null;
}

const PLATFORM_PATHS = ["/platform-admin", "/api/platform/", "/api/auth/platform/"];
const TENANT_PATHS = [
  "/login",
  "/signup",
  "/workspace",
  "/print",
  "/api/tenant/",
  "/api/auth/tenant/",
  "/api/saas/",
  "/apply",
  "/hire",
  "/calendar",
  "/api/public/",
];

function matches(pathname: string, prefixes: string[]): boolean {
  return prefixes.some((p) =>
    p.endsWith("/") ? pathname.startsWith(p) : pathname === p || pathname.startsWith(`${p}/`)
  );
}

function notFound(pathname: string): NextResponse {
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not found.", code: "NOT_FOUND" }, { status: 404 });
  }
  return new NextResponse("Not found", { status: 404 });
}

/**
 * Safely parses a raw Host header (rejecting commas/whitespace, supporting IPv6)
 * and prefers `host` over `x-forwarded-host` unless `TRUST_FORWARDED_HOST=true`.
 */
function parseRequestHostAndPort(request: NextRequest): { host: string; port: string } {
  const trustForwarded = process.env.TRUST_FORWARDED_HOST?.trim() === "true";
  const raw = (
    trustForwarded
      ? request.headers.get("x-forwarded-host") || request.headers.get("host")
      : request.headers.get("host") || request.headers.get("x-forwarded-host")
  )?.trim() || "";
  if (!raw || raw.includes(",") || /\s/.test(raw)) return { host: "", port: "" };
  if (raw.startsWith("[")) {
    const close = raw.indexOf("]");
    if (close <= 1) return { host: "", port: "" };
    const host = raw.slice(1, close).toLowerCase();
    const rest = raw.slice(close + 1);
    const port = rest.startsWith(":") ? rest.slice(1) : "";
    return { host, port };
  }
  const colon = raw.indexOf(":");
  if (colon >= 0) {
    return { host: raw.slice(0, colon).toLowerCase(), port: raw.slice(colon + 1) };
  }
  return { host: raw.toLowerCase(), port: "" };
}

/**
 * StackLyra Edu Zero-Trust Boundary & Host Routing Proxy (Next.js 16)
 */
export function proxy(request: NextRequest) {
  const { host, port } = parseRequestHostAndPort(request);
  const rootDomain = getRootDomain();
  const isDev = process.env.NODE_ENV !== "production";
  const pathname = request.nextUrl.pathname;
  const adminHost = getPlatformAdminHost();
  const isAdminHost =
    (isDev && host === "admin.localhost") || (adminHost !== null && host === adminHost);

  // Defense against cross-origin & cross-subdomain CSRF on mutating API calls.
  const isMutating =
    request.method === "POST" ||
    request.method === "PUT" ||
    request.method === "PATCH" ||
    request.method === "DELETE";
  if (
    isMutating &&
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/webhooks/") &&
    !pathname.startsWith("/api/public/") &&
    !pathname.startsWith("/api/cron/")
  ) {
    const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
    if (fetchSite === "cross-site") {
      return NextResponse.json(
        { error: "Cross-site state-changing request rejected.", code: "CSRF_ORIGIN_MISMATCH" },
        { status: 403 }
      );
    }

    const originHeader = request.headers.get("origin");
    const refererHeader = request.headers.get("referer");
    const checkOriginUrl = (rawUrl: string): boolean => {
      try {
        const parsed = new URL(rawUrl);
        if (!isDev && parsed.protocol !== "https:") return false;
        if (parsed.hostname.toLowerCase() !== host) return false;
        const defaultPort =
          parsed.protocol === "https:" ? "443" : parsed.protocol === "http:" ? "80" : "";
        const parsedPort = parsed.port || defaultPort;
        const expectedPort = port || defaultPort;
        if (parsedPort && expectedPort && parsedPort !== expectedPort) return false;
        return true;
      } catch {
        return false;
      }
    };

    if (originHeader) {
      if (!host || !checkOriginUrl(originHeader)) {
        return NextResponse.json(
          { error: "Cross-origin state-changing request rejected.", code: "CSRF_ORIGIN_MISMATCH" },
          { status: 403 }
        );
      }
    } else if (refererHeader) {
      if (!host || !checkOriginUrl(refererHeader)) {
        return NextResponse.json(
          { error: "Cross-origin state-changing request rejected.", code: "CSRF_ORIGIN_MISMATCH" },
          { status: 403 }
        );
      }
    } else if (fetchSite === "same-site") {
      return NextResponse.json(
        { error: "Cross-subdomain state-changing request rejected.", code: "CSRF_ORIGIN_MISMATCH" },
        { status: 403 }
      );
    } else if (request.headers.get("cookie") && fetchSite !== "same-origin") {
      // Fail closed for cookie-authenticated mutations missing Origin, Referer, and Sec-Fetch-Site: same-origin.
      return NextResponse.json(
        { error: "Missing origin headers on state-changing request.", code: "CSRF_ORIGIN_MISMATCH" },
        { status: 403 }
      );
    }
  }

  let response: NextResponse;

  if (adminHost !== null || (isDev && host === "admin.localhost")) {
    // Strict host separation is active.
    if (isAdminHost && matches(pathname, TENANT_PATHS)) {
      response = notFound(pathname);
    } else if (!isAdminHost && adminHost !== null && matches(pathname, PLATFORM_PATHS)) {
      response = notFound(pathname);
    } else if (
      isAdminHost &&
      !pathname.startsWith("/api/") &&
      !pathname.startsWith("/platform-admin") &&
      !pathname.includes(".") // static files like /icon.svg
    ) {
      // admin host root (and any page) -> control plane
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `/platform-admin${pathname === "/" ? "" : pathname}`;
      response = NextResponse.rewrite(rewriteUrl);
    } else {
      response = NextResponse.next();
    }
  } else if (
    host === `admin.${rootDomain}` &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/platform-admin")
  ) {
    // Backwards-compatible rewrite when PLATFORM_ADMIN_HOST isn't configured.
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = `/platform-admin${pathname === "/" ? "" : pathname}`;
    response = NextResponse.rewrite(rewriteUrl);
  } else {
    response = NextResponse.next();
  }

  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    pathname.startsWith("/apply/") || pathname.startsWith("/hire/")
      ? "camera=(self), microphone=(), geolocation=()"
      : "camera=(), microphone=(), geolocation=()"
  );
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "frame-src 'self' blob:",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      ...(isDev ? [] : ["upgrade-insecure-requests"]),
    ].join("; ")
  );
  if (!isDev) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains"
    );
  }

  if (
    (pathname.startsWith("/api/") && pathname !== "/api/saas/plans") ||
    matches(pathname, PLATFORM_PATHS) ||
    pathname === "/workspace" ||
    pathname.startsWith("/workspace/") ||
    pathname === "/print" ||
    pathname.startsWith("/print/")
  ) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
  }
  if (matches(pathname, PLATFORM_PATHS)) {
    // Keep the control plane out of search engines.
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
