/**
 * Persistent client-side storage for user-entered Portfolio Holdings and Watchlist.
 * Never fabricates positions — starts empty unless the user explicitly adds holdings
 * or chooses to load a clearly labeled sample research portfolio.
 */

export type PortfolioHolding = {
  id: string;
  ticker: string;
  name: string;
  sector: string;
  quantity: number;
  avgCost: number;
  notes?: string;
  addedAt: string;
};

export type WatchlistItem = {
  ticker: string;
  name: string;
  sector: string;
  thesisNote: string;
  addedAt: string;
};

const HOLDINGS_KEY = "dsp_portfolio_holdings_v1";
const WATCHLIST_KEY = "dsp_research_watchlist_v1";

export function loadPortfolioHoldings(): PortfolioHolding[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(HOLDINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PortfolioHolding[]) : [];
  } catch {
    return [];
  }
}

export function savePortfolioHoldings(items: PortfolioHolding[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(HOLDINGS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export function loadWatchlistItems(): WatchlistItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WatchlistItem[]) : [];
  } catch {
    return [];
  }
}

export function saveWatchlistItems(items: WatchlistItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

export function computeSectorAllocation(holdings: PortfolioHolding[]) {
  const totals = new Map<string, number>();
  let grandTotal = 0;

  for (const h of holdings) {
    const costBasis = Math.max(0, h.quantity * h.avgCost);
    grandTotal += costBasis;
    totals.set(h.sector, (totals.get(h.sector) ?? 0) + costBasis);
  }

  return Array.from(totals.entries())
    .map(([sector, value]) => ({
      sector,
      costBasis: value,
      weightPct: grandTotal > 0 ? Math.round((value / grandTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.costBasis - a.costBasis);
}
