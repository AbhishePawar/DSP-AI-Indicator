import { FRONTEND_FOUNDATION_VERSION } from "@/foundation";
import { formatPct } from "@/lib/intelligence/mapResponse";
import type { ResearchView } from "@/lib/research/mapResearchView";

export type ReportTransparencyView = {
  kind: "report_transparency";
  disclaimer: string;
  analysisDate: string;
  reportId: string;
  confidence: string;
  analysisVersions: {
    frontend: string;
    backend: string;
    buffettFramework: string;
    institutionalRatingFramework: string;
  };
  company: {
    name: string;
    exchange: string;
    symbol: string;
  };
  dataInformation: {
    primaryDataSource: string;
    financialPeriodUsed: string;
    latestAvailableDataDate: string;
    dataFreshness: string;
  };
  transparency: {
    analysisType: string;
    methodology: string;
    pipelineVersion: string;
    recommendationEngineVersion: string;
  };
  qualityBadges: Array<{ id: string; label: string }>;
};

const DISCLAIMER =
  "Report metadata is derived strictly from /api/v1/analyse outputs and session context. Missing provenance stays Data unavailable. Research Mode — not investment advice.";

export function mapReportTransparency(
  view: Omit<ResearchView, "transparency" | "valuationTransparency">,
  opts?: { marketStatus?: string },
): ReportTransparencyView {
  const recEngineVersion =
    view.packageVersions.investment_recommendation ??
    view.packageVersions.recommendation ??
    "Data unavailable.";

  const qualityBadges: Array<{ id: string; label: string }> = [
    {
      id: "research-mode",
      label: "Research Mode (Thin Client)",
    },
    {
      id: "pipeline-status",
      label: view.ok ? "Pipeline Succeeded" : "Pipeline Partial",
    },
    {
      id: "provenance",
      label: view.provenancePersisted
        ? "Provenance Persisted"
        : "Session Provenance",
    },
  ];

  if (opts?.marketStatus) {
    qualityBadges.push({
      id: "market-status",
      label: `Market Feed: ${opts.marketStatus}`,
    });
  }

  return {
    kind: "report_transparency",
    disclaimer: DISCLAIMER,
    analysisDate: view.analysedAt ?? "Data unavailable.",
    reportId:
      view.auditReference ??
      view.analysisId ??
      view.correlationId ??
      "Data unavailable.",
    confidence:
      view.recommendationConfidence !== null
        ? formatPct(view.recommendationConfidence)
        : "Unavailable",
    analysisVersions: {
      frontend: FRONTEND_FOUNDATION_VERSION,
      backend: view.platformVersion ?? "Data unavailable.",
      buffettFramework: view.buffett.kind,
      institutionalRatingFramework: view.ratings.kind,
    },
    company: {
      name: view.company,
      exchange: view.exchange,
      symbol: view.ticker,
    },
    dataInformation: {
      primaryDataSource: "DSP FastAPI /api/v1/analyse",
      financialPeriodUsed: "Latest available period on server",
      latestAvailableDataDate: view.analysedAt ?? "Data unavailable.",
      dataFreshness: opts?.marketStatus
        ? `Quote status: ${opts.marketStatus}`
        : view.analysedAt
          ? "Session snapshot"
          : "Data unavailable.",
    },
    transparency: {
      analysisType: "Multi-stage composition pipeline",
      methodology: "Server-authoritative stage summaries",
      pipelineVersion: view.pipelineVersion ?? "Data unavailable.",
      recommendationEngineVersion: recEngineVersion,
    },
    qualityBadges,
  };
}
