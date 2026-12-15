import type { PortfolioHolding } from "@/lib/portfolio/model";

export type CountSegment = {
  name: string;
  count: number;
  shareOfHoldings: string;
};

export function researchCoverageFacts(holdings: PortfolioHolding[]): {
  covered: number;
  pending: number;
  total: number;
} {
  const total = holdings.length;
  const covered = holdings.filter((h) => h.researchAvailable).length;
  return {
    covered,
    pending: total - covered,
    total,
  };
}

export function attentionItems(holdings: PortfolioHolding[]): string[] {
  const items: string[] = [];
  const pending = holdings.filter((h) => !h.researchAvailable);
  if (pending.length > 0) {
    items.push(
      `${pending.length} holding(s) pending linked research: ${pending
        .slice(0, 4)
        .map((h) => h.ticker)
        .join(", ")}`,
    );
  }
  const missingSector = holdings.filter(
    (h) => !h.sector || h.sector === "Unspecified",
  );
  if (missingSector.length > 0) {
    items.push(
      `${missingSector.length} holding(s) missing sector classification.`,
    );
  }
  return items;
}

export function sectorHoldingCounts(
  holdings: PortfolioHolding[],
): CountSegment[] {
  if (holdings.length === 0) return [];
  const counts = new Map<string, number>();
  for (const h of holdings) {
    const sector = h.sector || "Unspecified";
    counts.set(sector, (counts.get(sector) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({
      name,
      count,
      shareOfHoldings: `${Math.round((count / holdings.length) * 100)}% of holdings`,
    }))
    .sort((a, b) => b.count - a.count);
}

export function sessionAllocationBySector(holdings: PortfolioHolding[]): {
  segments: Array<{ name: string; percentLabel: string }>;
  note: string;
} {
  if (holdings.length === 0) {
    return {
      segments: [],
      note: "Data unavailable. Add holdings to view session sector distribution.",
    };
  }
  const totalWeight = holdings.reduce(
    (sum, h) => sum + (Number.isFinite(h.allocationPercent) ? h.allocationPercent : 0),
    0,
  );
  if (totalWeight <= 0) {
    return {
      segments: [],
      note: "Data unavailable. Session holdings do not carry portfolio weights.",
    };
  }
  const bySector = new Map<string, number>();
  for (const h of holdings) {
    const sector = h.sector || "Unspecified";
    bySector.set(sector, (bySector.get(sector) ?? 0) + h.allocationPercent);
  }
  const segments = Array.from(bySector.entries())
    .map(([name, weight]) => ({
      name,
      percentLabel: `${((weight / totalWeight) * 100).toFixed(1)}% (session weight)`,
    }))
    .sort((a, b) => b.percentLabel.localeCompare(a.percentLabel));
  return {
    segments,
    note: "Derived from session holding weights — not certified market-value weights.",
  };
}
