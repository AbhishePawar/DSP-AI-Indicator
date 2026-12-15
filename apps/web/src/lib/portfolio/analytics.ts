import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import type { AllocationSegment, PortfolioHolding } from "./model";

export type RecommendationDistribution = {
  "Strong Buy": number;
  Buy: number;
  Hold: number;
  Sell: number;
  "Strong Sell": number;
};

export type DiversificationAnalytics = {
  sectorCount: number;
  exchangeCount: number;
  countryCount: number;
  largestSector: string;
  largestSectorPercent: number;
};

export type PortfolioQualityAnalytics = {
  averageQualityScore: string;
  averageRecommendation: string;
  companiesWithResearch: number;
  portfolioStatus: string;
};

export type ResearchCoverageAnalytics = {
  companiesAnalysed: number;
  researchAvailable: number;
  researchMissing: number;
  coveragePercent: number;
};

export type PortfolioHealthAnalytics = {
  primary: string;
  labels: string[];
  details: string;
};

export type PortfolioAnalyticsBundle = {
  quality: PortfolioQualityAnalytics;
  sectorAllocation: AllocationSegment[];
  recommendations: RecommendationDistribution;
  researchCoverage: ResearchCoverageAnalytics;
  diversification: DiversificationAnalytics;
  health: PortfolioHealthAnalytics;
};

function catalogueFor(ticker: string) {
  const sym = ticker.trim().toUpperCase();
  return COMPANY_CATALOGUE.find((c) => c.ticker.toUpperCase() === sym);
}

function normalizeRecommendationLabel(
  rec: string,
): keyof RecommendationDistribution {
  const lower = rec.trim().toLowerCase();
  if (lower.includes("strong buy")) return "Strong Buy";
  if (lower.includes("strong sell")) return "Strong Sell";
  if (lower.includes("sell") || lower.includes("avoid")) return "Sell";
  if (lower.includes("buy") || lower.includes("accumulate")) return "Buy";
  return "Hold";
}

function summarizeRecommendationMode(
  dist: RecommendationDistribution,
  total: number,
): string {
  if (total === 0) return "Data unavailable.";
  const entries = Object.entries(dist) as Array<
    [keyof RecommendationDistribution, number]
  >;
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0] && entries[0][1] > 0 ? entries[0][0] : "Hold";
}

export function buildPortfolioHealthAnalytics(
  holdings: PortfolioHolding[],
): PortfolioHealthAnalytics {
  if (holdings.length === 0) {
    return {
      primary: "Empty Portfolio",
      labels: ["Empty"],
      details: "Add holdings from Company Analysis to evaluate research coverage.",
    };
  }

  const covered = holdings.filter((h) => h.researchAvailable).length;
  const sectors = new Set(holdings.map((h) => h.sector).filter(Boolean));
  const maxAllocation = Math.max(
    ...holdings.map((h) => h.allocationPercent || 0),
    0,
  );

  const labels: string[] = [];
  if (covered === holdings.length) {
    labels.push("Full Research Coverage");
  } else if (covered === 0) {
    labels.push("Incomplete Research");
  } else {
    labels.push("Incomplete Coverage");
  }

  if (sectors.size <= 1 && holdings.length > 1) {
    labels.push("Concentrated");
  } else if (maxAllocation > 40) {
    labels.push("Concentrated");
  } else {
    labels.push("Diversified");
  }

  const primary =
    covered === holdings.length
      ? `${covered}/${holdings.length} Research Linked`
      : `${covered}/${holdings.length} Linked`;

  const details =
    covered === holdings.length
      ? "All session holdings have research coverage flags enabled."
      : `${holdings.length - covered} holding(s) do not yet have linked research flags.`;

  return { primary, labels, details };
}

export function buildPortfolioAnalytics(
  holdings: PortfolioHolding[],
): PortfolioAnalyticsBundle {
  const total = holdings.length;
  const recommendations: RecommendationDistribution = {
    "Strong Buy": 0,
    Buy: 0,
    Hold: 0,
    Sell: 0,
    "Strong Sell": 0,
  };

  const sectorWeights = new Map<string, number>();
  const exchanges = new Set<string>();
  const countries = new Set<string>();
  const totalWeight = holdings.reduce(
    (sum, h) => sum + (Number.isFinite(h.allocationPercent) ? h.allocationPercent : 0),
    0,
  );

  let researchAvailable = 0;

  for (const h of holdings) {
    if (h.researchAvailable) researchAvailable += 1;
    recommendations[normalizeRecommendationLabel(h.recommendation || "Hold")] += 1;

    const sector = h.sector || "Unspecified";
    const weight =
      totalWeight > 0 ? h.allocationPercent : total > 0 ? 100 / total : 0;
    sectorWeights.set(sector, (sectorWeights.get(sector) ?? 0) + weight);

    const entry = catalogueFor(h.ticker);
    if (entry?.exchange) {
      exchanges.add(entry.exchange);
      countries.add(
        entry.exchange === "NSE" || entry.exchange === "BSE"
          ? "India"
          : "United States",
      );
    } else if (h.geography) {
      countries.add(h.geography);
    }
  }

  const denom = totalWeight > 0 ? totalWeight : 100;
  const sectorAllocation: AllocationSegment[] = Array.from(
    sectorWeights.entries(),
  )
    .map(([name, weight]) => ({
      name,
      percent: Number(((weight / denom) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.percent - a.percent);

  const largest = sectorAllocation[0];
  const diversification: DiversificationAnalytics = {
    sectorCount: sectorWeights.size,
    exchangeCount: exchanges.size,
    countryCount: countries.size,
    largestSector: largest ? largest.name : "—",
    largestSectorPercent: largest ? largest.percent : 0,
  };

  const researchMissing = total - researchAvailable;
  const coveragePercent =
    total === 0 ? 0 : Math.round((researchAvailable / total) * 100);

  const researchCoverage: ResearchCoverageAnalytics = {
    companiesAnalysed: total,
    researchAvailable,
    researchMissing,
    coveragePercent,
  };

  const quality: PortfolioQualityAnalytics = {
    // Research Mode: never fabricate aggregate quality scores client-side.
    averageQualityScore: "Data unavailable.",
    averageRecommendation: summarizeRecommendationMode(recommendations, total),
    companiesWithResearch: researchAvailable,
    portfolioStatus:
      total === 0
        ? "Empty"
        : researchMissing === 0
          ? "Ready"
          : "Partial coverage",
  };

  return {
    quality,
    sectorAllocation,
    recommendations,
    researchCoverage,
    diversification,
    health: buildPortfolioHealthAnalytics(holdings),
  };
}
