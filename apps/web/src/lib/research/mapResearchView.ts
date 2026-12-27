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
  /** Live pipeline enrichment fields (optional for backwards compatibility). */
  sector?: string | null;
  industry?: string | null;
  about?: string | null;
  assetClass?: string | null;
  currency?: string | null;
  reportingBasis?: string | null;
  unitScale?: string | null;
  serverValuation?: {
    applicable?: boolean;
    authorization_status?: "authorized" | "provisional" | "unavailable";
    methodology?: string;
    intrinsic_value_per_share?: number | null;
    current_market_price?: number | null;
    margin_of_safety?: number | null;
    valuation_band?: string;
    assumptions?: string[];
    limitations?: string[];
    confidence?: number;
    breakdown?: {
      authorization_status?: "authorized" | "provisional" | "unavailable";
      base_period?: string | null;
      fcf_history?: Array<{ period: string; basic_fcf: number; net_capex_fcf: number | null }>;
      base_fcf?: number | null;
      stage1_growth_pct?: number | null;
      wacc_pct?: number | null;
      cost_of_equity_pct?: number | null;
      after_tax_cost_of_debt_pct?: number | null;
      company_beta?: number | null;
      risk_free_rate_pct?: number | null;
      equity_risk_premium_pct?: number | null;
      debt_weight_pct?: number | null;
      terminal_growth_pct?: number | null;
      explicit_pv_per_share?: number | null;
      terminal_pv_per_share?: number | null;
      enterprise_value_per_share?: number | null;
      cash_per_share?: number | null;
      debt_per_share?: number | null;
      net_cash_per_share?: number | null;
      diluted_shares_display?: string | null;
      final_intrinsic_value?: number | null;
      sensitivity_matrix?: Array<{ wacc_pct: number; growth_pct: number; intrinsic_value: number }>;
      constant_disclosures?: string[];
    } | null;
  } | null;
  scoringAudit?: {
    asset_class?: string;
    eligibility_status?: "complete" | "provisional" | "unavailable";
    coverage_pct?: number;
    confidence_cap?: number;
    required_dimensions?: string[];
    available_dimensions?: string[];
    missing_dimensions?: string[];
    pillars?: Array<{
      pillar: string;
      weight: number;
      formula: string;
      threshold: string;
      required_inputs: string[];
      available_inputs: string[];
      missing_inputs: string[];
      score: number | null;
      contribution: number | null;
      status: "computed" | "provisional" | "unavailable";
    }>;
    methodology_note?: string;
  } | null;
  quarterlyResults?: Array<Record<string, unknown>>;
  qualitativeResearch?: {
    pros?: string[];
    cons?: string[];
    recent_announcements?: Array<{ label: string; url: string }>;
    annual_reports?: Array<{ label: string; url: string }>;
    credit_ratings?: Array<{ label: string; url: string }>;
    concalls_presentations?: Array<{ label: string; url: string }>;
  } | null;
  runtimeArchitecture?: Record<string, unknown> | null;
  computedMetrics?: Record<string, unknown> | null;
  sectorMetrics?: Record<string, unknown> | null;
  efficiencyRatios?: Array<Record<string, unknown>>;
  scheduleBreakdown?: Record<string, unknown> | null;
  peerComparison?: {
    peer_group_name?: string | null;
    kpi_columns?: string[];
    target_kpis?: Array<{
      short_label: string;
      full_label: string;
      value_text: string;
      numeric_value: number | null;
      period_label: string | null;
      source_url: string | null;
    }>;
    peers?: Array<{
      company_name: string;
      is_target: boolean;
      positioning_tag?: string | null;
      positioning_note?: string | null;
      cmp: number | null;
      pe: number | null;
      market_cap_cr: number | null;
      div_yield_pct: number | null;
      np_qtr_cr?: number | null;
      qtr_profit_var_pct: number | null;
      sales_qtr_cr?: number | null;
      qtr_sales_var_pct: number | null;
      roce_pct: number | null;
      sector_kpis: Record<string, string>;
    }>;
  } | null;
  documentAnalysis?: {
    documents_analyzed?: number;
    primary_credit_rating?: string | null;
    primary_rating_agency?: string | null;
    consolidated_metrics?: Record<string, string | number | null>;
    key_drivers?: string[];
    key_risks?: string[];
    liquidity_summary?: string | null;
    documents?: Array<{
      title: string;
      agency_or_source: string;
      url: string;
      status: string;
      credit_rating: string | null;
      rating_outlook: string | null;
      liquidity_summary: string | null;
      key_drivers: string[];
      key_risks: string[];
    }>;
  } | null;
  indiaApi?: Record<string, unknown> | null;
  marketSnapshot?: Record<string, unknown> | null;
  shareholding?: Array<Record<string, unknown>>;
  mutualFund?: Record<string, unknown> | null;
  periodsSummary?: Array<Record<string, unknown>>;
  narrativeSections?: Record<string, string | null> | null;
  citations?: string[];
  evidenceAudit?: Record<string, unknown> | null;
  aiContextAudit?: Record<string, unknown> | null;
  pipelineTrace?: Array<Record<string, unknown>>;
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
    ...(Array.isArray(summary.metrics) ? summary.metrics : []),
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
  const serverVal =
    payload.server_valuation && typeof payload.server_valuation === "object"
      ? (payload.server_valuation as NonNullable<ResearchView["serverValuation"]>)
      : null;

  const identityObj =
    payload.identity && typeof payload.identity === "object"
      ? (payload.identity as Record<string, unknown>)
      : null;
  const resolvedCurrency =
    typeof identityObj?.currency === "string" && identityObj.currency.trim()
      ? identityObj.currency.trim()
      : null;

  const ivNum =
    signals?.intrinsic_value_per_share ??
    (typeof serverVal?.intrinsic_value_per_share === "number"
      ? serverVal.intrinsic_value_per_share
      : null);
  const priceNum =
    signals?.current_market_price ??
    request.current_market_price ??
    (typeof serverVal?.current_market_price === "number"
      ? serverVal.current_market_price
      : null);
  const mosFraction =
    intel.marginOfSafety ??
    signals?.margin_of_safety ??
    (typeof serverVal?.margin_of_safety === "number"
      ? serverVal.margin_of_safety
      : null);

  const valuation = {
    intrinsicValue:
      ivNum !== null
        ? resolvedCurrency
          ? `${resolvedCurrency} ${formatNum(ivNum)}`
          : formatNum(ivNum)
        : "Data unavailable.",
    currentPrice:
      priceNum !== null
        ? resolvedCurrency
          ? `${resolvedCurrency} ${formatNum(priceNum)}`
          : formatNum(priceNum)
        : "Data unavailable.",
    marginOfSafety:
      mosFraction !== null
        ? formatPct(mosFraction)
        : "Data unavailable.",
    method: textOrUnavailable(serverVal?.methodology ?? valuationSummary?.label),
    confidence:
      valuationSummary?.confidence != null
        ? formatPct(valuationSummary.confidence)
        : typeof serverVal?.confidence === "number"
          ? formatPct(serverVal.confidence)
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

  const resolvedCompanyName =
    typeof identityObj?.company_name === "string" &&
    identityObj.company_name.trim() &&
    identityObj.company_name.trim().toUpperCase() !== request.ticker.trim().toUpperCase()
      ? identityObj.company_name.trim()
      : request.company?.trim() || request.ticker.trim().toUpperCase();
  const resolvedExchange =
    typeof identityObj?.exchange === "string" && identityObj.exchange.trim()
      ? identityObj.exchange.trim()
      : request.exchange?.trim() || "—";

  const baseDraft = {
    ...intel,
    ticker: request.ticker.trim().toUpperCase(),
    company: resolvedCompanyName,
    exchange: resolvedExchange,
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
    sector: typeof identityObj?.sector === "string" ? identityObj.sector : null,
    industry: typeof identityObj?.industry === "string" ? identityObj.industry : null,
    about: typeof identityObj?.about === "string" ? identityObj.about : null,
    assetClass:
      typeof identityObj?.asset_class === "string" ? identityObj.asset_class : null,
    currency: resolvedCurrency,
    reportingBasis:
      typeof identityObj?.reporting_basis === "string"
        ? identityObj.reporting_basis
        : null,
    unitScale:
      typeof identityObj?.unit_scale === "string" ? identityObj.unit_scale : null,
    serverValuation: serverVal,
    scoringAudit:
      payload.scoring_audit && typeof payload.scoring_audit === "object"
        ? (payload.scoring_audit as NonNullable<ResearchView["scoringAudit"]>)
        : null,
    quarterlyResults: Array.isArray(payload.quarterly_results)
      ? (payload.quarterly_results as Array<Record<string, unknown>>)
      : [],
    qualitativeResearch:
      payload.qualitative_research && typeof payload.qualitative_research === "object"
        ? (payload.qualitative_research as NonNullable<ResearchView["qualitativeResearch"]>)
        : null,
    runtimeArchitecture:
      payload.runtime_architecture && typeof payload.runtime_architecture === "object"
        ? (payload.runtime_architecture as Record<string, unknown>)
        : null,
    computedMetrics:
      payload.computed_metrics && typeof payload.computed_metrics === "object"
        ? (payload.computed_metrics as Record<string, unknown>)
        : null,
    sectorMetrics:
      payload.sector_metrics && typeof payload.sector_metrics === "object"
        ? (payload.sector_metrics as Record<string, unknown>)
        : null,
    efficiencyRatios: Array.isArray(payload.efficiency_ratios)
      ? (payload.efficiency_ratios as Array<Record<string, unknown>>)
      : [],
    scheduleBreakdown:
      payload.schedule_breakdown && typeof payload.schedule_breakdown === "object"
        ? (payload.schedule_breakdown as Record<string, unknown>)
        : null,
    peerComparison:
      payload.peer_comparison && typeof payload.peer_comparison === "object"
        ? (payload.peer_comparison as NonNullable<ResearchView["peerComparison"]>)
        : null,
    documentAnalysis:
      payload.document_analysis && typeof payload.document_analysis === "object"
        ? (payload.document_analysis as NonNullable<ResearchView["documentAnalysis"]>)
        : null,
    indiaApi:
      payload.india_api && typeof payload.india_api === "object"
        ? (payload.india_api as Record<string, unknown>)
        : null,
    marketSnapshot:
      payload.market && typeof payload.market === "object"
        ? (payload.market as Record<string, unknown>)
        : null,
    shareholding: Array.isArray(payload.shareholding)
      ? (payload.shareholding as Array<Record<string, unknown>>)
      : [],
    mutualFund:
      payload.mutual_fund && typeof payload.mutual_fund === "object"
        ? (payload.mutual_fund as Record<string, unknown>)
        : null,
    periodsSummary: Array.isArray(payload.periods_summary)
      ? (payload.periods_summary as Array<Record<string, unknown>>)
      : [],
    narrativeSections:
      payload.narrative_sections && typeof payload.narrative_sections === "object"
        ? (payload.narrative_sections as Record<string, string | null>)
        : null,
    citations: Array.isArray(payload.citations)
      ? (payload.citations as string[])
      : [],
    evidenceAudit:
      payload.evidence_audit && typeof payload.evidence_audit === "object"
        ? (payload.evidence_audit as Record<string, unknown>)
        : null,
    aiContextAudit:
      payload.ai_context_audit && typeof payload.ai_context_audit === "object"
        ? (payload.ai_context_audit as Record<string, unknown>)
        : null,
    pipelineTrace: Array.isArray(payload.trace)
      ? (payload.trace as Array<Record<string, unknown>>)
      : [],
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
