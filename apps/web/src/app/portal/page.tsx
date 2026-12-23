import { AdminGuard } from "@/components/auth/AdminGuard";
import { EnterprisePortal } from "@/components/enterprise-portal";

export default function PortalPage() {
  return (
    <AdminGuard>
      <EnterprisePortal />
    </AdminGuard>
  );
}
