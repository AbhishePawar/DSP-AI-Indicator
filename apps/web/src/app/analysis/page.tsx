"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";

function AnalysisSkeleton() {
  return (
    <main className="min-h-screen bg-[var(--bg)] px-6 py-10">
      <div className="mx-auto max-w-5xl animate-pulse space-y-6">
        <div className="h-7 w-48 rounded-lg bg-[var(--surface-2)]" />
        <div className="h-28 rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-44 rounded-3xl border border-[var(--border)] bg-[var(--surface)]" />
      </div>
    </main>
  );
}

const CompanyAnalysisWorkspace = dynamic(
  () =>
    import("@/components/company-analysis/CompanyAnalysisWorkspace").then(
      (m) => m.CompanyAnalysisWorkspace,
    ),
  {
    loading: () => <AnalysisSkeleton />,
  },
);

export default function AnalysisRoute() {
  return (
    <Suspense fallback={<AnalysisSkeleton />}>
      <CompanyAnalysisWorkspace />
    </Suspense>
  );
}
