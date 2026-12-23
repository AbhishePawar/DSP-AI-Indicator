import type { Metadata } from "next";
import { Suspense } from "react";

import { StitchPricingAuthPage } from "@/components/stitch/StitchPricingAuthPage";

export const metadata: Metadata = {
  title: "Sign In",
  description: "Sign in to DSP AI Indicator via Google OAuth or verified account credentials.",
};

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg)]" />}>
      <StitchPricingAuthPage initialSection="login" />
    </Suspense>
  );
}
