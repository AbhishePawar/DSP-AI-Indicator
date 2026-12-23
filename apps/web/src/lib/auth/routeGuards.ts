/** Route protection rules — EPIC-008 auth model + unified DSP Stitch routes. */

export const PUBLIC_ROUTE_PREFIXES = [
  "/dashboard",
  "/companies",
  "/research",
  "/analysis",
  "/screening",
  "/compare",
] as const;

export const PROTECTED_ROUTE_PREFIXES = [
  "/portfolio",
  "/copilot",
  "/diagnostics",
  "/profile",
  "/settings",
  "/reports",
  "/admin",
  "/saas",
  "/control-center",
  "/ops",
  "/portal",
] as const;

export const AUTH_PUBLIC_PATHS = [
  "/login",
  "/signup",
  "/register",
  "/invite",
  "/oauth/callback",
  "/mobile-login",
  "/email-login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/verification-pending",
  "/session-expired",
  "/unauthorized",
  "/forbidden",
  "/logout",
] as const;

/** Public website & read-only shared report routes — no authenticated workspace sidebar. */
export const MARKETING_PUBLIC_PATHS = [
  "/",
  "/about",
  "/contact",
  "/pricing",
  "/faq",
  "/blog",
  "/r",
] as const;

function isSafeRedirectPath(path: string): boolean {
  if (!path.startsWith("/")) return false;
  const rest = path.slice(1);
  return !rest.startsWith("/") && !rest.startsWith("\\");
}

export function normalizePath(pathname: string): string {
  if (!pathname) return "/dashboard";
  const trimmed = pathname.trim();
  if (trimmed === "/") return "/dashboard";
  if (!isSafeRedirectPath(trimmed)) return "/dashboard";
  return trimmed.endsWith("/") && trimmed.length > 1
    ? trimmed.slice(0, -1)
    : trimmed;
}

/** Strip trailing slash without remapping `/` to dashboard (public homepage). */
export function canonicalizePath(pathname: string): string {
  if (!pathname) return "/";
  if (pathname === "/") return "/";
  return pathname.endsWith("/") && pathname.length > 1
    ? pathname.slice(0, -1)
    : pathname;
}

export function isMarketingPath(pathname: string): boolean {
  const path = canonicalizePath(pathname);
  return MARKETING_PUBLIC_PATHS.some(
    (route) => path === route || (route !== "/" && path.startsWith(`${route}/`)),
  );
}

export function isAuthPublicPath(pathname: string): boolean {
  if (isMarketingPath(pathname)) return true;
  const path = normalizePath(pathname);
  return AUTH_PUBLIC_PATHS.some(
    (route) => path === route || path.startsWith(`${route}/`),
  );
}

export function isPublicRoute(pathname: string): boolean {
  if (isMarketingPath(pathname)) return true;
  const path = normalizePath(pathname);
  if (isAuthPublicPath(path)) return true;
  return PUBLIC_ROUTE_PREFIXES.some(
    (route) => path === route || path.startsWith(`${route}/`),
  );
}

export function isProtectedRoute(pathname: string): boolean {
  const path = normalizePath(pathname);
  return PROTECTED_ROUTE_PREFIXES.some(
    (route) => path === route || path.startsWith(`${route}/`),
  );
}

export function requiresAuth(pathname: string): boolean {
  return isProtectedRoute(pathname);
}

export function loginRedirectUrl(nextPath: string, expired = false): string {
  const next = encodeURIComponent(normalizePath(nextPath));
  return expired ? `/login?expired=1&next=${next}` : `/login?next=${next}`;
}
