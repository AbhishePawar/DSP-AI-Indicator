import type { Metadata } from "next";

import { StitchMultiAssetScreener } from "@/components/stitch/StitchMultiAssetScreener";

export const metadata: Metadata = {
  title: "Multi-Asset Screener",
  description: "Screen equities, banks, mutual funds, and ETFs with DSP AI Indicator.",
};

export default function ScreeningPage() {
  return <StitchMultiAssetScreener />;
}
