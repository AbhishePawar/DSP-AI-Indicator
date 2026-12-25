"use client";

import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
import {
  filterComparisonRows,
  resolveComparisonSecurity,
  type ComparisonTab,
} from "@/lib/analysis/comparisonHelpers";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import { upsertSavedReport } from "@/lib/reports/savedReportsLibrary";

const DEFAULT_TICKERS = ["TCS", "INFY", "HDFCBANK"];

export function StitchCompanyComparisonView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialTickers = useMemo(() => {
    const raw = searchParams?.get("tickers");
    if (!raw) return DEFAULT_TICKERS;
    const parsed = raw
      .split(",")
      .map((t) => t.trim().toUpperCase())
      .filter(Boolean);
    return parsed.length > 0 ? Array.from(new Set(parsed)).slice(0, 4) : DEFAULT_TICKERS;
  }, [searchParams]);

  const [tickers, setTickers] = useState<string[]>(initialTickers);
  const [addInput, setAddInput] = useState("");
  const [activeTab, setActiveTab] = useState<ComparisonTab>("all");
  const [saved, setSaved] = useState(false);

  const securities = useMemo(
    () => tickers.map((t) => resolveComparisonSecurity(t)),
    [tickers],
  );
  const rows = useMemo(() => filterComparisonRows(activeTab), [activeTab]);

  const suggestions = useMemo(() => {
    const q = addInput.trim().toLowerCase();
    if (!q) return [];
    return COMPANY_CATALOGUE.filter(
      (c) =>
        !tickers.includes(c.ticker.toUpperCase()) &&
        (c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)),
    ).slice(0, 5);
  }, [addInput, tickers]);

  function addTicker(tickerRaw: string) {
    const sym = tickerRaw.trim().toUpperCase();
    if (!sym || tickers.includes(sym) || tickers.length >= 4) return;
    setTickers((prev) => [...prev, sym]);
    setAddInput("");
    setSaved(false);
  }

  function handleAddSubmit(event: FormEvent) {
    event.preventDefault();
    addTicker(addInput);
  }

  function removeTicker(ticker: string) {
    if (tickers.length <= 1) return;
    setTickers((prev) => prev.filter((t) => t !== ticker));
    setSaved(false);
  }

  function handleAskFollowUp() {
    const prompt = `Compare ${tickers.join(", ")} across profitability, balance sheet resilience, valuation discipline, and long-term compounding moat.`;
    try {
      window.sessionStorage.setItem(
        PENDING_FRONT_PAGE_PROMPT_KEY,
        JSON.stringify({
          prompt,
          mode: "buffett",
          symbol: tickers[0] ?? null,
        }),
      );
    } catch {
      // Ignore storage errors
    }
    router.push(`/copilot?q=${encodeURIComponent(prompt)}&symbol=${encodeURIComponent(tickers[0] ?? "")}`);
  }

  function handleSaveComparison() {
    upsertSavedReport({
      id: `compare-${tickers.join("-").toLowerCase()}`,
      title: `Comparison Matrix: ${tickers.join(" vs ")}`,
      ticker: tickers[0] ?? "COMPARE",
      companyName: tickers.join(" vs "),
      assetClass: "comparison",
      mode: "detailed",
      summary: `Side-by-side comparison of ${tickers.join(", ")} across Financial Health Score, Valuation & DCF, Profitability & Moat, and Forensic & Payout metrics.`,
      healthScore: securities[0]?.healthScore ?? null,
      verdictLabel: `${tickers.length} Securities Compared`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      calculationVersion: "DSP-Compare-v1",
      tags: ["Comparison", ...tickers],
      citations: [],
      assumptions: ["Asset-class appropriate ratios enforced (bank ratios separated from non-financials)."],
    });
    setSaved(true);
  }

  return (
    <div data-testid="stitch-company-comparison" className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <p className="section-label">Side-by-Side Security Comparison (Up to 4 Securities)</p>
          <h1 className="font-display text-[30px] font-semibold leading-tight text-[var(--fg)]">
            Dynamic Multi-Security Comparison Matrix
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Benchmark profitability, valuation style, solvency, and payout profiles side-by-side with asset-class safeguards.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSaveComparison}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)]"
          >
            {saved ? (
              <BookmarkCheck className="size-3.5 text-[var(--success-fg)]" aria-hidden />
            ) : (
              <BookmarkPlus className="size-3.5 text-[var(--dsp-gold-text)]" aria-hidden />
            )}
            <span>{saved ? "Saved to Library" : "Save Comparison"}</span>
          </button>

          <button
            type="button"
            data-testid="compare-ask-copilot"
            onClick={handleAskFollowUp}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] hover:opacity-90"
          >
            <Sparkles className="size-3.5" aria-hidden />
            <span>Ask DSP AI About These {tickers.length}</span>
          </button>
        </div>
      </header>

      {/* Security Selector Bar */}
      <section className="dsp-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {securities.map((sec) => (
              <span
                key={sec.ticker}
                data-testid={`compare-chip-${sec.ticker}`}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1 text-xs font-semibold text-[var(--fg)]"
              >
                <span className="font-mono text-[var(--accent)]">{sec.ticker}</span>
                <span className="hidden sm:inline">{sec.name}</span>
                {tickers.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => removeTicker(sec.ticker)}
                    aria-label={`Remove ${sec.ticker}`}
                    className="rounded-full p-0.5 text-[var(--muted)] hover:text-[var(--danger-fg)]"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                ) : null}
              </span>
            ))}
          </div>

          {tickers.length < 4 ? (
            <form onSubmit={handleAddSubmit} className="relative flex items-center gap-2">
              <input
                type="text"
                data-testid="compare-add-input"
                value={addInput}
                onChange={(e) => setAddInput(e.target.value.toUpperCase())}
                placeholder="Add ticker (max 4)…"
                className="min-h-9 w-44 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={!addInput.trim()}
                className="inline-flex min-h-9 items-center gap-1 rounded-[8px] bg-[var(--secondary-brand)] px-3 text-xs font-semibold text-[var(--on-secondary)] hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="size-3.5" aria-hidden />
                <span>Add</span>
              </button>

              {suggestions.length > 0 ? (
                <ul className="absolute left-0 top-[calc(100%+4px)] z-20 w-64 overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-lg">
                  {suggestions.map((c) => (
                    <li key={c.ticker}>
                      <button
                        type="button"
                        onClick={() => addTicker(c.ticker)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--surface-2)]"
                      >
                        <span className="truncate font-medium text-[var(--fg)]">{c.name}</span>
                        <span className="font-mono text-[var(--accent)]">{c.ticker}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </form>
          ) : (
            <span className="font-mono text-[11px] text-[var(--muted)]">Maximum 4 securities selected</span>
          )}
        </div>
      </section>

      {/* Comparison Tabs */}
      <div role="tablist" aria-label="Comparison metric categories" className="inline-flex flex-wrap rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
        {(
          [
            { id: "all", label: "All Metrics" },
            { id: "valuation", label: "Valuation & DCF" },
            { id: "profitability", label: "Profitability & Moat" },
            { id: "forensic", label: "Forensic & Payout" },
          ] as Array<{ id: ComparisonTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-testid={`compare-tab-${tab.id}`}
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-[8px] px-3.5 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
              activeTab === tab.id
                ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                : "text-[var(--muted)] hover:text-[var(--fg)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Comparison Matrix Table */}
      <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full min-w-[680px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]">
              <th className="w-[240px] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Metric
              </th>
              {securities.map((sec) => (
                <th key={sec.ticker} className="px-4 py-3">
                  <div className="font-mono text-xs font-bold text-[var(--accent)]">
                    {sec.ticker}
                  </div>
                  <div className="text-xs font-semibold text-[var(--fg)]">{sec.name}</div>
                  <div className="text-[10px] font-normal text-[var(--muted)]">{sec.sector}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {rows.map((row) => {
              const vals = row.numericValue
                ? securities.map((s) => row.numericValue!(s))
                : [];
              const validNums = vals.filter((v): v is number => typeof v === "number");
              const bestVal =
                validNums.length > 1
                  ? row.higherIsBetter === false
                    ? Math.min(...validNums)
                    : Math.max(...validNums)
                  : null;

              return (
                <tr key={row.id} className="hover:bg-[var(--surface-2)]/50">
                  <td className="px-4 py-3 font-semibold text-[var(--fg)]">{row.label}</td>
                  {securities.map((sec, idx) => {
                    const num = vals[idx];
                    const isBest =
                      bestVal !== null && typeof num === "number" && num === bestVal;
                    return (
                      <td
                        key={sec.ticker}
                        className={`px-4 py-3 font-mono tabular-nums ${
                          isBest
                            ? "font-bold text-[var(--success-fg)]"
                            : "text-[var(--fg)]"
                        }`}
                      >
                        {row.format(sec)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            <tr className="bg-[var(--surface-2)]/40">
              <td className="px-4 py-3 font-semibold text-[var(--muted)]">Full 17-Section Report</td>
              {securities.map((sec) => (
                <td key={sec.ticker} className="px-4 py-3">
                  <Link
                    href={buildAnalysisUrl({ symbol: sec.ticker, mode: "full" })}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                  >
                    <span>Analyze {sec.ticker}</span>
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
