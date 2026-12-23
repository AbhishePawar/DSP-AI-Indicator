"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  GitCompareArrows,
  Printer,
  RotateCcw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";

import { useAuth } from "@/lib/auth/AuthProvider";
import type { ResearchView } from "@/lib/research/mapResearchView";
import {
  computeUserAdjustedDcf,
  computeValuationSpreads,
  DEFAULT_DCF_INPUTS,
  extractHealthScore,
  MOBILE_JUMP_GROUPS,
  parseNumericValue,
  SEVENTEEN_SECTIONS,
  type DcfScenarioInputs,
} from "@/lib/research/detailedReportHelpers";
import {
  buildSocialShareUrl,
  upsertSavedReport,
  type SavedReportShareState,
  type SocialChannel,
} from "@/lib/reports/savedReportsLibrary";

export function StitchDetailedDspReport({ view }: { view: ResearchView }) {
  const { user, session } = useAuth();
  const userSubject = user?.subject || session?.subject || "guest";

  const [dcfInputs, setDcfInputs] = useState<DcfScenarioInputs>(DEFAULT_DCF_INPUTS);
  const [savedNotice, setSavedNotice] = useState(false);

  // Public Share Modal State
  const [shareOpen, setShareOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [includeOwnerName, setIncludeOwnerName] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState<number>(30);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [activeShare, setActiveShare] = useState<SavedReportShareState | null>(null);
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);

  // Derived data declared BEFORE callbacks (satisfies react-hooks lint rules cleanly)
  const healthScore = useMemo(() => extractHealthScore(view), [view]);
  const baselineIntrinsic = useMemo(
    () => parseNumericValue(view.valuation?.intrinsicValue),
    [view.valuation?.intrinsicValue],
  );
  const referencePrice = useMemo(
    () => parseNumericValue(view.valuation?.currentPrice),
    [view.valuation?.currentPrice],
  );
  const baselineSpreads = useMemo(
    () => computeValuationSpreads(baselineIntrinsic, referencePrice),
    [baselineIntrinsic, referencePrice],
  );
  const dcfSensitivity = useMemo(
    () => computeUserAdjustedDcf(baselineIntrinsic, referencePrice, dcfInputs),
    [baselineIntrinsic, referencePrice, dcfInputs],
  );

  const allKeyMetrics = useMemo(() => {
    const items: Array<{ label: string; value: string }> = [
      { label: "Health Score", value: healthScore !== null ? `${healthScore} / 100` : "Data unavailable" },
      { label: "Reference Price", value: view.valuation?.currentPrice || "Data unavailable" },
      { label: "Engine Intrinsic Value", value: view.valuation?.intrinsicValue || "Data unavailable" },
      {
        label: "Margin of Safety",
        value:
          baselineSpreads.marginOfSafetyPct !== null
            ? `${baselineSpreads.marginOfSafetyPct > 0 ? "+" : ""}${baselineSpreads.marginOfSafetyPct}%`
            : view.valuation?.marginOfSafety || "Data unavailable",
      },
      {
        label: "Potential Upside",
        value:
          baselineSpreads.potentialUpsidePct !== null
            ? `${baselineSpreads.potentialUpsidePct > 0 ? "+" : ""}${baselineSpreads.potentialUpsidePct}%`
            : "Data unavailable",
      },
      ...view.financial.metrics.slice(0, 6),
    ];
    return items;
  }, [baselineSpreads, healthScore, view.financial.metrics, view.valuation]);

  const citationsList = useMemo(() => {
    const items: Array<{ title: string; source: string; period?: string }> = [
      {
        title: `${view.company} (${view.ticker}) Primary Financial Pipeline Output`,
        source: `DSP AI Indicator · ${view.exchange}`,
        period: view.analysedAt ? view.analysedAt.slice(0, 10) : "Latest Snapshot",
      },
      {
        title: `Valuation Model: ${view.valuation.method || "Intrinsic Valuation"}`,
        source: "DSP Valuation Engine",
        period: view.valuation.confidence || undefined,
      },
    ];
    if (view.transparency?.sources?.length) {
      for (const src of view.transparency.sources.slice(0, 8)) {
        items.push({
          title: typeof src === "string" ? src : String(src),
          source: "Filing / Data Connector",
        });
      }
    }
    return items;
  }, [view]);

  const reportId = `detailed-${view.ticker.toUpperCase()}`;

  const handleSaveToLibrary = useCallback(
    (shareOverride?: SavedReportShareState | null) => {
      upsertSavedReport(userSubject, {
        id: reportId,
        kind: "detailed",
        title: `${view.company} (${view.ticker}) — 17-Section Detailed DSP AI Analysis`,
        symbol: view.ticker.toUpperCase(),
        symbols: [view.ticker.toUpperCase()],
        exchange: view.exchange || "NSE",
        assetClass: "Equity",
        summary:
          view.committee.supportingReasons[0] ||
          `Institutional 17-section DSP analysis for ${view.company} (${view.ticker}).`,
        healthScore,
        filingTag: `Detailed DSP · ${view.analysedAt ? view.analysedAt.slice(0, 10) : "Verified Snapshot"}`,
        calculationVersion: "DSP-17S-V1",
        createdAt: view.analysedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        keyMetrics: allKeyMetrics.slice(0, 10),
        buffettSummary: view.buffett?.summary || view.businessQuality.decision,
        forensicSummary:
          view.financialStrength.warnings.join("; ") ||
          "No unresolved critical forensic flags reported in active stage metrics.",
        valuationSummary: `Intrinsic Value: ${view.valuation.intrinsicValue} vs Reference Price: ${view.valuation.currentPrice} (${view.valuation.method}).`,
        assumptions: [
          `DCF Engine Baseline Method: ${view.valuation.method}`,
          `User Sensitivity Preview: ${dcfInputs.revenueCagrPct}% Rev CAGR, ${dcfInputs.operatingMarginPct}% Op Margin, ${dcfInputs.waccPct}% WACC`,
        ],
        citations: citationsList,
        resumeHref: `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(view.ticker)}`,
        share: shareOverride !== undefined ? shareOverride : activeShare,
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2400);
    },
    [
      activeShare,
      allKeyMetrics,
      citationsList,
      dcfInputs,
      healthScore,
      reportId,
      userSubject,
      view,
    ],
  );

  const handleExportJson = useCallback(() => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            ticker: view.ticker,
            company: view.company,
            exchange: view.exchange,
            analysedAt: view.analysedAt,
            healthScore,
            valuation: view.valuation,
            baselineSpreads,
            userAdjustedDcfScenario: dcfSensitivity,
            committee: view.committee,
            keyMetrics: allKeyMetrics,
            citations: citationsList,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${view.ticker.toLowerCase()}-dsp-detailed-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [allKeyMetrics, baselineSpreads, citationsList, dcfSensitivity, healthScore, view]);

  const handleExportCsv = useCallback(() => {
    const rows = [
      ["Metric", "Value"],
      ...allKeyMetrics.map((m) => [m.label, m.value]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${view.ticker.toLowerCase()}-dsp-metrics.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [allKeyMetrics, view.ticker]);

  const handleCreatePublicShare = useCallback(async () => {
    if (!consentChecked) {
      setShareError("You must confirm consent before creating a public report link.");
      return;
    }
    setShareBusy(true);
    setShareError(null);
    try {
      const res = await fetch("/api/shared-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentGranted: true,
          reportId,
          ownerSubject: userSubject,
          includeOwnerName,
          ownerDisplayName: includeOwnerName ? user?.displayName ?? null : null,
          expiresInDays,
          allowIndexing: false,
          snapshot: {
            title: `${view.company} (${view.ticker}) — Detailed DSP AI Analysis`,
            symbol: view.ticker,
            symbols: [view.ticker],
            exchange: view.exchange || "NSE",
            assetClass: "Equity",
            kind: "detailed",
            researchDate: view.analysedAt || new Date().toISOString(),
            filingTag: "Verified Filings Snapshot",
            calculationVersion: "DSP-17S-V1",
            executiveSummary:
              view.committee.supportingReasons.join(" ") ||
              `17-Section Detailed DSP AI Analysis for ${view.company}.`,
            healthScore,
            keyMetrics: allKeyMetrics,
            buffettAnalysis: view.buffett?.summary || view.businessQuality.decision,
            forensicFindings:
              view.financialStrength.warnings.join("; ") ||
              "Forensic & balance sheet quality reviewed against primary filings.",
            valuationSummary: `Intrinsic Value ${view.valuation.intrinsicValue} vs Reference Price ${view.valuation.currentPrice}.`,
            assumptions: [
              `Valuation method: ${view.valuation.method}`,
              `Confidence: ${view.valuation.confidence}`,
            ],
            citations: citationsList,
          },
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        token?: string;
        shareUrl?: string;
        createdAt?: string;
        expiresAt?: string | null;
        detail?: string;
      };
      if (!res.ok || !json.ok || !json.token || !json.shareUrl) {
        throw new Error(json.detail || `Failed to create share link (${res.status})`);
      }
      const nextShare: SavedReportShareState = {
        token: json.token,
        shareUrl: json.shareUrl,
        createdAt: json.createdAt || new Date().toISOString(),
        expiresAt: json.expiresAt ?? null,
        includeOwnerName,
        ownerDisplayName: includeOwnerName ? user?.displayName ?? null : null,
        revokedAt: null,
        viewsCount: 0,
        shareClicksCount: 0,
      };
      setActiveShare(nextShare);
      handleSaveToLibrary(nextShare);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Share link creation failed.");
    } finally {
      setShareBusy(false);
    }
  }, [
    allKeyMetrics,
    citationsList,
    consentChecked,
    expiresInDays,
    handleSaveToLibrary,
    healthScore,
    includeOwnerName,
    reportId,
    user?.displayName,
    userSubject,
    view,
  ]);

  const handleRevokeShare = useCallback(async () => {
    if (!activeShare) return;
    setShareBusy(true);
    try {
      await fetch(`/api/shared-reports/${encodeURIComponent(activeShare.token)}`, {
        method: "DELETE",
      });
      setActiveShare(null);
      handleSaveToLibrary(null);
    } finally {
      setShareBusy(false);
    }
  }, [activeShare, handleSaveToLibrary]);

  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringProgress =
    healthScore !== null
      ? ringCircumference - (healthScore / 100) * ringCircumference
      : ringCircumference;

  return (
    <div
      data-testid="stitch-detailed-dsp-report"
      className="institutional-report-print mx-auto max-w-[1160px] space-y-6"
    >
      {/* Mobile Sticky Horizontal Section Jump Bar */}
      <nav
        aria-label="Report section jump bar"
        className="print:hidden sticky top-14 z-20 -mx-2 flex gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)]/95 px-2 py-2 backdrop-blur-sm lg:hidden"
      >
        {MOBILE_JUMP_GROUPS.map((group) => (
          <a
            key={group.targetId}
            href={`#${group.targetId}`}
            className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            {group.label}
          </a>
        ))}
      </nav>

      {/* Report Action Header */}
      <header className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--fg)]">
                {view.exchange || "NSE"}: {view.ticker}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-bg)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                <ShieldCheck className="size-3" aria-hidden />
                Detailed DSP AI Analysis · 17 Sections
              </span>
              {view.analysedAt && (
                <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                  Snapshot: {view.analysedAt.slice(0, 10)}
                </span>
              )}
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
              {view.company}
            </h1>
            <p className="text-[13px] text-[var(--muted-foreground)]">
              Verdict:{" "}
              <strong className="text-[var(--fg)]">
                {view.committee.finalRecommendation || view.recommendationStage.decision || "Under Review"}
              </strong>{" "}
              · Confidence: {view.committee.confidence || view.valuation.confidence || "Standard"}
            </p>
          </div>

          <div className="print:hidden flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleSaveToLibrary()}
              data-testid="report-save-btn"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              {savedNotice ? (
                <>
                  <BookmarkCheck className="size-3.5 text-[var(--accent)]" aria-hidden />
                  Saved
                </>
              ) : (
                <>
                  <BookmarkPlus className="size-3.5" aria-hidden />
                  Save Report
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShareOpen(true)}
              data-testid="report-share-btn"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              <Share2 className="size-3.5 text-[var(--accent)]" aria-hidden />
              Share Snapshot
            </button>

            <Link
              href={`/analysis/compare?tickers=${encodeURIComponent(view.ticker)}`}
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              <GitCompareArrows className="size-3.5" aria-hidden />
              Compare
            </Link>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              <Download className="size-3.5" aria-hidden />
              CSV
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              <Download className="size-3.5" aria-hidden />
              JSON
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              <Printer className="size-3.5" aria-hidden />
              Print / PDF
            </button>
          </div>
        </div>
      </header>

      {/* Main Two-Column Desktop Layout: Sticky 17-Section TOC + Dossier Content */}
      <div className="grid gap-6 lg:grid-cols-12">
        <aside
          aria-label="Report navigation"
          className="print:hidden hidden lg:col-span-3 lg:block"
        >
          <div className="sticky top-20 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3.5">
            <p className="mb-2 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
              17-Section Dossier Index
            </p>
            <ol className="max-h-[74vh] space-y-0.5 overflow-y-auto text-[12px]">
              {SEVENTEEN_SECTIONS.map((sec) => (
                <li key={sec.id}>
                  <a
                    href={`#${sec.id}`}
                    className="flex items-center gap-2 rounded-[6px] px-2 py-1.5 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-low)] hover:text-[var(--fg)]"
                  >
                    <span className="font-mono text-[10px] font-bold text-[var(--accent)]">
                      {sec.number}
                    </span>
                    <span className="truncate">{sec.title}</span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </aside>

        {/* 17 Structured Financial Sections */}
        <div className="space-y-5 lg:col-span-9">
          {/* Section 01: Executive Verdict & Financial Health Score Ring */}
          <section
            id="sec-01"
            className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6"
          >
            <p className="section-label">SECTION 01 · EXECUTIVE VERDICT &amp; FINANCIAL HEALTH SCORE</p>
            <div className="mt-3 flex flex-col gap-6 sm:flex-row sm:items-center">
              {/* SVG Financial Health Score Ring */}
              <div className="flex shrink-0 flex-col items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--surface-low)] p-4">
                <svg width="112" height="112" viewBox="0 0 112 112" aria-label="Financial Health Score ring">
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--border)"
                    strokeWidth="9"
                  />
                  <circle
                    cx="56"
                    cy="56"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringProgress}
                    transform="rotate(-90 56 56)"
                  />
                  <text
                    x="56"
                    y="53"
                    textAnchor="middle"
                    className="fill-[var(--fg)] font-mono text-[22px] font-bold"
                  >
                    {healthScore !== null ? healthScore : "—"}
                  </text>
                  <text
                    x="56"
                    y="70"
                    textAnchor="middle"
                    className="fill-[var(--muted-foreground)] font-mono text-[10px]"
                  >
                    / 100
                  </text>
                </svg>
                <span className="mt-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                  DSP Health Score
                </span>
              </div>

              {/* Distinct Metric Tiles */}
              <div className="grid flex-1 gap-3 sm:grid-cols-2">
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
                    Reference Market Price
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--fg)]">
                    {view.valuation.currentPrice || "Data unavailable"}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
                    Engine Intrinsic Value
                  </p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[var(--accent)]">
                    {view.valuation.intrinsicValue || "Data unavailable"}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
                    Margin of Safety (vs Intrinsic)
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[var(--fg)]">
                    {baselineSpreads.marginOfSafetyPct !== null
                      ? `${baselineSpreads.marginOfSafetyPct > 0 ? "+" : ""}${baselineSpreads.marginOfSafetyPct}%`
                      : view.valuation.marginOfSafety || "Data unavailable"}
                  </p>
                </div>
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <p className="font-mono text-[10px] uppercase text-[var(--muted-foreground)]">
                    Potential Upside (vs Market)
                  </p>
                  <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[var(--fg)]">
                    {baselineSpreads.potentialUpsidePct !== null
                      ? `${baselineSpreads.potentialUpsidePct > 0 ? "+" : ""}${baselineSpreads.potentialUpsidePct}%`
                      : "Data unavailable"}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 02: Business Model */}
          <section id="sec-02" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 02 · BUSINESS MODEL &amp; REVENUE DRIVERS</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Operating Profile — {view.company}
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--muted-foreground)]">
              {view.businessEducation?.overview ||
                `Primary filing assessment of ${view.company} (${view.ticker}) revenue durability, business quality score (${view.businessQuality.score}), and competitive positioning.`}
            </p>
          </section>

          {/* Sections 03-07: Core Financial Pillars */}
          {[
            { id: "sec-03", num: "03", title: "Financial Performance Snapshot", stage: view.financial },
            { id: "sec-04", num: "04", title: "Profitability & Capital Efficiency", stage: view.businessQuality },
            { id: "sec-05", num: "05", title: "Cash Flow Quality & Conversion", stage: view.earnings },
            { id: "sec-06", num: "06", title: "Balance Sheet & Debt Safety", stage: view.financialStrength },
            { id: "sec-07", num: "07", title: "Growth Trajectory & Reinvestment", stage: view.growth },
          ].map(({ id, num, title, stage }) => (
            <section
              key={id}
              id={id}
              className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="section-label">SECTION {num} · {title.toUpperCase()}</p>
                  <h2 className="font-display text-xl font-bold text-[var(--fg)]">{title}</h2>
                </div>
                <span className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1 font-mono text-[11px] font-bold text-[var(--fg)]">
                  Score: {stage.score || "N/A"} · {stage.decision || stage.status}
                </span>
              </div>

              {stage.metrics.length > 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {stage.metrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-3"
                    >
                      <p className="text-[11px] text-[var(--muted-foreground)]">{m.label}</p>
                      <p className="mt-1 font-mono text-[15px] font-bold tabular-nums text-[var(--fg)]">
                        {m.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-[13px] text-[var(--muted-foreground)]">
                  Detailed line-item metrics for this stage were not returned by the active pipeline snapshot.
                </p>
              )}
            </section>
          ))}

          {/* Section 08: Buffett Quality Indicator */}
          <section id="sec-08" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 08 · BUFFETT QUALITY INDICATOR</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Durable Compounder Assessment
            </h2>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--muted-foreground)]">
              {view.buffett?.summary ||
                `Buffett-style quality assessment anchored on high return on invested capital, predictable free cash flow, and conservative leverage.`}
            </p>
          </section>

          {/* Section 09: Economic Moat Dimensions */}
          <section id="sec-09" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 09 · ECONOMIC MOAT DIMENSIONS</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Competitive Advantage &amp; Moat Durability ({view.moat.score || "Reviewed"})
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {view.canonicalMoatDimensions.map((dim) => (
                <div
                  key={dim.id}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold text-[var(--fg)]">{dim.label}</span>
                    <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">
                      {dim.scoreLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
                    {dim.evidence}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 10: Management & Capital Allocation */}
          <section id="sec-10" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 10 · MANAGEMENT &amp; CAPITAL ALLOCATION</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Stewardship &amp; Payout Discipline ({view.management.score || "Reviewed"})
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {view.management.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-3"
                >
                  <p className="text-[11px] text-[var(--muted-foreground)]">{m.label}</p>
                  <p className="mt-1 font-mono text-[14px] font-bold tabular-nums text-[var(--fg)]">
                    {m.value}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 11: Forensic Accounting & Governance */}
          <section id="sec-11" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 11 · FORENSIC ACCOUNTING &amp; GOVERNANCE</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Earnings Integrity, Accruals &amp; Red-Flag Screen
            </h2>
            {view.financialStrength.warnings.length > 0 ? (
              <ul className="mt-3 space-y-2 text-[13px] text-[var(--warning-fg)]">
                {view.financialStrength.warnings.map((w, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[13px] text-[var(--muted-foreground)]">
                No critical automated forensic warnings flagged in the active filing snapshot. Always inspect auditor notes and related-party disclosures directly.
              </p>
            )}
          </section>

          {/* Section 12: Peer & Industry Benchmarking */}
          <section id="sec-12" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="section-label">SECTION 12 · PEER &amp; INDUSTRY BENCHMARKING</p>
                <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                  Compare {view.ticker} Side-by-Side Against Peers
                </h2>
              </div>
              <Link
                href={`/analysis/compare?tickers=${encodeURIComponent(view.ticker)}`}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-3.5 py-2 text-[12px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
              >
                <GitCompareArrows className="size-3.5" aria-hidden />
                Open Comparison Matrix
              </Link>
            </div>
            <p className="mt-2 text-[13px] text-[var(--muted-foreground)]">
              Launch the dedicated Side-by-Side Security Comparison workspace to benchmark up to 4 issuers on Valuation &amp; DCF, Profitability &amp; Moat, and Forensic Payout.
            </p>
          </section>

          {/* Section 13: Intrinsic Valuation Baseline */}
          <section id="sec-13" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 13 · VERIFIED ENGINE VALUATION BASELINE</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Intrinsic Value vs Reference Price ({view.valuation.method || "DCF"})
            </h2>
            <p className="mt-2 text-[13px] text-[var(--muted-foreground)]">
              Verified engine outputs are displayed unmodified. Margin of Safety is calculated strictly as{" "}
              <code className="font-mono text-[12px]">(Intrinsic − Price) / Intrinsic</code>, distinct from Potential Upside{" "}
              <code className="font-mono text-[12px]">(Intrinsic − Price) / Price</code>.
            </p>
          </section>

          {/* Section 14: Interactive User-Adjusted DCF Sensitivity Simulator */}
          <section
            id="sec-14"
            data-testid="interactive-dcf-simulator"
            className="report-module rounded-[12px] border border-[var(--accent)]/60 bg-[var(--card)] p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="section-label">SECTION 14 · INTERACTIVE DCF SENSITIVITY SIMULATOR</p>
                <h2 className="flex items-center gap-2 font-display text-xl font-bold text-[var(--fg)]">
                  <SlidersHorizontal className="size-5 text-[var(--accent)]" aria-hidden />
                  User-Adjusted Sensitivity Scenario
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDcfInputs(DEFAULT_DCF_INPUTS)}
                data-testid="dcf-reset-btn"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Reset to Engine Baseline
              </button>
            </div>
            <p className="mt-1.5 text-[12px] text-[var(--muted-foreground)]">
              Interactive what-if scenario strictly separated from the verified engine baseline above.
            </p>

            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div className="space-y-4">
                {(
                  [
                    { key: "revenueCagrPct", label: "5Y Revenue CAGR", min: 2, max: 30, step: 0.5 },
                    { key: "operatingMarginPct", label: "Operating Margin", min: 5, max: 50, step: 0.5 },
                    { key: "waccPct", label: "Discount Rate (WACC)", min: 7, max: 18, step: 0.25 },
                    { key: "terminalGrowthPct", label: "Terminal Growth Rate", min: 1, max: 7, step: 0.25 },
                  ] as const
                ).map((slider) => (
                  <div key={slider.key}>
                    <div className="flex items-center justify-between text-[12px]">
                      <label htmlFor={`dcf-${slider.key}`} className="font-bold text-[var(--fg)]">
                        {slider.label}
                      </label>
                      <span className="font-mono font-bold tabular-nums text-[var(--accent)]">
                        {dcfInputs[slider.key].toFixed(2)}%
                      </span>
                    </div>
                    <input
                      id={`dcf-${slider.key}`}
                      data-testid={`dcf-slider-${slider.key}`}
                      type="range"
                      min={slider.min}
                      max={slider.max}
                      step={slider.step}
                      value={dcfInputs[slider.key]}
                      onChange={(e) =>
                        setDcfInputs((prev) => ({
                          ...prev,
                          [slider.key]: Number(e.target.value),
                        }))
                      }
                      className="mt-1 w-full accent-[var(--accent)]"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-col justify-between rounded-[10px] border border-[var(--border)] bg-[var(--surface-low)] p-4">
                {dcfSensitivity.valid ? (
                  <div className="space-y-3">
                    <div className="flex items-baseline justify-between border-b border-[var(--border)] pb-2">
                      <span className="text-[12px] font-bold text-[var(--muted-foreground)]">
                        User-Adjusted Intrinsic Value
                      </span>
                      <span
                        data-testid="dcf-adjusted-value"
                        className="font-mono text-2xl font-bold tabular-nums text-[var(--accent)]"
                      >
                        {dcfSensitivity.adjustedIntrinsic?.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-[12px]">
                      <div>
                        <p className="text-[var(--muted-foreground)]">vs Engine Baseline</p>
                        <p className="font-mono font-bold tabular-nums text-[var(--fg)]">
                          {dcfSensitivity.deltaVsBaselinePct !== null
                            ? `${dcfSensitivity.deltaVsBaselinePct > 0 ? "+" : ""}${dcfSensitivity.deltaVsBaselinePct}%`
                            : "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--muted-foreground)]">Adjusted Margin of Safety</p>
                        <p className="font-mono font-bold tabular-nums text-[var(--fg)]">
                          {dcfSensitivity.marginOfSafetyPct !== null
                            ? `${dcfSensitivity.marginOfSafetyPct > 0 ? "+" : ""}${dcfSensitivity.marginOfSafetyPct}%`
                            : "—"}
                        </p>
                      </div>
                      <div>
                        <p className="text-[var(--muted-foreground)]">Adjusted Potential Upside</p>
                        <p className="font-mono font-bold tabular-nums text-[var(--fg)]">
                          {dcfSensitivity.potentialUpsidePct !== null
                            ? `${dcfSensitivity.potentialUpsidePct > 0 ? "+" : ""}${dcfSensitivity.potentialUpsidePct}%`
                            : "—"}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-[13px] text-[var(--warning-fg)]">
                    {dcfSensitivity.validationNote}
                  </p>
                )}
                <p className="mt-3 font-mono text-[10px] text-[var(--muted-foreground)]">
                  Sensitivity outputs reflect user-selected slider inputs only and do not overwrite engine baseline figures.
                </p>
              </div>
            </div>
          </section>

          {/* Section 15: Investment Committee Bull vs Bear */}
          <section id="sec-15" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 15 · INVESTMENT COMMITTEE SYNTHESIS</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Supporting Thesis vs Counter-Arguments
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-[10px] border border-[var(--success-border)] bg-[var(--success-bg)]/50 p-4">
                <h3 className="font-mono text-[11px] font-bold uppercase text-[var(--success-fg)]">
                  Supporting Evidence
                </h3>
                <ul className="mt-2 space-y-1.5 text-[13px] text-[var(--fg)]">
                  {(view.committee.supportingReasons.length
                    ? view.committee.supportingReasons
                    : ["No supporting bullets returned in snapshot."]
                  ).map((reason, idx) => (
                    <li key={idx}>• {reason}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-[10px] border border-[var(--warning-border)] bg-[var(--warning-bg)]/50 p-4">
                <h3 className="font-mono text-[11px] font-bold uppercase text-[var(--warning-fg)]">
                  Key Risks &amp; Counter-Arguments
                </h3>
                <ul className="mt-2 space-y-1.5 text-[13px] text-[var(--fg)]">
                  {(view.committee.opposingReasons.length
                    ? view.committee.opposingReasons
                    : ["No counter-argument bullets returned in snapshot."]
                  ).map((reason, idx) => (
                    <li key={idx}>• {reason}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {/* Section 16: Missing-Data Audit */}
          <section id="sec-16" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 16 · KEY RISKS &amp; MISSING-DATA DISCLOSURE</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Data Coverage &amp; Limitations
            </h2>
            <p className="mt-2 text-[13px] text-[var(--muted-foreground)]">
              DSP AI Indicator never fabricates missing line items. Any metric absent from
              primary filings is explicitly labeled unavailable.
            </p>
          </section>

          {/* Section 17: Citations & Methodology */}
          <section id="sec-17" className="report-module rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">SECTION 17 · PRIMARY CITATIONS &amp; METHODOLOGY</p>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Evidence Sources &amp; Regulatory Disclaimer
            </h2>
            <ul className="mt-3 space-y-2 text-[13px] text-[var(--fg)]">
              {citationsList.map((c, idx) => (
                <li
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                >
                  <span className="font-bold">{c.title}</span>
                  <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                    {c.source} {c.period ? `· ${c.period}` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 font-mono text-[11px] text-[var(--muted-foreground)]">
              Disclaimer: This report is generated for informational and analytical research
              purposes only. It does not constitute SEBI-registered investment advice or a
              recommendation to buy or sell any security.
            </p>
          </section>
        </div>
      </div>

      {/* Consent-Gated Public Share Modal */}
      {shareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share public research snapshot"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#031427]/60 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-[520px] rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                Share Read-Only Research Snapshot
              </h2>
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                aria-label="Close share dialog"
                className="rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--fg)]"
              >
                <X className="size-4" />
              </button>
            </div>

            {activeShare ? (
              <div className="space-y-4">
                <p className="text-[13px] text-[var(--success-fg)]">
                  Public read-only snapshot link is active. Private account details and portfolio holdings are redacted automatically.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={activeShare.shareUrl}
                    aria-label="Public shared report URL"
                    className="flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-[12px] text-[var(--fg)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(activeShare.shareUrl);
                      setCopiedShareUrl(true);
                      window.setTimeout(() => setCopiedShareUrl(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 rounded-[8px] bg-[#14243B] px-3 py-2 text-[12px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                  >
                    {copiedShareUrl ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copiedShareUrl ? "Copied" : "Copy"}
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(["linkedin", "x", "whatsapp", "telegram", "email"] as SocialChannel[]).map(
                    (channel) => (
                      <a
                        key={channel}
                        href={buildSocialShareUrl(
                          channel,
                          activeShare.shareUrl,
                          `${view.company} (${view.ticker}) DSP Research`,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-1.5 text-[12px] font-bold capitalize text-[var(--fg)] hover:border-[var(--accent)]"
                      >
                        {channel}
                        <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ),
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
                  <Link
                    href={`/r/${activeShare.token}`}
                    className="text-[12px] font-bold text-[var(--accent)] hover:underline"
                  >
                    Preview Public Page →
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleRevokeShare()}
                    disabled={shareBusy}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-1.5 text-[12px] font-bold text-[var(--danger-fg)]"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    Revoke Link
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] p-3 text-[12px]">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span>
                    I explicitly consent to create a read-only public link for this{" "}
                    <strong>{view.ticker}</strong> research snapshot. I can revoke access at any time.
                  </span>
                </label>

                <label className="flex cursor-pointer items-center gap-2.5 text-[12px] text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={includeOwnerName}
                    onChange={(e) => setIncludeOwnerName(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Display my name ({user?.displayName || "Analyst"}) on the shared snapshot
                </label>

                <div>
                  <label htmlFor="share-expiry" className="block text-[12px] font-bold text-[var(--fg)]">
                    Link Expiry
                  </label>
                  <select
                    id="share-expiry"
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(Number(e.target.value))}
                    className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
                  >
                    <option value={7}>Expires in 7 days</option>
                    <option value={30}>Expires in 30 days</option>
                    <option value={90}>Expires in 90 days</option>
                  </select>
                </div>

                {shareError && (
                  <p role="alert" className="text-[12px] text-[var(--danger-fg)]">
                    {shareError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => void handleCreatePublicShare()}
                  disabled={shareBusy || !consentChecked}
                  data-testid="confirm-create-share-btn"
                  className="w-full rounded-[8px] bg-[#14243B] px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50 dark:bg-[#B7C7E5] dark:text-[#031427]"
                >
                  {shareBusy ? "Generating cryptographic link…" : "Create Public Read-Only Link"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
