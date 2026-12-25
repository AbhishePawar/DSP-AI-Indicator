import { AdminGuard } from "@/components/auth/AdminGuard";
import { OpsPortal } from "@/components/ops-portal/OpsPortal";

export default function OpsPage() {
  return (
    <AdminGuard>
      <OpsPortal />
    </AdminGuard>
  );
}
