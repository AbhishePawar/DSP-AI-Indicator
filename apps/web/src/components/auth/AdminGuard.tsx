"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AdminAccessRestrictedView } from "@/components/stitch/AdminAccessRestrictedView";
import { useAuth } from "@/lib/auth/AuthProvider";
import { hasPlatformAdminAccess } from "@/lib/auth/rbacPolicy";

export function AdminGuard({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const pathname = usePathname();

  if (!hasPlatformAdminAccess(session)) {
    return <AdminAccessRestrictedView attemptedPath={pathname} />;
  }

  return <>{children}</>;
}
