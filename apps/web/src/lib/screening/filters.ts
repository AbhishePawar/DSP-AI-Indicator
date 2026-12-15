/** Client-side screening filter framework over the static company catalogue. */

import type { CompanyEntry } from "@/lib/companies/catalogue";

export type ScreeningPreset =
  | "high_roe"
  | "low_debt"
  | "consistent_growth"
  | "dividend_compounders"
  | "quality_large_cap";

export type ScreeningFilters = {
  query: string;
  minRoe: string;
  minRoce: string;
  maxDebtToEquity: string;
  minRevenueGrowth: string;
  minProfitGrowth: string;
  marketCap: "all" | "large" | "mid" | "small";
  sector: string;
  exchange: string;
  researchAvailable: "all" | "yes" | "no";
  dividend: "all" | "yes" | "no";
  style: "all" | "growth" | "value" | "blend";
};

export const DEFAULT_SCREENING_FILTERS: ScreeningFilters = {
  query: "",
  minRoe: "",
  minRoce: "",
  maxDebtToEquity: "",
  minRevenueGrowth: "",
  minProfitGrowth: "",
  marketCap: "all",
  sector: "all",
  exchange: "all",
  researchAvailable: "all",
  dividend: "all",
  style: "all",
};

export const SCREENING_PRESETS: { id: ScreeningPreset; label: string }[] = [
  { id: "high_roe", label: "High ROE (>= 25%)" },
  { id: "low_debt", label: "Low Debt (D/E <= 0.3)" },
  { id: "consistent_growth", label: "Growth (>= 12%)" },
  { id: "dividend_compounders", label: "Dividend Compounders" },
  { id: "quality_large_cap", label: "Quality Large Cap" },
];

function parseOptionalNumber(raw: string): number | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

export function applyScreeningPreset(
  preset: ScreeningPreset,
  current: ScreeningFilters = DEFAULT_SCREENING_FILTERS,
): ScreeningFilters {
  const base: ScreeningFilters = {
    ...DEFAULT_SCREENING_FILTERS,
    query: current.query,
  };
  switch (preset) {
    case "high_roe":
      return { ...base, minRoe: "25" };
    case "low_debt":
      return { ...base, maxDebtToEquity: "0.3" };
    case "consistent_growth":
      return { ...base, minRevenueGrowth: "12", minProfitGrowth: "12" };
    case "dividend_compounders":
      return { ...base, dividend: "yes", minRoe: "18" };
    case "quality_large_cap":
      return { ...base, marketCap: "large", minRoe: "20", maxDebtToEquity: "0.5" };
  }
}

export function applyScreeningFilters(
  companies: CompanyEntry[],
  filters: ScreeningFilters,
): CompanyEntry[] {
  const q = filters.query.trim().toLowerCase();
  const minRoe = parseOptionalNumber(filters.minRoe);
  const minRoce = parseOptionalNumber(filters.minRoce);
  const maxDe = parseOptionalNumber(filters.maxDebtToEquity);
  const minRev = parseOptionalNumber(filters.minRevenueGrowth);
  const minProf = parseOptionalNumber(filters.minProfitGrowth);

  return companies.filter((c) => {
    if (q) {
      const hay = `${c.name} ${c.ticker} ${c.sector} ${c.industry}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.marketCap !== "all" && c.marketCapBucket !== filters.marketCap) {
      return false;
    }
    if (filters.sector !== "all" && c.sector !== filters.sector) {
      return false;
    }
    if (filters.exchange !== "all" && c.exchange !== filters.exchange) {
      return false;
    }
    if (filters.researchAvailable === "yes" && !c.researchAvailable) {
      return false;
    }
    if (filters.researchAvailable === "no" && c.researchAvailable) {
      return false;
    }
    if (filters.dividend === "yes" && !c.screening.dividend) {
      return false;
    }
    if (filters.dividend === "no" && c.screening.dividend) {
      return false;
    }
    if (filters.style !== "all" && c.screening.style !== filters.style) {
      return false;
    }
    if (minRoe !== null && c.screening.roe * 100 < minRoe) {
      return false;
    }
    if (minRoce !== null && c.screening.roce * 100 < minRoce) {
      return false;
    }
    if (maxDe !== null && c.screening.debtToEquity > maxDe) {
      return false;
    }
    if (minRev !== null && c.screening.revenueGrowth * 100 < minRev) {
      return false;
    }
    if (minProf !== null && c.screening.profitGrowth * 100 < minProf) {
      return false;
    }
    return true;
  });
}

export function getFiltersAppliedCount(filters: ScreeningFilters): number {
  let count = 0;
  if (filters.query.trim()) count += 1;
  if (filters.minRoe.trim()) count += 1;
  if (filters.minRoce.trim()) count += 1;
  if (filters.maxDebtToEquity.trim()) count += 1;
  if (filters.minRevenueGrowth.trim()) count += 1;
  if (filters.minProfitGrowth.trim()) count += 1;
  if (filters.marketCap !== "all") count += 1;
  if (filters.sector !== "all") count += 1;
  if (filters.exchange !== "all") count += 1;
  if (filters.researchAvailable !== "all") count += 1;
  if (filters.dividend !== "all") count += 1;
  if (filters.style !== "all") count += 1;
  return count;
}

export function getUniqueSectors(companies: CompanyEntry[]): string[] {
  return Array.from(new Set(companies.map((c) => c.sector))).sort();
}

export function getUniqueExchanges(companies: CompanyEntry[]): string[] {
  return Array.from(new Set(companies.map((c) => c.exchange))).sort();
}
