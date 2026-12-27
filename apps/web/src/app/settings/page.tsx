import type { Metadata } from "next";
import dynamic from "next/dynamic";

import { WorkspaceSkeleton } from "@/components/ui/WorkspaceSkeleton";

export const metadata: Metadata = {
  title: "Account Settings",
  description: "Manage DSP AI Indicator research preferences, theme, privacy, and plan entitlements.",
};

const AccountSettingsView = dynamic(
  () =>
    import("@/components/stitch/AccountSettingsView").then(
      (m) => m.AccountSettingsView,
    ),
  {
    loading: () => <WorkspaceSkeleton />,
  },
);

export default function SettingsPage() {
  return <AccountSettingsView />;
}
