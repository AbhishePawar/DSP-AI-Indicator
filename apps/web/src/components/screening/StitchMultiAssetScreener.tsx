"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Download,
  GitCompareArrows,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";

import {
  applyScreenerFilters,
  buildScreenerUniverse,
  DEFAULT_SCREENER_FILTERS,
  parseNaturalLanguageScreen,
  screenerItemsToCsv,
  type ScreenerAssetCategory,
  type ScreenerFilters,
} from "@/lib/screening/multiAssetScreener";

const CATEGORIES: readonly ScreenerAssetCategory[] = [
  "All",
  "Equities",
  "Banks & NBFCs",
  "REITs & InvITs",
  "Funds & ETFs",
  "Bonds",
];

const NL_PRESETS = [
  "High ROE > 20% low debt equities",
  "Banks & NBFCs with strong ROE > 14%",
  "REITs & InvITs with dividend yield",
  "Debt-free dividend equities",
];

export function StitchMultiAssetScreener() {
  const router = useRouter();
  const universe = useMemo(() => buildScreenerUniverse(), []);

  const [nlPrompt, setNlPrompt] = useState("");
  const [filters, setFilters] = useState<ScreenerFilters>(DEFAULT_SCREENER_FILTERS);
  const [selectedTickers, setSelectedTickers] = useState<string[]>([]);

  const results = useMemo(
    () => applyScreenerFilters(universe, filters),
    [universe, filters],
  );

  function handleApplyNlPrompt(e: React.FormEvent) {
    e.preventDefault();
    if (!nlPrompt.trim()) return;
    setFilters((prev) => parseNaturalLanguageScreen(nlPrompt, prev));
  }

  function toggleTickerSelection(ticker: string) {
    setSelectedTickers((prev) => {
      if (prev.includes(ticker)) return prev.filter((t) => t !== ticker);
      if (prev.length >= 4) return prev;
      return [...prev, ticker];
    });
  }

  function handleExportCsv() {
    const csv = screenerItemsToCsv(results);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dsp-multi-asset-screen.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div data-testid="stitch-multi-asset-screener" className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
            MULTI-ASSET DISCOVERY ENGINE
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            Multi-Asset Financial Screener
          </h1>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            Screen Equities, Banks &amp; NBFCs, REITs &amp; InvITs, Funds &amp; ETFs, and
            Bonds using plain-English rules or explicit financial thresholds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedTickers.length >= 2 && (
            <button
              type="button"
              onClick={() =>
                router.push(
                  `/analysis/compare?tickers=${encodeURIComponent(selectedTickers.join(","))}`,
                )
              }
              data-testid="screener-compare-selected"
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#116C70] px-3.5 py-2 text-[13px] font-bold text-white hover:bg-[#0d5558]"
            >
              <GitCompareArrows className="size-4" aria-hidden />
              Compare Selected ({selectedTickers.length})
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="screener-export-csv"
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
          >
            <Download className="size-4" aria-hidden />
            Export CSV ({results.length})
          </button>
        </div>
      </header>

      {/* Natural Language Screen Bar */}
      <form
        onSubmit={handleApplyNlPrompt}
        className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 space-y-3"
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Sparkles
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--accent)]"
              aria-hidden
            />
            <input
              type="text"
              value={nlPrompt}
              onChange={(e) => setNlPrompt(e.target.value)}
              placeholder='Describe your screen (e.g. "High ROE > 20% low debt equities" or "REITs with dividend")…'
              aria-label="Natural language screening query"
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-2 pl-9 pr-3 text-[13px] text-[var(--fg)]"
            />
          </div>
          <button
            type="submit"
            data-testid="screener-apply-nl"
            className="rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
          >
            Apply Screen Rule
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
            Presets:
          </span>
          {NL_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setNlPrompt(preset);
                setFilters(parseNaturalLanguageScreen(preset, DEFAULT_SCREENER_FILTERS));
              }}
              className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              {preset}
            </button>
          ))}
        </div>
      </form>

      {/* Asset Class Tabs + Numeric Filter Panel */}
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label="Asset class categories" className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((cat) => {
              const active = filters.assetClass === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilters((prev) => ({ ...prev, assetClass: cat }))}
                  className={`rounded-full px-3 py-1 text-[12px] font-bold transition-colors ${
                    active
                      ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                      : "border border-[var(--border)] bg-[var(--surface-low)] text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setNlPrompt("");
              setFilters(DEFAULT_SCREENER_FILTERS);
            }}
            className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--muted-foreground)] hover:text-[var(--fg)]"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Reset Filters
          </button>
        </div>

        <div className="grid gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="scr-search" className="mb-1 block text-[11px] font-bold text-[var(--muted-foreground)]">
              Search Issuer / Sector
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <input
                id="scr-search"
                type="text"
                value={filters.search}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, search: e.target.value }))
                }
                placeholder="Ticker or sector…"
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-1.5 pl-8 pr-2.5 text-[12px] text-[var(--fg)]"
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-bold">
              <label htmlFor="scr-roe" className="text-[var(--muted-foreground)]">
                Min ROE
              </label>
              <span className="font-mono text-[var(--accent)]">{filters.minRoePct}%</span>
            </div>
            <input
              id="scr-roe"
              type="range"
              min={0}
              max={40}
              step={2}
              value={filters.minRoePct}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, minRoePct: Number(e.target.value) }))
              }
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] font-bold">
              <label htmlFor="scr-de" className="text-[var(--muted-foreground)]">
                Max Debt / Equity
              </label>
              <span className="font-mono text-[var(--accent)]">
                {filters.maxDebtToEquity >= 5 ? "Any" : `${filters.maxDebtToEquity.toFixed(1)}x`}
              </span>
            </div>
            <input
              id="scr-de"
              type="range"
              min={0}
              max={5}
              step={0.25}
              value={filters.maxDebtToEquity}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  maxDebtToEquity: Number(e.target.value),
                }))
              }
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </div>

          <div>
            <label htmlFor="scr-sort" className="mb-1 block text-[11px] font-bold text-[var(--muted-foreground)]">
              Sort Results
            </label>
            <select
              id="scr-sort"
              value={filters.sortBy}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  sortBy: e.target.value as ScreenerFilters["sortBy"],
                }))
              }
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--fg)]"
            >
              <option value="roe">Highest ROE</option>
              <option value="roce">Highest ROCE</option>
              <option value="growth">Highest Revenue Growth</option>
              <option value="debt">Lowest Debt / Equity</option>
              <option value="name">Issuer Name (A–Z)</option>
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)]">
              <input
                type="checkbox"
                checked={filters.dividendOnly}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, dividendOnly: e.target.checked }))
                }
                className="accent-[var(--accent)]"
              />
              Dividend / Yield Only
            </label>
          </div>
        </div>
      </section>

      {/* Screener Results Table */}
      <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-low)] px-4 py-2.5 text-[12px]">
          <span className="flex items-center gap-1.5 font-bold text-[var(--fg)]">
            <SlidersHorizontal className="size-3.5 text-[var(--accent)]" aria-hidden />
            {results.length} matching securities (select up to 4 to compare)
          </span>
          <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
            Reference catalogue baseline · Open Detailed Analysis for live pipeline
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--bg)] font-mono text-[11px] uppercase text-[var(--muted-foreground)]">
                <th className="px-3 py-2.5">Compare</th>
                <th className="px-3 py-2.5">Security</th>
                <th className="px-3 py-2.5">Asset Class</th>
                <th className="px-3 py-2.5 text-right">ROE</th>
                <th className="px-3 py-2.5 text-right">ROCE</th>
                <th className="px-3 py-2.5 text-right">Debt/Eq</th>
                <th className="px-3 py-2.5 text-right">Rev Growth</th>
                <th className="px-3 py-2.5">Asset Specific</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {results.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-10 text-center text-[13px] text-[var(--muted-foreground)]"
                  >
                    No securities match the current threshold filters. Try relaxing ROE or Debt/Equity bounds.
                  </td>
                </tr>
              ) : (
                results.map((item) => {
                  const checked = selectedTickers.includes(item.ticker);
                  return (
                    <tr
                      key={item.ticker}
                      className="transition-colors hover:bg-[var(--surface-low)]/70"
                    >
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTickerSelection(item.ticker)}
                          aria-label={`Select ${item.ticker} for comparison`}
                          className="size-4 accent-[var(--accent)]"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-bold text-[var(--fg)]">{item.name}</p>
                        <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
                          {item.exchange}: {item.ticker} · {item.sector}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--fg)]">
                          {item.assetClass}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-[var(--fg)]">
                        {item.roePct !== null ? `${item.roePct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[var(--fg)]">
                        {item.rocePct !== null ? `${item.rocePct.toFixed(1)}%` : "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[var(--fg)]">
                        {item.debtToEquity !== null ? `${item.debtToEquity.toFixed(2)}x` : "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[var(--fg)]">
                        {item.revenueGrowthPct !== null
                          ? `${item.revenueGrowthPct > 0 ? "+" : ""}${item.revenueGrowthPct.toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-[var(--muted-foreground)]">
                        <span className="font-semibold text-[var(--fg)]">
                          {item.assetMetricValue}
                        </span>{" "}
                        ({item.assetMetricLabel})
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Link
                          href={`/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(item.ticker)}`}
                          className="inline-flex items-center gap-1 rounded-[6px] bg-[#14243B] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                        >
                          Detailed Report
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
      </section>
    </div>
  );
}
