import type { Metadata } from "next";

import { StitchPublicSharedReportView } from "@/components/stitch/StitchPublicSharedReportView";
import { getSharedReportStatus } from "@/lib/reports/sharedReportStore";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const result = getSharedReportStatus(token);
  if (result.status !== "ok") {
    return {
      title: "Shared Research Report",
      robots: { index: false, follow: false },
    };
  }
  return {
    title: result.report.title,
    description: result.report.executiveSummary.slice(0, 160),
    robots: { index: false, follow: false },
  };
}

export default async function PublicSharedReportPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const result = getSharedReportStatus(token);

  return (
    <StitchPublicSharedReportView
      status={result.status}
      report={result.status === "ok" ? result.report : null}
    />
  );
}
