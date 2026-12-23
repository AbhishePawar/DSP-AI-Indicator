import type { Metadata } from "next";
import { Suspense } from "react";

import { StitchCompanyComparisonView } from "@/components/stitch/StitchCompanyComparisonView";

export const metadata: Metadata = {
  title: "Side-by-Side Security Comparison",
  description: "Compare up to four securities across valuation, profitability, moat, and forensic metrics.",
};

export default function AnalysisComparePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[var(--muted)]">Loading comparison matrix…</div>}>
      <StitchCompanyComparisonView />
    </Suspense>
  );
}
