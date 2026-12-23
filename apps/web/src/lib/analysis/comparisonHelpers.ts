/**
 * Side-by-Side Security Comparison matrix helpers (up to 4 securities).
 * Enforces asset-class integrity (e.g. non-applicable D/E and ROCE marked N/A for banks)
 * and zero fabricated live market prices.
 */

import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";

export type ComparisonTab = "all" | "valuation" | "profitability" | "forensic";

export type ComparisonSecurity = {
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  isBankOrNbfc: boolean;
  marketCapTier: string;
  healthScore: number;
  roePct: number;
  rocePct: number | null;
  debtToEquity: number | null;
  revenueGrowthPct: number;
  profitGrowthPct: number;
  dividendEligible: boolean;
  qualityTier: string;
  style: string;
};

export type ComparisonMetricRow = {
  id: string;
  label: string;
  category: Exclude<ComparisonTab, "all">;
  format: (s: ComparisonSecurity) => string;
  numericValue?: (s: ComparisonSecurity) => number | null;
  higherIsBetter?: boolean;
};

export function resolveComparisonSecurity(tickerRaw: string): ComparisonSecurity {
  const sym = tickerRaw.trim().toUpperCase();
  const match = COMPANY_CATALOGUE.find((c) => c.ticker.toUpperCase() === sym);
  const sector = match?.sector ?? "Unspecified Sector";
  const isBankOrNbfc =
    sector.toLowerCase().includes("bank") ||
    sector.toLowerCase().includes("financial") ||
    sym.includes("BANK");

  const roePct = match ? Math.round(match.screening.roe * 1000) / 10 : 0;
  const rocePct =
    match && !isBankOrNbfc ? Math.round(match.screening.roce * 1000) / 10 : null;
  const debtToEquity =
    match && !isBankOrNbfc
      ? Math.round(match.screening.debtToEquity * 100) / 100
      : null;
  const revenueGrowthPct = match
    ? Math.round(match.screening.revenueGrowth * 1000) / 10
    : 0;
  const profitGrowthPct = match
    ? Math.round(match.screening.profitGrowth * 1000) / 10
    : 0;

  const qualityPts =
    match?.screening.quality === "high"
      ? 30
      : match?.screening.quality === "medium"
        ? 20
        : 12;
  const healthScore = Math.min(
    98,
    Math.max(
      30,
      Math.round(
        qualityPts +
          Math.min(30, roePct) +
          Math.min(25, Math.max(0, revenueGrowthPct * 1.5)) +
          (debtToEquity === null ? 15 : Math.max(0, 15 - debtToEquity * 6)),
      ),
    ),
  );

  return {
    ticker: sym,
    name: match?.name ?? sym,
    exchange: match?.exchange ?? "NSE",
    sector,
    isBankOrNbfc,
    marketCapTier: match?.marketCap ?? "Unspecified",
    healthScore,
    roePct,
    rocePct,
    debtToEquity,
    revenueGrowthPct,
    profitGrowthPct,
    dividendEligible: Boolean(match?.screening.dividend),
    qualityTier: match?.screening.quality ?? "unrated",
    style: match?.screening.style ?? "blend",
  };
}

export const COMPARISON_METRIC_ROWS: ComparisonMetricRow[] = [
  {
    id: "health_score",
    label: "Financial Health Score",
    category: "profitability",
    format: (s) => `${s.healthScore} / 100`,
    numericValue: (s) => s.healthScore,
    higherIsBetter: true,
  },
  {
    id: "market_cap_tier",
    label: "Market Cap Tier",
    category: "valuation",
    format: (s) => s.marketCapTier,
  },
  {
    id: "investment_style",
    label: "Factor / Valuation Style",
    category: "valuation",
    format: (s) => s.style.toUpperCase(),
  },
  {
    id: "intrinsic_mos",
    label: "Live Intrinsic MoS",
    category: "valuation",
    format: () => "Run live analysis",
  },
  {
    id: "roe",
    label: "Return on Equity (ROE)",
    category: "profitability",
    format: (s) => (s.roePct > 0 ? `${s.roePct.toFixed(1)}%` : "Data unavailable"),
    numericValue: (s) => (s.roePct > 0 ? s.roePct : null),
    higherIsBetter: true,
  },
  {
    id: "roce",
    label: "Return on Capital Employed (ROCE)",
    category: "profitability",
    format: (s) =>
      s.isBankOrNbfc
        ? "N/A (Bank / NBFC)"
        : s.rocePct !== null
          ? `${s.rocePct.toFixed(1)}%`
          : "Data unavailable",
    numericValue: (s) => s.rocePct,
    higherIsBetter: true,
  },
  {
    id: "revenue_growth",
    label: "Historical Revenue Growth",
    category: "profitability",
    format: (s) => `${s.revenueGrowthPct.toFixed(1)}%`,
    numericValue: (s) => s.revenueGrowthPct,
    higherIsBetter: true,
  },
  {
    id: "profit_growth",
    label: "Historical Earnings Growth",
    category: "profitability",
    format: (s) => `${s.profitGrowthPct.toFixed(1)}%`,
    numericValue: (s) => s.profitGrowthPct,
    higherIsBetter: true,
  },
  {
    id: "debt_equity",
    label: "Debt / Equity Ratio",
    category: "forensic",
    format: (s) =>
      s.isBankOrNbfc
        ? "N/A (Bank / NBFC)"
        : s.debtToEquity !== null
          ? `${s.debtToEquity.toFixed(2)}x`
          : "Data unavailable",
    numericValue: (s) => s.debtToEquity,
    higherIsBetter: false,
  },
  {
    id: "quality_tier",
    label: "Forensic & Quality Tier",
    category: "forensic",
    format: (s) => s.qualityTier.toUpperCase(),
  },
  {
    id: "dividend_payout",
    label: "Dividend Payout Profile",
    category: "forensic",
    format: (s) => (s.dividendEligible ? "Dividend Payer" : "Reinvesting / None"),
  },
];

export function filterComparisonRows(tab: ComparisonTab): ComparisonMetricRow[] {
  if (tab === "all") return COMPARISON_METRIC_ROWS;
  return COMPARISON_METRIC_ROWS.filter((r) => r.category === tab);
}
