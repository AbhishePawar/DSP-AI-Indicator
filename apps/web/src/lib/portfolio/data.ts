import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import type {
  AllocationSegment,
  PortfolioActivity,
  PortfolioHolding,
  PortfolioView,
} from "./model";

function catalogueEntry(ticker: string) {
  const sym = ticker.trim().toUpperCase();
  return COMPANY_CATALOGUE.find((c) => c.ticker.toUpperCase() === sym);
}

function inferGeography(ticker: string): string {
  const entry = catalogueEntry(ticker);
  if (!entry) return "Global";
  return entry.exchange === "NSE" || entry.exchange === "BSE"
    ? "India"
    : "United States";
}

function inferMarketCap(holding: PortfolioHolding): string {
  if (holding.marketCap) return holding.marketCap;
  return catalogueEntry(holding.ticker)?.marketCap ?? "Unspecified";
}

function groupAllocation(
  holdings: PortfolioHolding[],
  keyFn: (h: PortfolioHolding) => string,
): AllocationSegment[] {
  if (holdings.length === 0) return [];
  const totalWeight = holdings.reduce(
    (sum, h) => sum + (Number.isFinite(h.allocationPercent) ? h.allocationPercent : 0),
    0,
  );
  const buckets = new Map<string, { weight: number; count: number }>();
  for (const h of holdings) {
    const key = keyFn(h) || "Unspecified";
    const weight =
      totalWeight > 0
        ? h.allocationPercent
        : 100 / holdings.length;
    const prev = buckets.get(key) ?? { weight: 0, count: 0 };
    buckets.set(key, { weight: prev.weight + weight, count: prev.count + 1 });
  }
  const denom = totalWeight > 0 ? totalWeight : 100;
  return Array.from(buckets.entries())
    .map(([name, val]) => ({
      name,
      percent: Number(((val.weight / denom) * 100).toFixed(1)),
      count: val.count,
    }))
    .sort((a, b) => b.percent - a.percent);
}

export function normalizeHoldingsWeights(
  holdings: PortfolioHolding[],
): PortfolioHolding[] {
  if (holdings.length === 0) return [];
  const equal = Number((100 / holdings.length).toFixed(2));
  const total = holdings.reduce(
    (sum, h) => sum + (Number.isFinite(h.allocationPercent) ? h.allocationPercent : 0),
    0,
  );
  return holdings.map((h) => ({
    ...h,
    allocationPercent:
      total > 0 && h.allocationPercent > 0 ? h.allocationPercent : equal,
  }));
}

export function buildPortfolioView(
  holdings: PortfolioHolding[],
  activities?: PortfolioActivity[],
): PortfolioView {
  const normalized = normalizeHoldingsWeights(holdings);
  const sectorSet = new Set(
    normalized.map((h) => h.sector.trim()).filter(Boolean),
  );
  const covered = normalized.filter((h) => h.researchAvailable).length;

  const recCounts = new Map<string, number>();
  for (const h of normalized) {
    const rec = h.recommendation?.trim();
    if (!rec || rec === "Unavailable") continue;
    recCounts.set(rec, (recCounts.get(rec) ?? 0) + 1);
  }
  const topRec =
    recCounts.size > 0
      ? Array.from(recCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Unavailable"
      : "Unavailable";

  const summary = {
    totalHoldings: normalized.length,
    sectorCount: sectorSet.size,
    researchCoverage:
      normalized.length === 0
        ? "0 / 0"
        : `${covered} / ${normalized.length} holdings`,
    portfolioStatus:
      normalized.length === 0
        ? "Empty"
        : covered === normalized.length
          ? "Research linked"
          : covered > 0
            ? "Partial coverage"
            : "Coverage pending",
    portfolioValue: "Data unavailable.",
    cashAllocation: "Data unavailable.",
    averageQualityScore: "Data unavailable.",
    averageRecommendation: normalized.length === 0 ? "Unavailable" : topRec,
  };

  const resolvedActivities: PortfolioActivity[] =
    activities && activities.length > 0
      ? activities
      : [
          {
            id: "activity-init",
            label:
              normalized.length === 0
                ? "Portfolio initialized"
                : `Loaded ${normalized.length} session holding(s)`,
            timestamp: new Date().toISOString(),
          },
        ];

  return {
    holdings: normalized,
    activities: resolvedActivities,
    summary,
    allocations: {
      bySector: groupAllocation(normalized, (h) => h.sector || "Unspecified"),
      byMarketCap: groupAllocation(normalized, (h) => inferMarketCap(h)),
      byGeography: groupAllocation(
        normalized,
        (h) => h.geography || inferGeography(h.ticker),
      ),
    },
  };
}

export function getEmptyPortfolio(): PortfolioView {
  return buildPortfolioView([], [
    {
      id: "portfolio-created",
      label: "Portfolio Created",
      timestamp: new Date().toISOString(),
    },
  ]);
}

export function getDemoPortfolio(): PortfolioView {
  const now = new Date().toISOString();
  const demoHoldings: PortfolioHolding[] = [
    {
      id: "demo-aapl",
      company: "Apple",
      ticker: "AAPL",
      sector: "Technology",
      marketCap: "Large Cap",
      geography: "United States",
      allocationPercent: 25,
      recommendation: "Buy",
      researchAvailable: true,
      addedAt: now,
    },
    {
      id: "demo-msft",
      company: "Microsoft",
      ticker: "MSFT",
      sector: "Technology",
      marketCap: "Large Cap",
      geography: "United States",
      allocationPercent: 25,
      recommendation: "Strong Buy",
      researchAvailable: true,
      addedAt: now,
    },
    {
      id: "demo-tcs",
      company: "TCS",
      ticker: "TCS",
      sector: "Technology",
      marketCap: "Large Cap",
      geography: "India",
      allocationPercent: 25,
      recommendation: "Hold",
      researchAvailable: true,
      addedAt: now,
    },
    {
      id: "demo-hdfcbank",
      company: "HDFC Bank",
      ticker: "HDFCBANK",
      sector: "Financials",
      marketCap: "Large Cap",
      geography: "India",
      allocationPercent: 25,
      recommendation: "Buy",
      researchAvailable: true,
      addedAt: now,
    },
  ];
  return buildPortfolioView(demoHoldings, [
    {
      id: "demo-loaded",
      label: "Loaded deterministic sample holdings",
      timestamp: now,
    },
  ]);
}
