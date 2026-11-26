import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function getRootDomain(): string {
  return (
    process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim().toLowerCase() ||
    "edu.stacklyra.com"
  );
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

  let response: NextResponse;

  // Map admin.edu.stacklyra.com or admin.localhost -> /platform-admin
  if (
    (host === `admin.${rootDomain}` || host === "admin.localhost") &&
    !pathname.startsWith("/api/") &&
    !pathname.startsWith("/platform-admin")
  ) {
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

  if (pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
