import type {
  AnalyseRequest,
  AnalyseResponse,
  CompanyRiskPayload,
  ResearchTeamPayload,
  StageSummary,
} from "@/lib/api/compositionTypes";
import {
  mapBuffettReport,
  type BuffettReportView,
} from "@/lib/buffett-indicator";
import {
  mapBusinessEducation,
  type BusinessEducationReportView,
} from "@/lib/business-education";
import {
  mapInstitutionalExplainability,
  type InstitutionalExplainabilityFramework,
} from "@/lib/explainability";
import {
  mapInstitutionalRatings,
  type InstitutionalRatingFramework,
} from "@/lib/institutional-rating";
import {
  formatPct,
  formatScore,
  mapAnalyseResponse,
  type IntelligenceView,
} from "@/lib/intelligence/mapResponse";
import {
  mapReportTransparency,
  type ReportTransparencyView,
} from "@/lib/report-transparency";
import {
  mapValuationTransparency,
  type ValuationTransparencyView,
} from "@/lib/valuation-transparency";
import {
  mapCanonicalMoatDimensions,
  type CanonicalMoatDimensionView,
} from "./canonicalMoatDimensions";

export type StageSectionView = {
  stage: string;
  status: string;
  label: string;
  score: string;
  confidence: string;
  decision: string;
  metrics: { label: string; value: string }[];
  error: string | null;
  warnings: string[];
};

export type ResearchView = IntelligenceView & {
  ticker: string;
  company: string;
  exchange: string;
  analysedAt: string | null;
  researchTeam: ResearchTeamPayload | null;
  risk: CompanyRiskPayload | null;
  valuation: {
    intrinsicValue: string;
    currentPrice: string;
    marginOfSafety: string;
    method: string;
    confidence: string;
  };
  committee: {
    score: string;
    finalRecommendation: string;
    confidence: string;
    status: string;
    supportingReasons: string[];
    opposingReasons: string[];
  };
  financial: StageSectionView;
  businessQuality: StageSectionView;
  financialStrength: StageSectionView;
  management: StageSectionView;
  earnings: StageSectionView;
  growth: StageSectionView;
  moat: StageSectionView;
  recommendationStage: StageSectionView;
  canonicalMoatDimensions: CanonicalMoatDimensionView[];
  buffett: BuffettReportView;
  ratings: InstitutionalRatingFramework;
  explainability: InstitutionalExplainabilityFramework;
  businessEducation: BusinessEducationReportView;
  transparency: ReportTransparencyView;
  valuationTransparency: ValuationTransparencyView;
};

function findStage(
  stages: StageSummary[],
  name: string,
): StageSummary | undefined {
  return stages.find((s) => s.stage === name);
}

function textOrUnavailable(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "Unavailable";
  }
  return String(value);
}

function buildStageSection(
  stageName: string,
  summary: StageSummary | undefined,
  extraMetrics: { label: string; value: string }[] = [],
): StageSectionView {
  if (!summary) {
    return {
      stage: stageName,
      status: "unavailable",
      label: "Unavailable",
      score: "Data unavailable.",
      confidence: "Unavailable",
      decision: "Unavailable",
      metrics: extraMetrics,
      error: null,
      warnings: [],
    };
  }
  const metrics: { label: string; value: string }[] = [
    { label: "Status", value: summary.status },
    {
      label: "Score",
      value: summary.score != null ? formatScore(summary.score) : "Data unavailable.",
    },
    { label: "Label", value: textOrUnavailable(summary.label) },
    { label: "Decision", value: textOrUnavailable(summary.decision) },
    {
      label: "Confidence",
      value:
        summary.confidence != null
          ? formatPct(summary.confidence)
          : "Unavailable",
    },
    ...extraMetrics,
  ];
  return {
    stage: stageName,
    status: summary.status,
    label: textOrUnavailable(summary.label),
    score: summary.score != null ? String(summary.score) : "Data unavailable.",
    confidence:
      summary.confidence != null ? formatPct(summary.confidence) : "Unavailable",
    decision: textOrUnavailable(summary.decision),
    metrics,
    error: summary.error ?? null,
    warnings: summary.warnings ?? [],
  };
}

