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
 * StackLyra Edu Zero-Trust Boundary & Host Routing Middleware
 */
export function middleware(request: NextRequest) {
  const rawHost =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "";
  const host = rawHost.split(":")[0].trim().toLowerCase();
  const rootDomain = getRootDomain();
  const pathname = request.nextUrl.pathname;
  const adminHost = getPlatformAdminHost();
  const isAdminHost =
    host === "admin.localhost" || (adminHost !== null && host === adminHost);

  let response: NextResponse;

  if (adminHost !== null || host === "admin.localhost") {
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
    "camera=(), microphone=(), geolocation=()"
  );
  response.headers.set("X-StackLyra-Host", host || "localhost");

  if (pathname.startsWith("/api/") || matches(pathname, PLATFORM_PATHS)) {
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
