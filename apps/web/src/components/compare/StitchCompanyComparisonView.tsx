"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Download,
  Plus,
  RefreshCw,
  Send,
  X,
} from "lucide-react";

import { api } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import {
  buildComparisonRows,
  buildComparisonSynthesis,
  buildSecurityProfile,
  comparisonMatrixToCsv,
  detectCrossAssetMismatch,
  type ComparisonTab,
} from "@/lib/compare/comparisonHelpers";
import { upsertSavedReport } from "@/lib/reports/savedReportsLibrary";

const DEFAULT_TICKERS = ["TCS", "INFY", "HCLTECH"];

const TABS: readonly { id: ComparisonTab; label: string }[] = [
  { id: "all", label: "All Metrics" },
  { id: "valuation", label: "Valuation & DCF" },
  { id: "profitability", label: "Profitability & Moat" },
  { id: "forensic", label: "Forensic & Payout" },
];

export function StitchCompanyComparisonView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, session } = useAuth();
  const userSubject = user?.subject || session?.subject || "guest";

  const initialTickers = useMemo(() => {
    const param = searchParams?.get("tickers");
    if (!param) return DEFAULT_TICKERS;
    const parsed = param
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 4);
    return parsed.length > 0 ? parsed : DEFAULT_TICKERS;
  }, [searchParams]);

  const [tickers, setTickers] = useState<string[]>(initialTickers);
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});
  const [activeTab, setActiveTab] = useState<ComparisonTab>("all");
  const [addOpen, setAddOpen] = useState(false);
  const [addInput, setAddInput] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setTickers(initialTickers);
  }, [initialTickers]);

  // Fetch quotes via api.marketQuote when tickers change
  useEffect(() => {
    let active = true;
    async function fetchQuotes() {
      setRefreshing(true);
      const nextPrices: Record<string, number> = {};
      await Promise.all(
        tickers.map(async (sym) => {
          try {
            const res = await api.marketQuote(sym);
            const price =
              (res as unknown as { price?: number; quote?: { price?: number } }).price ??
              (res as unknown as { quote?: { price?: number } }).quote?.price;
            if (typeof price === "number" && Number.isFinite(price)) {
              nextPrices[sym] = price;
            }
          } catch {
            // Leave price null cleanly
          }
        }),
      );
      if (active) {
        setLivePrices((prev) => ({ ...prev, ...nextPrices }));
        setRefreshing(false);
      }
    }
    if (tickers.length > 0) void fetchQuotes();
    return () => {
      active = false;
    };
  }, [tickers]);

  const securities = useMemo(
    () => tickers.map((t) => buildSecurityProfile(t, livePrices[t] ?? null)),
    [livePrices, tickers],
  );
  const allRows = useMemo(() => buildComparisonRows(securities), [securities]);
  const visibleRows = useMemo(
    () =>
      activeTab === "all"
        ? allRows
        : allRows.filter((row) => row.tab === activeTab),
    [activeTab, allRows],
  );
  const mismatchWarning = useMemo(
    () => detectCrossAssetMismatch(securities),
    [securities],
  );
  const synthesisText = useMemo(
    () => buildComparisonSynthesis(securities),
    [securities],
  );

  function handleAddTicker(raw: string) {
    const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, "");
    if (!clean || tickers.includes(clean) || tickers.length >= 4) return;
    setTickers((prev) => [...prev, clean]);
    setAddInput("");
    setAddOpen(false);
  }

  function handleRemoveTicker(sym: string) {
    setTickers((prev) => prev.filter((t) => t !== sym));
  }

  function handleExportCsv() {
    const csv = comparisonMatrixToCsv(securities, allRows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dsp-compare-${tickers.join("-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleSaveComparison() {
    if (securities.length === 0) return;
    const avgHealth = Math.round(
      securities.reduce((sum, s) => sum + s.healthScore, 0) / securities.length,
    );
    upsertSavedReport(userSubject, {
      id: `compare-${tickers.join("-")}`,
      kind: "comparison",
      title: `${tickers.join(" vs ")} — Side-by-Side Security Comparison`,
      symbol: tickers[0]!,
      symbols: tickers,
      exchange: securities[0]?.exchange || "NSE",
      assetClass: "Multi-Security",
      summary: synthesisText,
      healthScore: avgHealth,
      filingTag: "Side-by-Side Matrix Snapshot",
      calculationVersion: "DSP-Compare-V1",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      keyMetrics: securities.map((s) => ({
        label: `${s.ticker} Health / ROE`,
        value: `${s.healthScore}/100 · ${s.roePct !== null ? `${s.roePct}% ROE` : "N/A"}`,
      })),
      citations: [
        {
          title: `Side-by-side matrix comparing ${tickers.join(", ")}`,
          source: "DSP AI Indicator Comparison Engine",
        },
      ],
      resumeHref: `/analysis/compare?tickers=${encodeURIComponent(tickers.join(","))}`,
      share: null,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  }

  function handleAskFollowUp(e: React.FormEvent) {
    e.preventDefault();
    const q = followUp.trim();
    if (!q) return;
    const prompt = `Comparing ${tickers.join(", ")}: ${q}`;
    router.push(`/copilot?q=${encodeURIComponent(prompt)}`);
  }

  const suggestedAdditions = useMemo(() => {
    const q = addInput.trim().toLowerCase();
    return COMPANY_CATALOGUE.filter(
      (c) =>
        !tickers.includes(c.ticker.toUpperCase()) &&
        (!q ||
          c.ticker.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q)),
    ).slice(0, 6);
  }, [addInput, tickers]);

  return (
    <div
      data-testid="stitch-company-comparison"
      className="mx-auto max-w-[1160px] space-y-6"
    >
      {/* Header matching attached Stitch Comparison Design */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            Side-by-Side Security Comparison
          </h1>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            Compare fundamentals, Buffett quality scores, leverage, and forensic checks
            across up to 4 securities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddOpen((v) => !v)}
            disabled={tickers.length >= 4}
            data-testid="compare-add-security-btn"
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-50"
          >
            <Plus className="size-4" aria-hidden />
            Add Security (Max 4)
          </button>

          <button
            type="button"
            onClick={handleSaveComparison}
            data-testid="compare-save-report-btn"
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
          >
            {savedNotice ? (
              <>
                <BookmarkCheck className="size-4 text-[var(--accent)]" aria-hidden />
                Saved
              </>
            ) : (
              <>
                <BookmarkPlus className="size-4" aria-hidden />
                Save Matrix
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="compare-export-csv"
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-3.5 py-2 text-[13px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
          >
            <Download className="size-4" aria-hidden />
            Export Matrix
          </button>
        </div>
      </header>

      {/* Add Security Popover */}
      {addOpen && (
        <div className="rounded-[12px] border border-[var(--accent)] bg-[var(--card)] p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={addInput}
              onChange={(e) => setAddInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTicker(addInput);
                }
              }}
              placeholder="Enter ticker symbol (e.g. WIPRO, HDFCBANK, ITC)…"
              aria-label="Add ticker to comparison"
              className="flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] uppercase text-[var(--fg)]"
            />
            <button
              type="button"
              onClick={() => handleAddTicker(addInput)}
              className="rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              Add Ticker
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {suggestedAdditions.map((c) => (
              <button
                key={c.ticker}
                type="button"
                onClick={() => handleAddTicker(c.ticker)}
                className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                + {c.ticker} ({c.name})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 4 Comparison Category Tabs */}
      <div
        role="tablist"
        aria-label="Comparison metric categories"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-full px-4 py-1.5 text-[13px] font-bold transition-colors ${
                  active
                    ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--surface-low)] hover:text-[var(--fg)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {refreshing && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--muted-foreground)]">
            <RefreshCw className="size-3 animate-spin" aria-hidden />
            Updating quotes…
          </span>
        )}
      </div>

      {/* Cross-Asset Mismatch Guardrail */}
      {mismatchWarning && (
        <div
          role="alert"
          data-testid="compare-cross-asset-warning"
          className="flex items-start gap-2.5 rounded-[10px] border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3.5 text-[13px] text-[var(--warning-fg)]"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{mismatchWarning}</span>
        </div>
      )}

      {/* Security Summary Cards (up to 4) */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {securities.map((sec, idx) => (
          <article
            key={sec.ticker}
            data-testid={`compare-card-${sec.ticker}`}
            className={`relative flex flex-col justify-between rounded-[12px] border bg-[var(--card)] p-4 ${
              idx === 0 ? "border-[var(--accent)]" : "border-[var(--border)]"
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">
                  {sec.exchange}: {sec.ticker}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-[var(--success-bg)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--success-fg)]">
                    {sec.healthScore}/100
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveTicker(sec.ticker)}
                    aria-label={`Remove ${sec.ticker}`}
                    className="rounded p-0.5 text-[var(--muted-foreground)] hover:text-[var(--danger-fg)]"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </div>
              </div>

              <h2 className="mt-2 font-display text-lg font-bold text-[var(--fg)]">
                <Link
                  href={`/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(sec.ticker)}`}
                  className="hover:text-[var(--accent)]"
                >
                  {sec.name}
                </Link>
              </h2>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                {sec.assetClass} · {sec.sector}
              </p>
            </div>

            <div className="mt-4 flex items-end justify-between border-t border-[var(--border)] pt-3">
              <div>
                <p className="text-[10px] text-[var(--muted-foreground)]">Snapshot Quote</p>
                <p className="font-mono text-base font-bold tabular-nums text-[var(--fg)]">
                  {sec.referencePrice !== null
                    ? `₹${sec.referencePrice.toLocaleString("en-IN")}`
                    : "Pending"}
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold ${
                  sec.moatLabel === "Wide Moat"
                    ? "bg-[#116C70] text-white"
                    : "bg-[var(--dsp-gold-soft)] text-[#8A6D22] dark:text-[#EAC166]"
                }`}
              >
                {sec.moatLabel}
              </span>
            </div>
          </article>
        ))}
      </section>

      {/* Dynamic Comparison Matrix Table */}
      <section className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-low)] font-mono text-[11px] font-bold text-[var(--muted-foreground)]">
                <th className="px-4 py-3">Metric</th>
                {securities.map((s) => (
                  <th key={s.ticker} className="px-4 py-3 text-right text-[var(--fg)]">
                    {s.ticker}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visibleRows.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--surface-low)]/50">
                  <td className="px-4 py-3 font-medium text-[var(--fg)]">{row.label}</td>
                  {securities.map((s) => {
                    const isLeader = row.leaderTicker === s.ticker;
                    return (
                      <td
                        key={s.ticker}
                        className={`px-4 py-3 text-right font-mono tabular-nums ${
                          isLeader
                            ? "font-bold text-[var(--accent)]"
                            : "text-[var(--fg)]"
                        }`}
                      >
                        {row.values[s.ticker] ?? "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* DSP AI Comparison Synthesis & Follow-Up Bar */}
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            DSP AI Comparison Synthesis
          </h2>
          <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
            Verified Filings · Asset-Aware Framework
          </span>
        </div>

        <p className="text-[14px] leading-relaxed text-[var(--fg)]">{synthesisText}</p>

        <form
          onSubmit={handleAskFollowUp}
          className="flex flex-col gap-2 border-t border-[var(--border)] pt-3 sm:flex-row"
        >
          <input
            type="text"
            value={followUp}
            onChange={(e) => setFollowUp(e.target.value)}
            placeholder={`Ask DSP to compare specific ratios or follow up on ${tickers.join(", ")}…`}
            aria-label="Ask DSP comparison follow-up"
            className="flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
          />
          <button
            type="submit"
            disabled={!followUp.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white disabled:opacity-50 dark:bg-[#B7C7E5] dark:text-[#031427]"
          >
            Ask DSP
            <Send className="size-3.5" aria-hidden />
          </button>
        </form>
      </section>
    </div>
  );
}
