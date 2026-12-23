import type { Metadata } from "next";

import { AdminAccessRestrictedView } from "@/components/stitch/AdminAccessRestrictedView";

export const metadata: Metadata = {
  title: "Access Restricted",
  description: "Platform administrator authorization is required for this route.",
};

export default function ForbiddenPage() {
  return <AdminAccessRestrictedView attemptedPath="/forbidden" />;
}
