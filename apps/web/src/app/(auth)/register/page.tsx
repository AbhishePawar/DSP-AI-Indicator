import type { Metadata } from "next";
import { Suspense } from "react";

import { StitchPricingAuthPage } from "@/components/stitch/StitchPricingAuthPage";

export const metadata: Metadata = {
  title: "Create Account",
  description: "Create a free DSP AI Indicator research account.",
};

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <StitchPricingAuthPage initialSection="register" />
    </Suspense>
  );
}
