import type { Metadata } from "next";

import { StitchPublicLandingPage } from "@/components/stitch/StitchPublicLandingPage";

export const metadata: Metadata = {
  title: "DSP AI Indicator — Complex Analysis. Made Simple.",
  description:
    "Institutional-grade fundamental equity research, forensic accounting checks, Buffett-quality scoring, DCF valuation, and multi-asset screening.",
};

export default function HomePage() {
  return <StitchPublicLandingPage />;
}
