import { NextResponse, type NextRequest } from "next/server";

import { isAdminRestrictedPath } from "@/lib/auth/rbacPolicy";
import { loginRedirectUrl } from "@/lib/auth/routeGuards";

const SESSION_COOKIE_NAMES = ["dsp_session", "dsp_access_token", "session_id"];

function hasServerSessionCookie(request: NextRequest): boolean {
  return SESSION_COOKIE_NAMES.some((name) => {
    const val = request.cookies.get(name)?.value;
    return typeof val === "string" && val.trim().length > 0;
  });
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isAdminRoute = isAdminRestrictedPath(pathname);
  const isSensitiveRoute =
    isAdminRoute || pathname === "/settings" || pathname.startsWith("/settings/") || pathname === "/forbidden";

  // Server-side cookie session enforcement for production cookie-mode deployments.
  // In isolated preview or bearer-token deployments, AdminGuard + backend APIs enforce RBAC.
  if (
    isAdminRoute &&
    process.env.DSP_ENFORCE_SERVER_SESSION_COOKIE === "true" &&
    !hasServerSessionCookie(request)
  ) {
    const target = new URL(loginRedirectUrl(pathname), request.url);
    return NextResponse.redirect(target);
  }

  const response = NextResponse.next();

  if (isSensitiveRoute) {
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    response.headers.set("Pragma", "no-cache");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }

  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/saas/:path*",
    "/control-center/:path*",
    "/ops/:path*",
    "/portal/:path*",
    "/settings/:path*",
    "/forbidden",
  ],
};
