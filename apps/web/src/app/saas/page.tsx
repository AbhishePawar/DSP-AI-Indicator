import { AdminGuard } from "@/components/auth/AdminGuard";
import { SaasPlatform } from "@/components/saas-platform/SaasPlatform";

export default function SaasPage() {
  return (
    <AdminGuard>
      <SaasPlatform />
    </AdminGuard>
  );
}
