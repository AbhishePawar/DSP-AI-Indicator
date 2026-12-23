import type { Metadata } from "next";

import { AdminGuard } from "@/components/auth/AdminGuard";
import { StitchAdminDashboard } from "@/components/stitch/StitchAdminDashboard";

export const metadata: Metadata = {
  title: "Admin Control Plane",
  description: "DSP AI Indicator platform administration and API provider management.",
};

export default function AdminPage() {
  return (
    <AdminGuard>
      <StitchAdminDashboard />
    </AdminGuard>
  );
}
