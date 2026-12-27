"use client";

import {
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Copy,
  GitCompareArrows,
  Printer,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  buildSeventeenSections,
  extractNumericHealthScore,
  extractReferencePrice,
  formatCurrencyAmount,
  resolveReportCurrency,
} from "@/lib/analysis/detailedReportHelpers";
import { useAuth } from "@/lib/auth/AuthProvider";
import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import { upsertSavedReport } from "@/lib/reports/savedReportsLibrary";
import type { ResearchView } from "@/lib/research/mapResearchView";

export function StitchDetailedDspReport({
  view,
  analyzing,
  onRefresh,
  onFollowUpPrompt,
  marketQuote,
  financialStatements,
  simpleMode = false,
}: {
  view: ResearchView;
  analyzing: boolean;
  onRefresh: () => void;
  onFollowUpPrompt: (prompt: string) => void;
  marketQuote?: MarketQuotePayload | null;
  financialStatements?: FinancialStatementsPayload | null;
  simpleMode?: boolean;
}) {
  const { user } = useAuth();
  const sections = useMemo(
    () => buildSeventeenSections(view, marketQuote, financialStatements),
    [view, marketQuote, financialStatements],
  );
  const visibleSections = simpleMode ? sections.slice(0, 5) : sections;
  const healthScore = useMemo(() => extractNumericHealthScore(view), [view]);
  const referencePrice = useMemo(
    () => extractReferencePrice(view, marketQuote),
    [view, marketQuote],
  );
  const reportCurrency = useMemo(
    () => resolveReportCurrency(view, marketQuote, financialStatements),
    [view, marketQuote, financialStatements],
  );
  const resolvedAssetClass = view.assetClass ?? "equity";
  const showIndustrialDcfExplorer = resolvedAssetClass === "equity";

  // Interactive DCF Scenario Explorer (illustrative sensitivity anchored on audited server IV when available)
  const [growthRate, setGrowthRate] = useState(11);
  const [discountRate, setDiscountRate] = useState(12);
  const [terminalMultiple, setTerminalMultiple] = useState(18);
  const serverIntrinsicAnchor =
    view.serverValuation?.intrinsic_value_per_share &&
    view.serverValuation.intrinsic_value_per_share > 0
      ? view.serverValuation.intrinsic_value_per_share
      : null;
  const explorerAnchor = serverIntrinsicAnchor ?? referencePrice;

  const scenarioValue = useMemo(() => {
    if (!explorerAnchor) return null;
    const growthFactor = Math.pow(1 + growthRate / 100, 5);
    const discountFactor = Math.pow(1 + discountRate / 100, 5);
    const multipleAdjustment = terminalMultiple / 18;
    return Math.round(explorerAnchor * (growthFactor / discountFactor) * multipleAdjustment);
  }, [explorerAnchor, growthRate, discountRate, terminalMultiple]);

  const scenarioMarginOfSafety = useMemo(() => {
    if (!referencePrice || !scenarioValue) return null;
    return Math.round(((scenarioValue - referencePrice) / scenarioValue) * 100);
  }, [referencePrice, scenarioValue]);

  // Save & Share states
  const [saved, setSaved] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareConsent, setShareConsent] = useState(false);
  const [includeOwnerName, setIncludeOwnerName] = useState(false);
  const [expiryDays, setExpiryDays] = useState(30);
  const [sharing, setSharing] = useState(false);
  const [shareResult, setShareResult] = useState<{ token: string; shareUrl: string } | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const reportId = `analysis-${view.ticker.toLowerCase()}-${simpleMode ? "simple" : "detailed"}`;

  function handleSaveToLibrary(shareOverride?: { token: string; shareUrl: string }) {
    upsertSavedReport({
      id: reportId,
      title: `${view.company} (${view.ticker}) — ${simpleMode ? "Simple Search Brief" : "17-Section Detailed DSP AI Report"}`,
      ticker: view.ticker,
      companyName: view.company,
      exchange: view.exchange,
      assetClass:
        resolvedAssetClass === "bank_nbfc" ||
        resolvedAssetClass === "reit_invit" ||
        resolvedAssetClass === "mutual_fund" ||
        resolvedAssetClass === "etf" ||
        resolvedAssetClass === "comparison"
          ? resolvedAssetClass
          : "equity",
      mode: simpleMode ? "simple" : "detailed",
      summary: visibleSections[0]?.summary ?? `Research report for ${view.company}`,
      healthScore,
      verdictLabel: view.committee.finalRecommendation || "Research Brief",
      createdAt: view.analysedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      calculationVersion: view.pipelineVersion || "DSP-Pipeline-v1",
      tags: [view.ticker, view.exchange || "EQUITY", simpleMode ? "Simple Search" : "Detailed DSP AI"],
      citations: [...(view.citations ?? []), ...(view.limitations ?? [])],
      assumptions: [
        `Valuation method: ${view.valuation.method}`,
        ...(showIndustrialDcfExplorer
          ? [`DCF sensitivity sliders: ${growthRate}% growth / ${discountRate}% WACC / ${terminalMultiple}x exit`]
          : view.serverValuation?.assumptions ?? []),
      ],
      shareToken: shareOverride?.token ?? shareResult?.token ?? null,
      shareUrl: shareOverride?.shareUrl ?? shareResult?.shareUrl ?? null,
      includeOwnerName,
    });
    setSaved(true);
  }

  async function handlePublishShare() {
    if (!shareConsent) {
      setShareError("Please confirm explicit consent before creating a public report link.");
      return;
    }
    setSharing(true);
    setShareError(null);
    try {
      const res = await fetch("/api/shared-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `${view.company} (${view.ticker}) — DSP AI Indicator Research Snapshot`,
          ticker: view.ticker,
          companyName: view.company,
          exchange: view.exchange,
          sector: view.sector || "Equity Research",
          researchDate: view.analysedAt || new Date().toISOString(),
          mode: simpleMode ? "simple" : "detailed",
          executiveSummary: visibleSections[0]?.summary || "",
          healthScore,
          verdictLabel: view.committee.finalRecommendation || "Research Snapshot",
          calculationVersion: view.pipelineVersion || "DSP-Pipeline-v1",
          ownerDisplayName: user?.displayName ?? null,
          includeOwnerName,
          consentConfirmed: true,
          expiresInDays: expiryDays,
          keyMetrics: visibleSections[0]?.metrics ?? [],
          sections: visibleSections.map((s) => ({
            id: s.id,
            title: `${s.number}. ${s.title}`,
            summary: s.summary,
            metrics: s.metrics,
          })),
          citations: view.citations ?? [],
          limitations: view.limitations ?? [],
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        shareUrl?: string;
        detail?: string;
      };
      if (!res.ok || !data.token || !data.shareUrl) {
        throw new Error(data.detail || "Unable to create public share link.");
      }
      const next = { token: data.token, shareUrl: data.shareUrl };
      setShareResult(next);
      handleSaveToLibrary(next);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Failed to publish shared link.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <div
      data-testid="stitch-detailed-dsp-report"
      className="institutional-report-print mx-auto w-full max-w-[1160px] px-4 pb-36 pt-6 sm:px-6"
    >
      {/* Top Dossier Header */}
      <header className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--on-primary)]">
                <ShieldCheck className="size-3" aria-hidden />
                {simpleMode ? "Simple Search Brief" : "17-Section Detailed DSP AI Report"}
              </span>
              <span className="font-mono text-xs text-[var(--muted)]">
                {view.ticker} · {view.exchange || "NSE"}
              </span>
              {view.analysedAt ? (
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  As of{" "}
                  {new Date(view.analysedAt).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    timeZone: "UTC",
                  })}
                </span>
              ) : null}
            </div>

            <h1 className="mt-2 font-display text-[32px] font-semibold leading-tight text-[var(--fg)]">
              {view.company}
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Committee Verdict:{" "}
              <strong className="text-[var(--fg)]">{view.committee.finalRecommendation}</strong> ·
              Confidence: <span className="font-mono">{view.committee.confidence}</span>
            </p>
          </div>

          {/* Financial Health Score Badge */}
          <div className="flex items-center gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
            <div>
              <div className="flex items-center gap-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                  Financial Health
                </p>
                {view.scoringAudit?.eligibility_status === "provisional" ? (
                  <span
                    data-testid="health-score-provisional-badge"
                    className="rounded border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.06em] text-[var(--fg)]"
                  >
                    Provisional · {view.scoringAudit.coverage_pct ?? 0}%
                  </span>
                ) : null}
              </div>
              <p className="font-mono text-[28px] font-bold tabular-nums text-[var(--accent)]">
                {healthScore !== null ? `${healthScore}` : "—"}
                <span className="text-xs font-normal text-[var(--muted)]">/100</span>
              </p>
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="print:hidden mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            data-testid="report-save-button"
            onClick={() => handleSaveToLibrary()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
          >
            {saved ? (
              <BookmarkCheck className="size-3.5" aria-hidden />
            ) : (
              <BookmarkPlus className="size-3.5" aria-hidden />
            )}
            <span>{saved ? "Saved to Library" : "Save Report"}</span>
          </button>

          <button
            type="button"
            data-testid="report-share-button"
            onClick={() => setShareOpen(true)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
          >
            <Share2 className="size-3.5 text-[var(--accent)]" aria-hidden />
            <span>Share Report</span>
          </button>

          <Link
            href={`/analysis/compare?tickers=${encodeURIComponent(view.ticker)}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
          >
            <GitCompareArrows className="size-3.5 text-[var(--accent)]" aria-hidden />
            <span>Compare Peers</span>
          </Link>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
          >
            <Printer className="size-3.5" aria-hidden />
            <span>Print / PDF</span>
          </button>

          <button
            type="button"
            disabled={analyzing}
            onClick={onRefresh}
            aria-label="Refresh analysis"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--muted)] transition-colors duration-[120ms] ease-out hover:text-[var(--fg)] disabled:opacity-50"
          >
            <RefreshCw className={`size-3.5 ${analyzing ? "animate-spin" : ""}`} aria-hidden />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* Mobile Section Jump Selector */}
      <div className="print:hidden mt-4 lg:hidden">
        <label className="block space-y-1 text-xs">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Jump to Section
          </span>
          <select
            aria-label="Jump to report section"
            onChange={(e) => {
              const target = document.getElementById(e.target.value);
              target?.scrollIntoView({ behavior: "smooth" });
            }}
            className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--fg)]"
          >
            {visibleSections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {sec.number}. {sec.title}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Main 2-Column Layout: Sticky TOC + 17 Sections */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside
          aria-label="Report navigation"
          className="print:hidden sticky top-20 hidden max-h-[calc(100vh-7rem)] overflow-y-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 lg:block"
        >
          <p className="px-2 pb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
            Report Contents ({visibleSections.length})
          </p>
          <nav aria-label="Analysis sections" className="space-y-0.5">
            {visibleSections.map((sec) => (
              <a
                key={sec.id}
                href={`#${sec.id}`}
                className="flex items-start gap-2 rounded-[8px] px-2 py-1.5 text-xs text-[var(--muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--surface-2)] hover:text-[var(--fg)]"
              >
                <span className="font-mono text-[10px] text-[var(--accent)]">{sec.number}</span>
                <span className="line-clamp-1">{sec.title}</span>
              </a>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 space-y-5">
          {visibleSections.map((sec) => (
            <section
              key={sec.id}
              id={sec.id}
              data-testid={`report-section-${sec.number}`}
              className="report-module min-w-0 scroll-mt-20 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6"
            >
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-xs font-bold text-[var(--accent)]">
                  {sec.number}
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-[20px] font-semibold leading-snug text-[var(--fg)] sm:text-[22px]">
                    {sec.title}
                  </h2>
                  <p className="text-xs text-[var(--muted)]">{sec.subtitle}</p>
                </div>
              </div>

              <p className="mt-3 text-sm leading-relaxed text-[var(--fg)]">{sec.summary}</p>

              {sec.metrics.length > 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                  {sec.metrics.map((metric) => (
                    <div
                      key={metric.label}
                      className="min-w-0 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                    >
                      <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                        {metric.label}
                      </p>
                      <p className="mt-1 break-words font-mono text-sm font-semibold tabular-nums text-[var(--fg)]">
                        {metric.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              {/* Multi-Year Financial Statements / Shareholding / Scorecard Table */}
              {sec.table && sec.table.rows.length > 0 ? (
                <div className="mt-4 max-w-full overflow-x-auto rounded-[8px] border border-[var(--border)] bg-[var(--bg)]">
                  <p className="border-b border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
                    {sec.table.caption}
                  </p>
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60">
                        <th className="px-3.5 py-2 font-semibold text-[var(--fg)]">Line Item</th>
                        {sec.table.columns.map((col) => {
                          const isProseCol = /finding|note|summary|rationale/i.test(col);
                          return (
                            <th
                              key={col}
                              className={
                                isProseCol
                                  ? "min-w-[180px] px-3 py-2 text-left font-mono text-[11px] font-semibold text-[var(--fg)]"
                                  : "whitespace-nowrap px-3 py-2 text-right font-mono text-[11px] font-semibold text-[var(--fg)]"
                              }
                            >
                              {col}
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {sec.table.rows.map((row) => (
                        <tr
                          key={row.label}
                          className="border-b border-[var(--border)]/60 last:border-b-0"
                        >
                          <td className="px-3.5 py-2 font-medium text-[var(--fg)]">{row.label}</td>
                          {row.values.map((val, i) => {
                            const colHeader = sec.table?.columns[i] ?? "";
                            const isProseCol = /finding|note|summary|rationale/i.test(colHeader);
                            return (
                              <td
                                key={`${row.label}-${i}`}
                                className={
                                  isProseCol
                                    ? "min-w-[180px] max-w-[300px] whitespace-normal break-words px-3 py-2 text-left font-sans text-[11px] leading-snug text-[var(--fg)]"
                                    : "whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-[var(--fg)]"
                                }
                              >
                                {val}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {/* Interactive DCF Sensitivity Sliders embedded inside Section 12 — Operating Equities ONLY */}
              {sec.id === "valuation-dcf" && showIndustrialDcfExplorer ? (
                <div className="mt-5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-[var(--fg)]">
                    <Sliders className="size-3.5 text-[var(--accent)]" aria-hidden />
                    <span>Interactive DCF Sensitivity Explorer (Illustrative Scenario Model)</span>
                  </div>
                  <div className="mt-3 grid gap-4 sm:grid-cols-3">
                    <label className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-[var(--muted)]">5Y Growth CAGR</span>
                        <span className="font-mono font-semibold">{growthRate}%</span>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={25}
                        value={growthRate}
                        onChange={(e) => setGrowthRate(Number(e.target.value))}
                        className="w-full accent-[var(--accent)]"
                      />
                    </label>
                    <label className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-[var(--muted)]">Discount Rate (WACC)</span>
                        <span className="font-mono font-semibold">{discountRate}%</span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={18}
                        value={discountRate}
                        onChange={(e) => setDiscountRate(Number(e.target.value))}
                        className="w-full accent-[var(--accent)]"
                      />
                    </label>
                    <label className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-[var(--muted)]">Exit Multiple</span>
                        <span className="font-mono font-semibold">{terminalMultiple}x</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={30}
                        value={terminalMultiple}
                        onChange={(e) => setTerminalMultiple(Number(e.target.value))}
                        className="w-full accent-[var(--accent)]"
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-xs">
                    <span className="text-[var(--muted)]">
                      Scenario Fair Value:{" "}
                      <strong className="font-mono text-[var(--fg)]">
                        {scenarioValue
                          ? formatCurrencyAmount(scenarioValue, reportCurrency)
                          : "Reference price unavailable"}
                      </strong>
                    </span>
                    <span className="font-mono font-semibold text-[var(--accent)]">
                      {scenarioMarginOfSafety !== null
                        ? `Implied Margin of Safety: ${scenarioMarginOfSafety}%`
                        : "Connect live quote feed for MoS"}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] text-[var(--muted)]">
                    Illustrative sensitivity explorer anchored on{" "}
                    {serverIntrinsicAnchor
                      ? `audited server intrinsic value (${formatCurrencyAmount(serverIntrinsicAnchor, reportCurrency)})`
                      : "current reference price (provisional — audited DCF unavailable)"}
                    . Authoritative valuation remains the deterministic server model above.
                  </p>
                </div>
              ) : null}

              {sec.id === "valuation-dcf" && !showIndustrialDcfExplorer ? (
                <div className="mt-4 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-xs text-[var(--muted)]">
                  <strong className="text-[var(--fg)]">Asset-Class Methodology Guardrail:</strong>{" "}
                  Industrial FCFF DCF sliders are intentionally hidden for{" "}
                  <span className="font-mono uppercase text-[var(--fg)]">
                    {resolvedAssetClass.replace(/_/g, " ")}
                  </span>{" "}
                  instruments. Valuation uses{" "}
                  <span className="font-medium text-[var(--fg)]">{view.valuation.method}</span>.
                </div>
              ) : null}

              {sec.notes.length > 0 ? (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-[var(--muted)]">
                  {sec.notes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}

          {/* Quick Follow-Up Prompts */}
          <div className="print:hidden rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="section-label">Continue Research in Copilot</p>
            <div className="flex flex-wrap gap-2">
              {[
                `Explain ${view.ticker} key downside risks and governance red flags`,
                `Stress-test ${view.ticker} valuation under slower revenue growth`,
                `Compare ${view.ticker} capital allocation against sector peers`,
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onFollowUpPrompt(prompt)}
                  className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Explicit-Consent Public Share Modal */}
      {shareOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share Research Report"
          className="fixed inset-0 z-50 grid place-items-center bg-[#031427]/65 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h2 className="font-display text-[22px] font-semibold text-[var(--fg)]">
                Share Public Research Snapshot
              </h2>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                aria-label="Close share dialog"
                className="rounded-[8px] p-1 text-[var(--muted)] hover:text-[var(--fg)]"
              >
                <X className="size-4" />
              </button>
            </div>

            {shareResult ? (
              <div className="mt-4 space-y-4">
                <p className="text-xs text-[var(--success-fg)]">
                  Public read-only snapshot created. Anyone with this unique link can view
                  the approved snapshot until it expires or you revoke it in Saved Reports.
                </p>
                <div className="flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-2">
                  <code className="flex-1 truncate font-mono text-xs text-[var(--fg)]">
                    {shareResult.shareUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      const full = `${window.location.origin}${shareResult.shareUrl}`;
                      void navigator.clipboard?.writeText(full);
                      setCopiedUrl(true);
                      window.setTimeout(() => setCopiedUrl(false), 1600);
                    }}
                    className="inline-flex items-center gap-1 rounded-[8px] bg-[var(--primary)] px-2.5 py-1.5 text-xs font-semibold text-[var(--on-primary)] hover:opacity-90"
                  >
                    {copiedUrl ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    <span>{copiedUrl ? "Copied" : "Copy"}</span>
                  </button>
                </div>
                <div className="flex justify-end gap-2">
                  <Link
                    href={shareResult.shareUrl}
                    className="inline-flex min-h-9 items-center rounded-[8px] bg-[var(--secondary-brand)] px-4 text-xs font-semibold text-[var(--on-secondary)] hover:opacity-90"
                  >
                    Open Public Link
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4 text-xs">
                <p className="leading-relaxed text-[var(--muted)]">
                  Publishing creates an unguessable read-only link for this verified{" "}
                  <strong>{view.ticker}</strong> snapshot. Private account data and
                  portfolio holdings are never included.
                </p>

                <label className="block space-y-1">
                  <span className="font-semibold text-[var(--fg)]">Link Expiry</span>
                  <select
                    value={expiryDays}
                    onChange={(e) => setExpiryDays(Number(e.target.value))}
                    className="min-h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days (Recommended)</option>
                    <option value={90}>90 days</option>
                  </select>
                </label>

                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={includeOwnerName}
                    onChange={(e) => setIncludeOwnerName(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--accent)]"
                  />
                  <span className="text-[var(--fg)]">
                    Display my name ({user?.displayName || "Owner"}) as snapshot curator
                  </span>
                </label>

                <label className="flex items-start gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <input
                    type="checkbox"
                    data-testid="share-consent-checkbox"
                    checked={shareConsent}
                    onChange={(e) => setShareConsent(e.target.checked)}
                    className="mt-0.5 size-4 accent-[var(--accent)]"
                  />
                  <span className="font-semibold text-[var(--fg)]">
                    I explicitly consent to making this read-only research snapshot publicly
                    accessible via a unique share link.
                  </span>
                </label>

                {shareError ? (
                  <p role="alert" className="text-[var(--danger-fg)]">
                    {shareError}
                  </p>
                ) : null}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShareOpen(false)}
                    className="min-h-9 rounded-[8px] border border-[var(--border)] px-4 font-semibold text-[var(--fg)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="share-confirm-publish"
                    disabled={sharing || !shareConsent}
                    onClick={() => void handlePublishShare()}
                    className="min-h-9 rounded-[8px] bg-[var(--primary)] px-4 font-semibold text-[var(--on-primary)] hover:opacity-90 disabled:opacity-50"
                  >
                    {sharing ? "Publishing…" : "Create Public Link"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
