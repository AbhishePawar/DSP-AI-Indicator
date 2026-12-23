"use client";

import { Suspense } from "react";
import { StitchPricingAuthPage } from "@/components/marketing/StitchPricingAuthPage";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <StitchPricingAuthPage defaultView="login" />
    </Suspense>
  );
}
