/**
 * Fail-closed RBAC helper for DSP AI Indicator platform administration.
 *
 * Security invariants:
 * - Only explicit platform administrator roles grant access to /admin, /ops,
 *   /saas, /control-center, and /portal.
 * - Commercial subscription tiers (research, professional, pro, institutional,
 *   enterprise) NEVER grant platform administration privileges.
 * - Synthetic preview sessions (`authMethod === "preview"`) NEVER receive
 *   platform administrator privileges.
 */

import type { Session } from "@/lib/auth/types";

export const PLATFORM_ADMIN_ROLES = new Set([
  "admin",
  "platform_admin",
  "super_admin",
  "system_admin",
]);

export const PLATFORM_ADMIN_PERMISSIONS = new Set([
  "admin:all",
  "platform:admin",
  "manage_providers",
  "manage_users",
  "ops:admin",
]);

export const RESTRICTED_ADMIN_PATHS = [
  "/admin",
  "/saas",
  "/control-center",
  "/ops",
  "/portal",
] as const;

export function hasPlatformAdminAccess(
  session: Pick<Session, "role" | "roles" | "permissions" | "authMethod"> | null | undefined,
): boolean {
  if (!session) return false;
  if (session.authMethod === "preview") return false;

  const candidateRoles = [
    session.role,
    ...(Array.isArray(session.roles) ? session.roles : []),
  ]
    .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
    .map((r) => r.trim().toLowerCase());

  if (candidateRoles.some((r) => PLATFORM_ADMIN_ROLES.has(r))) {
    return true;
  }

  const permissions = (Array.isArray(session.permissions) ? session.permissions : [])
    .filter((p): p is string => typeof p === "string")
    .map((p) => p.trim().toLowerCase());

  return permissions.some((p) => PLATFORM_ADMIN_PERMISSIONS.has(p));
}

export function isRestrictedAdminPath(pathname: string): boolean {
  const clean = pathname.trim().replace(/\/+$/, "") || "/";
  return RESTRICTED_ADMIN_PATHS.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
  );
}

export const isAdminRestrictedPath = isRestrictedAdminPath;
export const hasVerifiedAdminAccess = hasPlatformAdminAccess;

