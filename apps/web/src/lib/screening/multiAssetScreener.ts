/**
 * Multi-Asset Financial Screener engine derived from COMPANY_CATALOGUE.
 * Separates Equities, Banks & NBFCs, Mutual Funds, and ETFs with honest
 * asset-appropriate columns and zero fabricated live market prices.
 */

import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";

export type ScreenerAssetClass = "all" | "equity" | "bank_nbfc" | "mutual_fund" | "etf";

export type ScreenerSecurityRow = {
  ticker: string;
  name: string;
  exchange: string;
  sector: string;
  assetClass: Exclude<ScreenerAssetClass, "all">;
  marketCapBucket: "large" | "mid" | "small";
  roePct: number | null;
  rocePct: number | null;
  debtToEquity: number | null;
  revenueGrowthPct: number | null;
  profitGrowthPct: number | null;
  dividendYieldEligible: boolean;
  qualityTier: "high" | "medium" | "low";
  style: "quality" | "growth" | "value" | "blend";
  healthScoreEstimate: number;
};

export type ScreenerFilters = {
  query: string;
  assetClass: ScreenerAssetClass;
  sector: string;
  minRoe: number;
  maxDebtToEquity: number;
  minRevenueGrowth: number;
  dividendOnly: boolean;
  qualityOnly: boolean;
  sortBy: "health_desc" | "roe_desc" | "growth_desc" | "debt_asc" | "name_asc";
};

export const DEFAULT_SCREENER_FILTERS: ScreenerFilters = {
  query: "",
  assetClass: "all",
  sector: "all",
  minRoe: 0,
  maxDebtToEquity: 5,
  minRevenueGrowth: -20,
  dividendOnly: false,
  qualityOnly: false,
  sortBy: "health_desc",
};

function inferAssetClass(sector: string, ticker: string): Exclude<ScreenerAssetClass, "all"> {
  const s = sector.toLowerCase();
  const t = ticker.toUpperCase();
  if (s.includes("bank") || s.includes("financial") || t.includes("BANK") || t.includes("FIN")) {
    return "bank_nbfc";
  }
  if (s.includes("etf") || t.endsWith("BEES")) return "etf";
  if (s.includes("fund")) return "mutual_fund";
  return "equity";
}

export function buildScreenerUniverse(): ScreenerSecurityRow[] {
  return COMPANY_CATALOGUE.map((c) => {
    const assetClass = inferAssetClass(c.sector, c.ticker);
    const roePct = Math.round(c.screening.roe * 1000) / 10;
    const rocePct = assetClass === "bank_nbfc" ? null : Math.round(c.screening.roce * 1000) / 10;
    const debtToEquity = assetClass === "bank_nbfc" ? null : Math.round(c.screening.debtToEquity * 100) / 100;
    const revenueGrowthPct = Math.round(c.screening.revenueGrowth * 1000) / 10;
    const profitGrowthPct = Math.round(c.screening.profitGrowth * 1000) / 10;

    // Transparent deterministic heuristic score strictly from catalogue screening attributes
    const qualityPts = c.screening.quality === "high" ? 30 : c.screening.quality === "medium" ? 20 : 10;
    const roePts = Math.min(30, Math.max(0, roePct));
    const growthPts = Math.min(25, Math.max(0, revenueGrowthPct * 1.5));
    const leveragePts =
      debtToEquity === null ? 15 : Math.max(0, 15 - debtToEquity * 6);

    return {
      ticker: c.ticker,
      name: c.name,
      exchange: c.exchange,
      sector: c.sector,
      assetClass,
      marketCapBucket: c.marketCapBucket,
      roePct,
      rocePct,
      debtToEquity,
      revenueGrowthPct,
      profitGrowthPct,
      dividendYieldEligible: c.screening.dividend,
      qualityTier: c.screening.quality,
      style: c.screening.style,
      healthScoreEstimate: Math.min(98, Math.max(25, Math.round(qualityPts + roePts + growthPts + leveragePts))),
    };
  });
}

export function applyScreenerFilters(
  rows: ScreenerSecurityRow[],
  filters: ScreenerFilters,
): ScreenerSecurityRow[] {
  const q = filters.query.trim().toLowerCase();
  const matched = rows.filter((row) => {
    if (filters.assetClass !== "all" && row.assetClass !== filters.assetClass) return false;
    if (filters.sector !== "all" && row.sector !== filters.sector) return false;
    if (row.roePct !== null && row.roePct < filters.minRoe) return false;
    if (row.debtToEquity !== null && row.debtToEquity > filters.maxDebtToEquity) return false;
    if (row.revenueGrowthPct !== null && row.revenueGrowthPct < filters.minRevenueGrowth) return false;
    if (filters.dividendOnly && !row.dividendYieldEligible) return false;
    if (filters.qualityOnly && row.qualityTier !== "high") return false;
    if (q) {
      const hay = `${row.ticker} ${row.name} ${row.sector} ${row.exchange}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...matched].sort((a, b) => {
    switch (filters.sortBy) {
      case "roe_desc":
        return (b.roePct ?? -999) - (a.roePct ?? -999);
      case "growth_desc":
        return (b.revenueGrowthPct ?? -999) - (a.revenueGrowthPct ?? -999);
      case "debt_asc":
        return (a.debtToEquity ?? 999) - (b.debtToEquity ?? 999);
      case "name_asc":
        return a.name.localeCompare(b.name);
      case "health_desc":
      default:
        return b.healthScoreEstimate - a.healthScoreEstimate;
    }
  });
}

export function exportScreenerRowsToCsv(rows: ScreenerSecurityRow[]): string {
  const headers = [
    "Ticker",
    "Company",
    "Exchange",
    "AssetClass",
    "Sector",
    "HealthScore",
    "ROE_Pct",
    "ROCE_Pct",
    "DebtToEquity",
    "RevenueGrowth_Pct",
    "Quality",
  ];
  const lines = rows.map((r) =>
    [
      r.ticker,
      `"${r.name.replace(/"/g, '""')}"`,
      r.exchange,
      r.assetClass,
      `"${r.sector.replace(/"/g, '""')}"`,
      r.healthScoreEstimate,
      r.roePct ?? "N/A",
      r.rocePct ?? "N/A",
      r.debtToEquity ?? "N/A",
      r.revenueGrowthPct ?? "N/A",
      r.qualityTier,
    ].join(","),
  );
  return [headers.join(","), ...lines].join("\n");
}