function formatNum(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Data unavailable.";
  }
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function mapResearchView(
  response: AnalyseResponse,
  request: AnalyseRequest,
  analysedAt: string | null = null,
): ResearchView {
  const intel = mapAnalyseResponse(response);
  const payload = response.payload ?? { ok: false };
  const stages = intel.stages;

  const financialSummary = findStage(stages, "financial");
  const bqSummary = findStage(stages, "business_quality_aggregator");
  const strengthSummary = findStage(stages, "financial_strength");
  const mgmtSummary = findStage(stages, "management_quality");
  const earningsSummary = findStage(stages, "earnings_quality");
  const growthSummary = findStage(stages, "growth_quality");
  const moatSummary = findStage(stages, "economic_moat");
  const valuationSummary = findStage(stages, "valuation");
  const recSummary = findStage(stages, "investment_recommendation");
  const committeeSummary = findStage(stages, "investment_committee");

  const signals = request.valuation_signals ?? null;
  const ivNum = signals?.intrinsic_value_per_share ?? null;
  const priceNum =
    signals?.current_market_price ?? request.current_market_price ?? null;
  const mosFraction =
    intel.marginOfSafety ?? signals?.margin_of_safety ?? null;

  const valuation = {
    intrinsicValue: formatNum(ivNum),
    currentPrice: formatNum(priceNum),
    marginOfSafety:
      mosFraction !== null
        ? formatPct(mosFraction)
        : "Data unavailable.",
    method: textOrUnavailable(valuationSummary?.label),
    confidence:
      valuationSummary?.confidence != null
        ? formatPct(valuationSummary.confidence)
        : intel.recommendationConfidence !== null
          ? formatPct(intel.recommendationConfidence)
          : "Unavailable",
  };

  const committeePayload = payload.committee_summary;
  const rawCommitteeScore =
    typeof committeePayload?.score === "number"
      ? committeePayload.score
      : committeeSummary?.score ?? null;
  const committee = {
    score:
      rawCommitteeScore !== null && Number.isFinite(rawCommitteeScore)
        ? String(rawCommitteeScore)
        : "Data unavailable.",
    finalRecommendation: textOrUnavailable(
      committeePayload?.decision ??
        committeePayload?.recommendation ??
        committeeSummary?.decision ??
        intel.committeeDecision,
    ),
    confidence:
      intel.committeeConfidence !== null
        ? formatPct(intel.committeeConfidence)
        : "Unavailable",
    status: committeeSummary?.status ?? "unavailable",
    supportingReasons:
      intel.strengths.length > 0 ? intel.strengths.slice(0, 6) : [],
    opposingReasons: [
      ...intel.weaknesses,
      ...intel.risks,
    ].slice(0, 6),
  };

  const financial = buildStageSection("financial", financialSummary);
  const businessQuality = buildStageSection(
    "business_quality_aggregator",
    bqSummary,
  );
  const financialStrength = buildStageSection(
    "financial_strength",
    strengthSummary,
  );
  const management = buildStageSection("management_quality", mgmtSummary);
  const earnings = buildStageSection("earnings_quality", earningsSummary);
  const growth = buildStageSection("growth_quality", growthSummary);
  const moat = buildStageSection("economic_moat", moatSummary);
  const recommendationStage = buildStageSection(
    "investment_recommendation",
    recSummary,
  );

  const baseDraft = {
    ...intel,
    ticker: request.ticker.trim().toUpperCase(),
    company: request.company?.trim() || request.ticker.trim().toUpperCase(),
    exchange: request.exchange?.trim() || "—",
    analysedAt,
    researchTeam: payload.research_team ?? null,
    risk: payload.risk ?? null,
    valuation,
    committee,
    financial,
    businessQuality,
    financialStrength,
    management,
    earnings,
    growth,
    moat,
    recommendationStage,
    canonicalMoatDimensions: mapCanonicalMoatDimensions(moatSummary),
  };

  const buffett = mapBuffettReport(baseDraft);
  const ratings = mapInstitutionalRatings({ ...baseDraft, buffett });
  const explainability = mapInstitutionalExplainability(ratings.modules);
  const businessEducation = mapBusinessEducation(baseDraft);

  const withEvaluations = {
    ...baseDraft,
    buffett,
    ratings,
    explainability,
    businessEducation,
  };

  const transparency = mapReportTransparency(withEvaluations);
  const valuationTransparency = mapValuationTransparency({
    ...withEvaluations,
    transparency,
  });

  return {
    ...withEvaluations,
    transparency,
    valuationTransparency,
  };
}
