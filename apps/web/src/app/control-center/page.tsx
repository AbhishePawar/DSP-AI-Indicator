import { AdminGuard } from "@/components/auth/AdminGuard";
import { ControlCenter } from "@/components/control-center";

export default function ControlCenterPage() {
  return (
    <AdminGuard>
      <ControlCenter />
    </AdminGuard>
  );
}
