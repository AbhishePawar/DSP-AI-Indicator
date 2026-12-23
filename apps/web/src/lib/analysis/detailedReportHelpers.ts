/**
 * Pure mapper transforming ResearchView + MarketQuotePayload + FinancialStatementsPayload
 * into the authoritative 17-Section DSP Financial Research Report structure.
 * Never fabricates missing numbers — unavailable fields stay explicitly labeled.
 */

import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import type { ResearchView } from "@/lib/research/mapResearchView";

export type ReportSectionItem = {
  number: string;
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  notes: string[];
};

export function extractNumericHealthScore(view: ResearchView): number | null {
  const candidates = [
    view.committee?.score,
    view.financial?.score,
    view.businessQuality?.score,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const match = String(raw).match(/(\d+(?:\.\d+)?)/);
    if (match) {
      const parsed = Number.parseFloat(match[1]!);
      if (Number.isFinite(parsed)) {
        return parsed <= 10 ? Math.round(parsed * 10) : Math.min(100, Math.round(parsed));
      }
    }
  }
  return null;
}

export function extractReferencePrice(
  view: ResearchView,
  marketQuote?: MarketQuotePayload | null,
): number | null {
  const quoteFields = marketQuote?.fields as Record<string, unknown> | undefined;
  const rawQuote = quoteFields?.current_price;
  if (typeof rawQuote === "number" && Number.isFinite(rawQuote) && rawQuote > 0) {
    return rawQuote;
  }
  const match = String(view.valuation?.currentPrice ?? "").match(/(\d+(?:,\d+)*(?:\.\d+)?)/);
  if (match) {
    const parsed = Number.parseFloat(match[1]!.replace(/,/g, ""));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function buildSeventeenSections(
  view: ResearchView,
  marketQuote?: MarketQuotePayload | null,
  financialStatements?: FinancialStatementsPayload | null,
): ReportSectionItem[] {
  const healthScore = extractNumericHealthScore(view);
  const quoteFields = (marketQuote?.fields ?? {}) as Record<string, unknown>;
  const currency = typeof quoteFields.currency === "string" ? quoteFields.currency : "INR";
  const priceText =
    typeof quoteFields.current_price === "number"
      ? `${currency} ${quoteFields.current_price.toLocaleString("en-IN")}`
      : view.valuation.currentPrice || "Data unavailable";

  const statementsSummary = financialStatements
    ? "Structured financial statements payload received from backend."
    : "Detailed historical statement line items are unavailable in the current payload.";

  const supporting = view.committee.supportingReasons ?? [];
  const opposing = view.committee.opposingReasons ?? [];
  const stageCount = [
    view.financial,
    view.businessQuality,
    view.financialStrength,
    view.management,
    view.earnings,
    view.growth,
    view.moat,
    view.recommendationStage,
  ].filter((s) => s.status !== "unavailable").length;

  return [
    {
      number: "01",
      id: "executive-summary",
      title: "Executive Thesis & Investment Verdict",
      subtitle: "Synthesized DSP committee conclusion & confidence",
      summary:
        supporting[0] ||
        `Structured evaluation for ${view.company} (${view.ticker}) compiled by the DSP AI Indicator analytical pipeline.`,
      metrics: [
        { label: "Committee Verdict", value: view.committee.finalRecommendation || "Unavailable" },
        { label: "Financial Health Score", value: healthScore !== null ? `${healthScore} / 100` : "Data unavailable" },
        { label: "Confidence", value: view.committee.confidence || "Unavailable" },
        { label: "Reference Price", value: priceText },
      ],
      notes: supporting,
    },
    {
      number: "02",
      id: "business-model",
      title: "Business Model & Revenue Architecture",
      subtitle: "Core economic engine and unit economics",
      summary: `Business model and economic overview for ${view.company} (${view.exchange || "Primary Listing"}).`,
      metrics: [
        { label: "Ticker", value: view.ticker },
        { label: "Exchange", value: view.exchange || "Unspecified" },
        { label: "Business Quality", value: view.businessQuality.score },
      ],
      notes: [],
    },
    {
      number: "03",
      id: "financial-health-score",
      title: "Financial Health Score Decomposition",
      subtitle: "Composite profitability, solvency, and efficiency score",
      summary: `Composite financial assessment status: ${view.financial.label} (${view.financial.decision}).`,
      metrics: view.financial.metrics.slice(0, 6),
      notes: view.financial.warnings,
    },
    {
      number: "04",
      id: "buffett-quality",
      title: "Buffett-Quality & Capital Allocation Framework",
      subtitle: "Return on capital durability and owner-earnings discipline",
      summary:
        "Evaluates durable ROE/ROCE, reinvestment runway, free-cash-flow discipline, and conservative balance sheet stewardship.",
      metrics: [
        { label: "Buffett Verdict", value: view.buffett?.verdict || "Data unavailable" },
        { label: "Quality Stage", value: view.businessQuality.label },
        { label: "Confidence", value: view.businessQuality.confidence },
      ],
      notes: [],
    },
    {
      number: "05",
      id: "economic-moat",
      title: "Economic Moat & Competitive Advantage",
      subtitle: "Canonical moat dimensions and switching barriers",
      summary: `Moat assessment: ${view.moat.decision} (Score: ${view.moat.score}).`,
      metrics:
        view.canonicalMoatDimensions.length > 0
          ? view.canonicalMoatDimensions.slice(0, 6).map((d) => ({
              label: d.name,
              value: d.displayRating || "N/A",
            }))
          : view.moat.metrics.slice(0, 5),
      notes: view.moat.warnings,
    },
    {
      number: "06",
      id: "profitability-margins",
      title: "Profitability, Margins & Operating Leverage",
      subtitle: "Earnings quality and margin stability",
      summary: `Earnings quality verdict: ${view.earnings.decision} (${view.earnings.label}).`,
      metrics: view.earnings.metrics.slice(0, 5),
      notes: view.earnings.warnings,
    },
    {
      number: "07",
      id: "growth-trajectory",
      title: "Revenue & Earnings Growth Trajectory",
      subtitle: "Historical compounding and reinvestment runway",
      summary: `Growth assessment: ${view.growth.decision} (Score: ${view.growth.score}).`,
      metrics: view.growth.metrics.slice(0, 5),
      notes: view.growth.warnings,
    },
    {
      number: "08",
      id: "balance-sheet-solvency",
      title: "Balance Sheet Strength, Debt & Liquidity",
      subtitle: "Leverage coverage and downside resilience",
      summary: `Financial strength status: ${view.financialStrength.decision}.`,
      metrics: view.financialStrength.metrics.slice(0, 5),
      notes: view.financialStrength.warnings,
    },
    {
      number: "09",
      id: "cash-flow-conversion",
      title: "Cash Flow Conversion & Free Cash Flow Quality",
      subtitle: "Operating cash flow vs accounting net profit",
      summary: statementsSummary,
      metrics: [
        { label: "Earnings Stage", value: view.earnings.score },
        { label: "Financial Stage", value: view.financial.score },
      ],
      notes: [],
    },
    {
      number: "10",
      id: "forensic-governance",
      title: "Forensic Accounting & Corporate Governance",
      subtitle: "Earnings manipulation signals, related-party & management alignment",
      summary: `Management & governance evaluation: ${view.management.decision} (${view.management.label}).`,
      metrics: view.management.metrics.slice(0, 5),
      notes: view.management.warnings,
    },
    {
      number: "11",
      id: "historical-statements",
      title: "Historical Financial Statements Overview",
      subtitle: "Multi-year income statement, balance sheet, and cash flow ledger",
      summary: statementsSummary,
      metrics: [
        { label: "Statements Feed", value: financialStatements ? "Loaded" : "Unavailable" },
        { label: "As-Of Date", value: view.analysedAt || "Not specified" },
      ],
      notes: [],
    },
    {
      number: "12",
      id: "valuation-dcf",
      title: "Intrinsic Valuation, DCF & Margin of Safety",
      subtitle: "Intrinsic value band vs reference market price",
      summary: `Valuation methodology: ${view.valuation.method}. Margin of safety: ${view.valuation.marginOfSafety}.`,
      metrics: [
        { label: "Intrinsic Value", value: view.valuation.intrinsicValue || "Data unavailable" },
        { label: "Current Price", value: priceText },
        { label: "Margin of Safety", value: view.valuation.marginOfSafety || "Data unavailable" },
        { label: "Valuation Confidence", value: view.valuation.confidence || "Unavailable" },
      ],
      notes: [],
    },
    {
      number: "13",
      id: "peer-benchmarking",
      title: "Industry Positioning & Peer Benchmarking",
      subtitle: "Relative valuation and profitability context",
      summary: `Benchmark ${view.ticker} directly against up to 3 sector peers using the Side-by-Side Comparison matrix.`,
      metrics: [
        { label: "Primary Ticker", value: view.ticker },
        { label: "Exchange", value: view.exchange || "NSE" },
      ],
      notes: [],
    },
    {
      number: "14",
      id: "risk-matrix",
      title: "Key Risk Factors & Bear-Case Stress Test",
      subtitle: "Opposing committee arguments and structural risks",
      summary:
        opposing[0] ||
        "Review downside catalysts, competitive disruption, and valuation multiple compression risks.",
      metrics: [
        { label: "Opposing Factors Logged", value: String(opposing.length) },
        { label: "Committee Status", value: view.committee.status || "Completed" },
      ],
      notes: opposing,
    },
    {
      number: "15",
      id: "institutional-ratings",
      title: "Institutional Factor Scorecard",
      subtitle: "Multi-pillar quality, valuation, and risk rating synthesis",
      summary: `Overall institutional rating framework compiled from ${stageCount} active analytical pipeline stage(s).`,
      metrics: [
        { label: "Recommendation Stage", value: view.recommendationStage.decision },
        { label: "Stage Score", value: view.recommendationStage.score },
      ],
      notes: [],
    },
    {
      number: "16",
      id: "explainability-audit",
      title: "Explainability & Decision Audit Trail",
      subtitle: "Transparent rationale linking evidence to verdicts",
      summary:
        "Every stage score and committee verdict maps directly to backend analytical pipeline outputs without black-box overrides.",
      metrics: [
        { label: "Pipeline Version", value: view.pipelineVersion || "Unavailable" },
        { label: "Audit Reference", value: view.auditReference || "Unavailable" },
      ],
      notes: [],
    },
    {
      number: "17",
      id: "provenance-disclosures",
      title: "Data Provenance, Limitations & Regulatory Disclosure",
      subtitle: "Source transparency and research-only governance",
      summary:
        "DSP AI Indicator provides structured fundamental research and educational analytics only. This report is not personalized investment advice.",
      metrics: [
        { label: "Analysis ID", value: view.analysisId || "Unavailable" },
        { label: "Generated At", value: view.analysedAt || "Unavailable" },
      ],
      notes: view.limitations ?? [],
    },
  ];
}
