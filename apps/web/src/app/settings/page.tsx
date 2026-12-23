import type { Metadata } from "next";

import { AccountSettingsView } from "@/components/stitch/AccountSettingsView";

export const metadata: Metadata = {
  title: "Account Settings",
  description: "Manage DSP AI Indicator research preferences, theme, privacy, and plan entitlements.",
};

export default function SettingsPage() {
  return <AccountSettingsView />;
}
