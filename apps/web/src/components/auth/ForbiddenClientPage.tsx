"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { AdminAccessRestrictedView } from "@/components/auth/AdminAccessRestrictedView";
import { Skeleton } from "@/components/ds";
import { useAuth } from "@/lib/auth/AuthProvider";
import { loginRedirectUrl } from "@/lib/auth/routeGuards";

export function ForbiddenClientPage() {
  const router = useRouter();
  const { status, session } = useAuth();

  useEffect(() => {
    if (
      status === "restoring" ||
      status === "loading" ||
      status === "refreshing"
    ) {
      return;
    }
    if (status === "expired") {
      router.replace(loginRedirectUrl("/admin", true));
      return;
    }
    if (!session) {
      router.replace(loginRedirectUrl("/admin"));
    }
  }, [status, session, router]);

  if (
    status === "restoring" ||
    status === "loading" ||
    status === "refreshing" ||
    !session ||
    status === "expired"
  ) {
    return (
      <div
        className="mx-auto max-w-[680px] space-y-3 p-6"
        aria-busy="true"
        aria-label="Verifying account session"
      >
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  return <AdminAccessRestrictedView attemptedPath="/admin" />;
}
