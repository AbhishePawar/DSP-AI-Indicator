import type { Metadata } from "next";

import { StitchResearchHomepage } from "@/components/stitch/StitchResearchHomepage";

export const metadata: Metadata = {
  title: "Research Home",
  description: "DSP AI Indicator authenticated research workspace.",
};

export default function DashboardPage() {
  return <StitchResearchHomepage />;
}
