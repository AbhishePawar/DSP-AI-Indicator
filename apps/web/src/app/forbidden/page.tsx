"use client";

import { AdminAccessRestrictedView } from "@/components/auth/AdminAccessRestrictedView";

export default function ForbiddenPage() {
  return <AdminAccessRestrictedView attemptedPath="/admin" />;
}
