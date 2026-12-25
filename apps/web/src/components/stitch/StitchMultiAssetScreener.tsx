"use client";

import {
  ArrowRight,
  Download,
  Filter,
  GitCompareArrows,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { buildAnalysisUrl } from "@/lib/analysis/intents";
import {
  applyScreenerFilters,
  buildScreenerUniverse,
  DEFAULT_SCREENER_FILTERS,
  exportScreenerRowsToCsv,
  type ScreenerAssetClass,
  type ScreenerFilters,
} from "@/lib/screening/multiAssetScreener";

const PRESET_SCREENS: Array<{ label: string; patch: Partial<ScreenerFilters> }> = [
  {
    label: "Buffett Quality Compounders",
    patch: { assetClass: "equity", minRoe: 18, maxDebtToEquity: 0.5, qualityOnly: true, sortBy: "roe_desc" },
  },
  {
    label: "Banking & Financial Leaders",
    patch: { assetClass: "bank_nbfc", minRoe: 14, maxDebtToEquity: 5, qualityOnly: false, sortBy: "health_desc" },
  },
  {
    label: "Dividend Compounders",
    patch: { assetClass: "all", dividendOnly: true, minRoe: 15, sortBy: "health_desc" },
  },
];

export function StitchMultiAssetScreener() {
  const router = useRouter();
  const universe = useMemo(() => buildScreenerUniverse(), []);
  const sectors = useMemo(
    () => ["all", ...Array.from(new Set(universe.map((r) => r.sector))).sort()],
    [universe],
  );

  const [filters, setFilters] = useState<ScreenerFilters>(DEFAULT_SCREENER_FILTERS);
  const [selectedTickers, setSelectedTickers] = useState<string[]>([]);

  const results = useMemo(
    () => applyScreenerFilters(universe, filters),
    [universe, filters],
  );

  function toggleCompareTicker(ticker: string) {
    setSelectedTickers((prev) => {
      if (prev.includes(ticker)) return prev.filter((t) => t !== ticker);
      if (prev.length >= 4) return prev;
      return [...prev, ticker];
    });
  }

  function handleExportCsv() {
    const csv = exportScreenerRowsToCsv(results);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dsp-screener-${filters.assetClass}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div data-testid="stitch-multi-asset-screener" className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <p className="section-label">Multi-Asset Financial Screener</p>
          <h1 className="font-display text-[30px] font-semibold leading-tight text-[var(--fg)]">
            Screen Securities by Fundamental Quality &amp; Asset Class
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Asset-appropriate screening metrics — non-applicable industrial ratios (D/E, ROCE) are withheld for banks &amp; NBFCs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedTickers.length >= 2 ? (
            <button
              type="button"
              data-testid="screener-compare-selected"
              onClick={() =>
                router.push(`/analysis/compare?tickers=${encodeURIComponent(selectedTickers.join(","))}`)
              }
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--secondary-brand)] px-3.5 text-xs font-semibold text-[var(--on-secondary)] hover:opacity-90"
            >
              <GitCompareArrows className="size-3.5" aria-hidden />
              <span>Compare Selected ({selectedTickers.length})</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)]"
          >
            <Download className="size-3.5" aria-hidden />
            <span>Export CSV</span>
          </button>
        </div>
      </header>

      {/* Asset Class Tabs + Presets */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Asset classes" className="inline-flex flex-wrap rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
          {(
            [
              { id: "all", label: "All Securities" },
              { id: "equity", label: "Equities" },
              { id: "bank_nbfc", label: "Banks & NBFCs" },
              { id: "mutual_fund", label: "Mutual Funds" },
              { id: "etf", label: "ETFs" },
            ] as Array<{ id: ScreenerAssetClass; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filters.assetClass === tab.id}
              onClick={() => setFilters((f) => ({ ...f, assetClass: tab.id }))}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                filters.assetClass === tab.id
                  ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_SCREENS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => setFilters({ ...DEFAULT_SCREENER_FILTERS, ...preset.patch })}
              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filter Controls */}
      <section className="dsp-card space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--fg)]">
            <SlidersHorizontal className="size-4 text-[var(--accent)]" aria-hidden />
            <span>Fundamental Criteria ({results.length} matching securities)</span>
          </div>
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_SCREENER_FILTERS)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--fg)]"
          >
            <RotateCcw className="size-3" aria-hidden />
            <span>Reset Filters</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="space-y-1 text-xs">
            <span className="font-semibold text-[var(--fg)]">Search Ticker / Name</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
              <input
                type="text"
                value={filters.query}
                onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
                placeholder="TCS, Bank, IT…"
                className="min-h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-8 pr-3 text-xs text-[var(--fg)]"
              />
            </div>
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-semibold text-[var(--fg)]">Sector</span>
            <select
              value={filters.sector}
              onChange={(e) => setFilters((f) => ({ ...f, sector: e.target.value }))}
              className="min-h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--fg)]"
            >
              {sectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec === "all" ? "All Sectors" : sec}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-semibold text-[var(--fg)]">Min ROE</span>
              <span className="font-mono text-[var(--accent)]">{filters.minRoe}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={35}
              value={filters.minRoe}
              onChange={(e) => setFilters((f) => ({ ...f, minRoe: Number(e.target.value) }))}
              className="w-full accent-[var(--accent)]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="font-semibold text-[var(--fg)]">Max Debt / Equity</span>
              <span className="font-mono text-[var(--accent)]">{filters.maxDebtToEquity}x</span>
            </div>
            <input
              type="range"
              min={0}
              max={5}
              step={0.1}
              value={filters.maxDebtToEquity}
              onChange={(e) =>
                setFilters((f) => ({ ...f, maxDebtToEquity: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent)]"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="font-semibold text-[var(--fg)]">Sort Order</span>
            <select
              value={filters.sortBy}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  sortBy: e.target.value as ScreenerFilters["sortBy"],
                }))
              }
              className="min-h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--fg)]"
            >
              <option value="health_desc">Highest Health Score</option>
              <option value="roe_desc">Highest ROE</option>
              <option value="growth_desc">Highest Revenue Growth</option>
              <option value="debt_asc">Lowest Debt / Equity</option>
              <option value="name_asc">Name (A–Z)</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={filters.qualityOnly}
              onChange={(e) => setFilters((f) => ({ ...f, qualityOnly: e.target.checked }))}
              className="size-4 accent-[var(--accent)]"
            />
            <span>High Quality Tier Only</span>
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              checked={filters.dividendOnly}
              onChange={(e) => setFilters((f) => ({ ...f, dividendOnly: e.target.checked }))}
              className="size-4 accent-[var(--accent)]"
            />
            <span>Dividend Payers Only</span>
          </label>
        </div>
      </section>

      {/* Screener Table */}
      <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full min-w-[780px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
              <th className="px-4 py-3">Compare</th>
              <th className="px-4 py-3">Security</th>
              <th className="px-4 py-3">Sector</th>
              <th className="px-4 py-3 text-right">Health Score</th>
              <th className="px-4 py-3 text-right">ROE</th>
              <th className="px-4 py-3 text-right">ROCE</th>
              <th className="px-4 py-3 text-right">Debt / Eq</th>
              <th className="px-4 py-3 text-right">Rev Growth</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {results.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-xs text-[var(--muted)]">
                  <Filter className="mx-auto mb-2 size-5 opacity-60" aria-hidden />
                  No securities match your current filter thresholds. Try widening ROE or selecting another asset class.
                </td>
              </tr>
            ) : (
              results.map((row) => {
                const checked = selectedTickers.includes(row.ticker);
                return (
                  <tr key={row.ticker} className="hover:bg-[var(--surface-2)]/60">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.ticker} for comparison`}
                        checked={checked}
                        disabled={!checked && selectedTickers.length >= 4}
                        onChange={() => toggleCompareTicker(row.ticker)}
                        className="size-4 accent-[var(--accent)]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[var(--fg)]">{row.name}</div>
                      <div className="font-mono text-[11px] text-[var(--muted)]">
                        {row.ticker} · {row.exchange}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--muted)]">{row.sector}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[var(--accent)]">
                      {row.healthScoreEstimate}/100
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {row.roePct !== null ? `${row.roePct.toFixed(1)}%` : "N/A"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--muted)]">
                      {row.rocePct !== null ? `${row.rocePct.toFixed(1)}%` : "N/A (Bank)"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--muted)]">
                      {row.debtToEquity !== null ? `${row.debtToEquity.toFixed(2)}x` : "N/A (Bank)"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {row.revenueGrowthPct !== null ? `${row.revenueGrowthPct.toFixed(1)}%` : "N/A"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={buildAnalysisUrl({ symbol: row.ticker, mode: "full" })}
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <span>Analyze</span>
                        <ArrowRight className="size-3" aria-hidden />
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
