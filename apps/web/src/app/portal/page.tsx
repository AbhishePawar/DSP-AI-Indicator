import { AdminGuard } from "@/components/auth/AdminGuard";
import { EnterprisePortal } from "@/components/enterprise-portal/EnterprisePortal";

export default function PortalPage() {
  return (
    <AdminGuard>
      <EnterprisePortal />
    </AdminGuard>
  );
}
