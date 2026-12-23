import type { Metadata } from "next";
import { Suspense } from "react";

import { StitchPricingAuthPage } from "@/components/stitch/StitchPricingAuthPage";

export const metadata: Metadata = {
  title: "Pricing & Subscription Plans",
  description: "Compare DSP AI Indicator Research, Professional, and Enterprise plans with transparent INR and USD billing.",
};

export default function PricingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <StitchPricingAuthPage initialSection="pricing" />
    </Suspense>
  );
}
