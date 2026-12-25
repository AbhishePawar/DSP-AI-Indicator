"use client";

import {
  ArrowRight,
  Bookmark,
  Briefcase,
  GitCompareArrows,
  PieChart,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import {
  computeSectorAllocation,
  loadPortfolioHoldings,
  loadWatchlistItems,
  savePortfolioHoldings,
  saveWatchlistItems,
  type PortfolioHolding,
  type WatchlistItem,
} from "@/lib/portfolio/portfolioStorage";

export function StitchPortfolioWatchlistView() {
  const router = useRouter();
  const [tab, setTab] = useState<"portfolio" | "watchlist">("portfolio");
  const [holdings, setHoldings] = useState<PortfolioHolding[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);

  // Add holding form
  const [tickerInput, setTickerInput] = useState("");
  const [qtyInput, setQtyInput] = useState("10");
  const [avgCostInput, setAvgCostInput] = useState("");
  const [watchTicker, setWatchTicker] = useState("");
  const [watchNote, setWatchNote] = useState("");

  useEffect(() => {
    setHoldings(loadPortfolioHoldings());
    setWatchlist(loadWatchlistItems());
  }, []);

  const totalCostBasis = useMemo(
    () => holdings.reduce((acc, h) => acc + h.quantity * h.avgCost, 0),
    [holdings],
  );
  const sectorAllocation = useMemo(
    () => computeSectorAllocation(holdings),
    [holdings],
  );

  function handleAddHolding(event: FormEvent) {
    event.preventDefault();
    const sym = tickerInput.trim().toUpperCase();
    const qty = Number(qtyInput);
    const cost = Number(avgCostInput);
    if (!sym || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost < 0) return;

    const match = COMPANY_CATALOGUE.find((c) => c.ticker.toUpperCase() === sym);
    const next: PortfolioHolding[] = [
      {
        id: `hold-${Date.now()}`,
        ticker: sym,
        name: match?.name ?? sym,
        sector: match?.sector ?? "Unspecified Sector",
        quantity: qty,
        avgCost: cost,
        addedAt: new Date().toISOString(),
      },
      ...holdings,
    ];
    setHoldings(next);
    savePortfolioHoldings(next);
    setTickerInput("");
    setQtyInput("10");
    setAvgCostInput("");
  }

  function handleRemoveHolding(id: string) {
    const next = holdings.filter((h) => h.id !== id);
    setHoldings(next);
    savePortfolioHoldings(next);
  }

  function handleAddWatchlist(event: FormEvent) {
    event.preventDefault();
    const sym = watchTicker.trim().toUpperCase();
    if (!sym) return;
    if (watchlist.some((w) => w.ticker === sym)) return;
    const match = COMPANY_CATALOGUE.find((c) => c.ticker.toUpperCase() === sym);
    const next: WatchlistItem[] = [
      {
        ticker: sym,
        name: match?.name ?? sym,
        sector: match?.sector ?? "Unspecified Sector",
        thesisNote: watchNote.trim() || "Monitoring for valuation entry & quarterly filings.",
        addedAt: new Date().toISOString(),
      },
      ...watchlist,
    ];
    setWatchlist(next);
    saveWatchlistItems(next);
    setWatchTicker("");
    setWatchNote("");
  }

  function handleRemoveWatchlist(ticker: string) {
    const next = watchlist.filter((w) => w.ticker !== ticker);
    setWatchlist(next);
    saveWatchlistItems(next);
  }

  const compareTickers = useMemo(() => {
    const source = tab === "portfolio" ? holdings.map((h) => h.ticker) : watchlist.map((w) => w.ticker);
    return Array.from(new Set(source)).slice(0, 4);
  }, [tab, holdings, watchlist]);

  return (
    <div data-testid="stitch-portfolio-watchlist" className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <p className="section-label">Portfolio &amp; Watchlist Intelligence</p>
          <h1 className="font-display text-[30px] font-semibold leading-tight text-[var(--fg)]">
            Holdings Concentration &amp; Research Watchlist
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Track your real entered positions and sector exposure without fabricated P&amp;L or unverified broker quotes.
          </p>
        </div>

        {compareTickers.length >= 2 ? (
          <button
            type="button"
            onClick={() =>
              router.push(`/analysis/compare?tickers=${encodeURIComponent(compareTickers.join(","))}`)
            }
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--secondary-brand)] px-3.5 text-xs font-semibold text-[var(--on-secondary)] hover:opacity-90"
          >
            <GitCompareArrows className="size-3.5" aria-hidden />
            <span>Compare Top {compareTickers.length}</span>
          </button>
        ) : null}
      </header>

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="dsp-card">
          <p className="section-label">Tracked Positions</p>
          <p className="stat-value text-[var(--fg)]">{holdings.length}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">User-entered holdings</p>
        </div>
        <div className="dsp-card">
          <p className="section-label">Invested Cost Basis</p>
          <p className="stat-value text-[var(--accent)]">
            ₹{Math.round(totalCostBasis).toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">Derived strictly from entered quantities &amp; avg cost</p>
        </div>
        <div className="dsp-card">
          <p className="section-label">Watchlist Securities</p>
          <p className="stat-value text-[var(--fg)]">{watchlist.length}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">Monitored for DSP research updates</p>
        </div>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Portfolio sections" className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "portfolio"}
          onClick={() => setTab("portfolio")}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-4 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
            tab === "portfolio" ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90" : "text-[var(--muted)] hover:text-[var(--fg)]"
          }`}
        >
          <Briefcase className="size-3.5" aria-hidden />
          <span>Portfolio Holdings ({holdings.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "watchlist"}
          onClick={() => setTab("watchlist")}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-4 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
            tab === "watchlist" ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90" : "text-[var(--muted)] hover:text-[var(--fg)]"
          }`}
        >
          <Bookmark className="size-3.5" aria-hidden />
          <span>Watchlist ({watchlist.length})</span>
        </button>
      </div>

      {tab === "portfolio" ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            {/* Add Holding Form */}
            <form onSubmit={handleAddHolding} className="dsp-card grid gap-3 sm:grid-cols-4">
              <input
                type="text"
                required
                data-testid="portfolio-ticker-input"
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                placeholder="Ticker (e.g. TCS)"
                className="min-h-10 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)]"
              />
              <input
                type="number"
                required
                min={1}
                step="any"
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                placeholder="Quantity"
                className="min-h-10 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)]"
              />
              <input
                type="number"
                required
                min={0}
                step="any"
                value={avgCostInput}
                onChange={(e) => setAvgCostInput(e.target.value)}
                placeholder="Avg Cost (₹)"
                className="min-h-10 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)]"
              />
              <button
                type="submit"
                data-testid="portfolio-add-button"
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
              >
                <Plus className="size-3.5" aria-hidden />
                <span>Add Holding</span>
              </button>
            </form>

            {/* Holdings Table */}
            <div className="overflow-x-auto rounded-[12px] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--outline-variant)] bg-[var(--surface-container-low)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--on-surface-variant)]">
                    <th className="px-3 py-2.5">Security</th>
                    <th className="px-3 py-2.5">Sector</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Avg Cost</th>
                    <th className="px-3 py-2.5 text-right">Cost Basis</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--outline-variant)]/70">
                  {holdings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-10 text-center text-xs text-[var(--muted)]">
                        Your portfolio is currently empty. Add your holdings above to inspect sector weights and run DSP research on each position.
                      </td>
                    </tr>
                  ) : (
                    holdings.map((h) => (
                      <tr key={h.id} className="transition-colors duration-[120ms] ease-out hover:bg-[var(--surface-container-low)]/60">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[var(--fg)]">{h.name}</div>
                          <div className="font-mono text-[11px] text-[var(--muted)]">{h.ticker}</div>
                        </td>
                        <td className="px-3 py-2.5 text-[var(--muted)]">{h.sector}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">{h.quantity}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          ₹{h.avgCost.toLocaleString("en-IN")}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                          ₹{Math.round(h.quantity * h.avgCost).toLocaleString("en-IN")}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              href={buildAnalysisUrl({ symbol: h.ticker, mode: "full" })}
                              className="font-semibold text-[var(--accent)] hover:underline"
                            >
                              Analyze
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleRemoveHolding(h.id)}
                              aria-label={`Remove ${h.ticker}`}
                              className="text-[var(--muted)] hover:text-[var(--danger-fg)]"
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sector Exposure Sidebar */}
          <aside className="dsp-card space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--fg)]">
              <PieChart className="size-4 text-[var(--accent)]" aria-hidden />
              <h2>Sector Concentration</h2>
            </div>
            {sectorAllocation.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                Add at least one position to calculate real cost-basis sector exposure.
              </p>
            ) : (
              <div className="space-y-3">
                {sectorAllocation.map((item) => (
                  <div key={item.sector} className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-medium text-[var(--fg)]">{item.sector}</span>
                      <span className="font-mono font-semibold text-[var(--accent)]">
                        {item.weightPct}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${Math.min(100, item.weightPct)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleAddWatchlist} className="dsp-card grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={watchTicker}
              onChange={(e) => setWatchTicker(e.target.value.toUpperCase())}
              placeholder="Ticker (e.g. INFY, HDFCBANK)"
              className="min-h-10 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)]"
            />
            <input
              type="text"
              value={watchNote}
              onChange={(e) => setWatchNote(e.target.value)}
              placeholder="Thesis note or entry trigger"
              className="min-h-10 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--fg)]"
            />
            <button
              type="submit"
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
            >
              <Plus className="size-3.5" aria-hidden />
              <span>Add to Watchlist</span>
            </button>
          </form>

          {watchlist.length === 0 ? (
            <div className="dsp-card py-10 text-center text-xs text-[var(--muted)]">
              Your watchlist is empty. Add tickers to monitor fundamental checkpoints and launch Detailed DSP AI Analysis in one click.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {watchlist.map((item) => (
                <article key={item.ticker} className="dsp-card flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[var(--accent)]">
                        {item.ticker}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveWatchlist(item.ticker)}
                        aria-label={`Remove ${item.ticker} from watchlist`}
                        className="text-[var(--muted)] hover:text-[var(--danger-fg)]"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </div>
                    <h3 className="mt-1 font-display text-[19px] font-semibold text-[var(--fg)]">
                      {item.name}
                    </h3>
                    <p className="mt-1 text-xs text-[var(--muted)]">{item.thesisNote}</p>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border)] pt-3 text-xs">
                    <span className="text-[var(--muted)]">{item.sector}</span>
                    <Link
                      href={buildAnalysisUrl({ symbol: item.ticker, mode: "full" })}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                    >
                      <span>Run Detailed DSP AI</span>
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
