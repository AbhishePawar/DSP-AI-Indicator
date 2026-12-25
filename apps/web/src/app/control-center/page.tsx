import { AdminGuard } from "@/components/auth/AdminGuard";
import { ControlCenter } from "@/components/control-center/ControlCenter";

export default function ControlCenterPage() {
  return (
    <AdminGuard>
      <ControlCenter />
    </AdminGuard>
  );
}
