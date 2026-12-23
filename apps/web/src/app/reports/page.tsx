import type { Metadata } from "next";

import { StitchSavedReportsView } from "@/components/stitch/StitchSavedReportsView";

export const metadata: Metadata = {
  title: "Saved Reports & Shared Briefs",
  description: "Access your DSP AI Indicator saved research library and manage public report sharing links.",
};

export default function ReportsPage() {
  return <StitchSavedReportsView />;
}
