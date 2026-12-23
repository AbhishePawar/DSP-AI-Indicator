import { AdminGuard } from "@/components/auth/AdminGuard";
import { SaasPlatform } from "@/components/saas-platform";

export default function SaasPage() {
  return (
    <AdminGuard>
      <SaasPlatform />
    </AdminGuard>
  );
}
