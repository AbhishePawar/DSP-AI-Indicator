"use client";

import { Suspense } from "react";
import { StitchPricingAuthPage } from "@/components/marketing/StitchPricingAuthPage";

export default function PricingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <StitchPricingAuthPage defaultView="pricing" />
    </Suspense>
  );
}
