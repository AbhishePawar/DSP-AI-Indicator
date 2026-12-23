import type { Metadata } from "next";
import { Suspense } from "react";

import { StitchCompanyComparisonView } from "@/components/stitch/StitchCompanyComparisonView";

export const metadata: Metadata = {
  title: "Compare Securities",
  description: "Compare up to four securities side-by-side in DSP AI Indicator.",
};

export default function ComparePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[var(--muted)]">Loading comparison matrix…</div>}>
      <StitchCompanyComparisonView />
    </Suspense>
  );
}
