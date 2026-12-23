import { AdminGuard } from "@/components/auth/AdminGuard";
import { OpsPortal } from "@/components/ops-portal";

export default function OpsPage() {
  return (
    <AdminGuard>
      <OpsPortal />
    </AdminGuard>
  );
}
