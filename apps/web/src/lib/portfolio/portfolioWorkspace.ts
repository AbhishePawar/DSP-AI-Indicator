import type { ConfidenceLevel } from "@/lib/trust/labels";

export const PORTFOLIO_TOC: Array<{ id: string; title: string }> = [
  { id: "pf_overview", title: "Overview" },
  { id: "pf_holdings", title: "Holdings" },
  { id: "pf_allocations", title: "Allocations" },
  { id: "pf_risk", title: "Risk" },
  { id: "pf_watchlist", title: "Watchlist" },
  { id: "pf_rebalance", title: "Rebalance" },
  { id: "pf_scenarios", title: "Scenarios" },
  { id: "pf_expected", title: "Expected return" },
  { id: "pf_quality", title: "Quality & moat" },
  { id: "pf_export", title: "Export" },
  { id: "pf_notes", title: "Notes" },
];

export type TrustedMetric = {
  label: string;
  value: string | null;
  numeric?: number | null;
  presence: "available" | "unavailable";
  confidence: ConfidenceLevel;
  evidence: string;
  methodology: string;
  timestamp: string | null;
};

export type AllocationSlice = {
  id: string;
  label: string;
  weight: number;
};

export type PortfolioHolding = {
  id: string;
  symbol: string;
  name: string;
  weight: number | null;
  marketValue: number | null;
  purchasePrice: number | null;
  currentPrice: number | null;
  targetAllocation: number | null;
  intrinsicValue: number | null;
  marginOfSafety: number | null;
  expectedCagr: number | null;
  sector: string;
  industry: string;
  businessQuality: string | null;
  moatRating: string | null;
  riskRating: string | null;
  confidence: ConfidenceLevel;
  evidence: string;
  methodology: string;
  lastUpdated: string | null;
};

export type WatchlistItem = {
  id: string;
  symbol: string;
  name: string;
  targetBuyPrice: number | null;
  currentPrice: number | null;
  currentDiscount: number | null;
  marginOfSafety: number | null;
  intrinsicValue: number | null;
  expectedCagr: number | null;
  reasonToWatch: string;
  alertPlaceholder: string;
  confidence: ConfidenceLevel;
  evidence: string;
  methodology: string;
};

export type RebalanceSuggestion = {
  id: string;
  symbol: string;
  action: string;
  rationale: string;
  evidence: string;
  confidence: ConfidenceLevel;
};

export type ScenarioRow = {
  id: string;
  label: string;
  portfolioImpact: string;
  expectedReturnDelta: string | null;
  confidence: ConfidenceLevel;
  evidence: string;
  methodology: string;
};

export type PortfolioWorkspaceView = {
  empty: boolean;
  version: string;
  cash: TrustedMetric;
  overview: {
    portfolioValue: TrustedMetric;
    cashPercent: TrustedMetric;
    investedPercent: TrustedMetric;
    averageMos: TrustedMetric;
    expectedCagr: TrustedMetric;
    portfolioRiskScore: TrustedMetric;
    concentrationScore: TrustedMetric;
    diversificationScore: TrustedMetric;
    expectedUpside: TrustedMetric;
    downsideRisk: TrustedMetric;
    averageIntrinsicDiscount: TrustedMetric;
    averageQuality: TrustedMetric;
    weightedRoce: TrustedMetric;
    weightedRoe: TrustedMetric;
  };
  holdings: PortfolioHolding[];
  allocations: {
    sector: AllocationSlice[];
    industry: AllocationSlice[];
    marketCap: AllocationSlice[];
    country: AllocationSlice[];
    theme: AllocationSlice[];
    growthVsValue: AllocationSlice[];
    dividendVsGrowth: AllocationSlice[];
    cyclicalVsDefensive: AllocationSlice[];
  };
  risk: {
    largestPosition: TrustedMetric;
    largestSector: TrustedMetric;
    largestDrawdownRisk: TrustedMetric;
    topRisks: string[];
    topOpportunities: string[];
    overvaluedHoldings: string[];
    undervaluedHoldings: string[];
    highDebtHoldings: string[];
    lowConfidenceHoldings: string[];
  };
  expectedReturn: {
    portfolioFairValue: TrustedMetric;
    portfolioIntrinsicValue: TrustedMetric;
    expectedCagr: TrustedMetric;
    expectedDividendYield: TrustedMetric;
    expectedTotalReturn: TrustedMetric;
  };
  moatDistribution: AllocationSlice[];
  qualityDistribution: AllocationSlice[];
  mosDistribution: AllocationSlice[];
  watchlist: WatchlistItem[];
  rebalance: RebalanceSuggestion[];
  scenarios: ScenarioRow[];
  notes: string[];
  disclosures: string[];
};

export function unavailableTrustedMetric(label: string): TrustedMetric {
  return {
    label,
    value: null,
    numeric: null,
    presence: "unavailable",
    confidence: "insufficient_evidence",
    evidence: "No certified portfolio feed attached.",
    methodology: "Presentation only — never invented client-side.",
    timestamp: null,
  };
}
