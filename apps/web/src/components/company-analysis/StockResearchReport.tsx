"use client";

import {
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { lazy, Suspense, useMemo, useState } from "react";

import {
  downloadText,
  researchViewToCsv,
  researchViewToHtml,
  researchViewToJson,
} from "@/lib/company-analysis";
import { PreviewFixtureExportError } from "@/lib/launch/safeText";
import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import type { ResearchView, StageSectionView } from "@/lib/research/mapResearchView";

const BuffettIndicatorSection = lazy(() =>
  import("./BuffettIndicatorSection").then((m) => ({
    default: m.BuffettIndicatorSection,
  })),
);

const ValuationTransparencySection = lazy(() =>
  import("./ValuationTransparencySection").then((m) => ({
    default: m.ValuationTransparencySection,
  })),
);

const PeersSection = lazy(() =>
  import("./sections/PeersSection").then((m) => ({ default: m.PeersSection })),
);

const OwnershipSection = lazy(() =>
  import("./sections/OwnershipSection").then((m) => ({
    default: m.OwnershipSection,
  })),
);

const NewsSection = lazy(() =>
  import("./sections/NewsSection").then((m) => ({ default: m.NewsSection })),
);

const REPORT_NAV_ANCHORS = [
  { id: "summary", label: "Thesis" },
  { id: "factors", label: "Factor Scores" },
  { id: "kpis", label: "Key KPIs" },
  { id: "moats", label: "Moats" },
  { id: "financials", label: "Financials" },
  { id: "pros-cons", label: "Pros / Cons" },
  { id: "valuation", label: "Valuation" },
  { id: "peers", label: "Peers" },
  { id: "ownership", label: "Shareholding" },
  { id: "risks", label: "Risks" },
  { id: "news", label: "News" },
  { id: "sources", label: "Sources" },
] as const;

interface StockResearchReportProps {
  view: ResearchView;
  displayName: string;
  analyzing?: boolean;
  onRefresh?: () => void;
  onFollowUpPrompt?: (prompt: string) => void;
  marketQuote?: MarketQuotePayload | null;
  financialStatements?: FinancialStatementsPayload | null;
  simpleMode?: boolean;
}

function isAvailable(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    return (
      lower.length > 0 &&
      lower !== "unavailable" &&
      lower !== "data unavailable" &&
      lower !== "data unavailable." &&
      lower !== "—" &&
      lower !== "-"
    );
  }
  return true;
}

function cleanText(value: string | null | undefined, fallback = "Unavailable"): string {
  return isAvailable(value) ? String(value).trim() : fallback;
}

function formatIndianCurrency(
  value: number | null | undefined,
  currency?: string | null,
): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  const code = currency?.trim().toUpperCase() || "";
  if (!code) {
    return `${value.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} (currency unverified)`;
  }
  const isInr = code === "INR";
  const prefix = isInr ? "₹" : `${code} `;
  const abs = Math.abs(value);
  if (isInr && abs >= 1e7) {
    const crores = value / 1e7;
    return `${prefix}${crores.toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
  }
  if (!isInr && abs >= 1e9) {
    return `${prefix}${(value / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 })}B`;
  }
  if (!isInr && abs >= 1e6) {
    return `${prefix}${(value / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })}M`;
  }
  return `${prefix}${value.toLocaleString(isInr ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPlainPrice(
  value: number | null | undefined,
  currency?: string | null,
): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  const code = currency?.trim().toUpperCase() || "";
  if (!code) {
    return `${value.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} (currency unverified)`;
  }
  const isInr = code === "INR";
  const prefix = isInr ? "₹" : `${code} `;
  return `${prefix}${value.toLocaleString(isInr ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "IN";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function parseNumericScore(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

function scoreToneDot(score: number | null, label?: string): {
  dotClass: string;
  labelTone: string;
} {
  const lower = (label ?? "").toLowerCase();
  if (
    score !== null
      ? score >= 70
      : /strong|wide|high|good|healthy|buy|bullish|low risk|solid/.test(lower)
  ) {
    return {
      dotClass: "bg-[#10b981]",
      labelTone: "text-[#047857] dark:text-[#34d399]",
    };
  }
  if (
    score !== null
      ? score >= 45
      : /moderate|hold|steady|narrow|fair|neutral/.test(lower)
  ) {
    return {
      dotClass: "bg-[#f59e0b]",
      labelTone: "text-[#b45309] dark:text-[#fbbf24]",
    };
  }
  if (
    score !== null ||
    /weak|sell|bearish|high risk|poor|overvalued/.test(lower)
  ) {
    return {
      dotClass: "bg-[#f97316]",
      labelTone: "text-[#c2410c] dark:text-[#fb923c]",
    };
  }
  return {
    dotClass: "bg-[#94a3b8]",
    labelTone: "text-[#64748b] dark:text-[#94a3b8]",
  };
}

function riskSeverityStyle(level: string | null | undefined): {
  dot: string;
  badgeText: string;
  textClass: string;
} {
  const lower = (level ?? "").toLowerCase();
  if (lower.includes("high") || lower.includes("severe")) {
    return {
      dot: "bg-[#f97316]",
      badgeText: "HIGH",
      textClass: "text-[#c2410c] dark:text-[#fb923c]",
    };
  }
  if (lower.includes("moderate") || lower.includes("medium")) {
    return {
      dot: "bg-[#eab308]",
      badgeText: "MEDIUM",
      textClass: "text-[#a16207] dark:text-[#facc15]",
    };
  }
  if (lower.includes("low")) {
    return {
      dot: "bg-[#10b981]",
      badgeText: "LOW",
      textClass: "text-[#047857] dark:text-[#34d399]",
    };
  }
  return {
    dot: "bg-[#94a3b8]",
    badgeText: "UNAVAILABLE",
    textClass: "text-[#64748b] dark:text-[#94a3b8]",
  };
}

function buildStageRead(stage: StageSectionView): string {
  const parts: string[] = [];
  if (isAvailable(stage.label)) parts.push(stage.label);
  if (
    isAvailable(stage.decision) &&
    stage.decision.toLowerCase() !== stage.label.toLowerCase()
  ) {
    parts.push(`decision: ${stage.decision}`);
  }
  if (isAvailable(stage.confidence)) {
    parts.push(`confidence ${stage.confidence}`);
  }
  const extraMetrics = stage.metrics
    .filter(
      (m) =>
        !["status", "score", "label", "decision", "confidence"].includes(
          m.label.toLowerCase(),
        ) && isAvailable(m.value),
    )
    .slice(0, 3)
    .map((m) => `${m.label} ${m.value}`);
  if (extraMetrics.length) {
    parts.push(extraMetrics.join("; "));
  }
  return parts.length ? parts.join(" — ") : "Data unavailable.";
}

function SectionHeading({
  id,
  icon,
  title,
  subtitle,
}: {
  id: string;
  icon: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div id={id} className="scroll-mt-24">
      <h2 className="flex items-center gap-2 text-[19px] font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
        <span aria-hidden="true">{icon}</span>
        <span>{title}</span>
      </h2>
      {subtitle ? (
        <p className="mt-1 text-[13.5px] text-[#64748b] dark:text-[#94a3b8]">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

function KeyValueCard({
  rows,
}: {
  rows: Array<{
    icon?: string;
    label: string;
    value: string;
    tone?: "default" | "positive" | "warning" | "danger" | "muted";
  }>;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white dark:border-[#1e2538] dark:bg-[#111520]">
      <dl className="divide-y divide-[#f1f5f9] dark:divide-[#1e2538]">
        {rows.map((row) => {
          const valueClass =
            row.tone === "positive"
              ? "text-[#059669] dark:text-[#34d399]"
              : row.tone === "warning"
                ? "text-[#d97706] dark:text-[#fbbf24]"
                : row.tone === "danger"
                  ? "text-[#dc2626] dark:text-[#f87171]"
                  : row.tone === "muted"
                    ? "text-[#64748b] dark:text-[#94a3b8]"
                    : "text-[#0f172a] dark:text-[#f8fafc]";
          return (
            <div
              key={row.label}
              className="grid grid-cols-1 gap-1.5 px-5 py-3.5 sm:grid-cols-[200px_1fr] sm:items-baseline sm:gap-4"
            >
              <dt className="flex items-center gap-2 text-[13.5px] font-medium text-[#475569] dark:text-[#94a3b8]">
                {row.icon ? <span aria-hidden="true">{row.icon}</span> : null}
                <span>{row.label}</span>
              </dt>
              <dd className={`text-[14px] font-semibold leading-snug ${valueClass}`}>
                {row.value}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

export function StockResearchReport({
  view,
  displayName,
  analyzing = false,
  onRefresh,
  onFollowUpPrompt,
  marketQuote,
  financialStatements,
  simpleMode = false,
}: StockResearchReportProps) {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [showDetailedBuffett, setShowDetailedBuffett] = useState(false);

  const currency =
    marketQuote?.currency ??
    financialStatements?.reporting_currency ??
    financialStatements?.identity?.currency ??
    (view.exchange.toUpperCase() === "NSE" || view.exchange.toUpperCase() === "BSE"
      ? "INR"
      : undefined);

  const liveCmp =
    marketQuote?.available && marketQuote.fields?.current_price != null
      ? formatPlainPrice(marketQuote.fields.current_price, currency)
      : isAvailable(view.valuation.currentPrice)
        ? view.valuation.currentPrice
        : null;

  const formattedDate = useMemo(() => {
    if (!view.analysedAt) return null;
    try {
      return new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(view.analysedAt));
    } catch {
      return view.analysedAt;
    }
  }, [view.analysedAt]);

  const verdictText = cleanText(
    view.committee.finalRecommendation !== "Unavailable"
      ? view.committee.finalRecommendation
      : view.recommendation,
    "Research Review",
  );

  const committeeScoreNum = parseNumericScore(view.committee.score);
  const confidenceText = cleanText(
    view.committee.confidence !== "Unavailable"
      ? view.committee.confidence
      : view.valuation.confidence,
    "Unavailable",
  );

  const mosText = cleanText(view.valuation.marginOfSafety, "Data unavailable.");
  const mosNumeric = parseNumericScore(view.valuation.marginOfSafety);
  const mosTone: "positive" | "warning" | "default" =
    mosNumeric != null ? (mosNumeric >= 0 ? "positive" : "warning") : "default";

  const overallRiskLevel = view.risk?.overall_risk_level ?? null;
  const riskStyle = riskSeverityStyle(overallRiskLevel);

  const latestPeriod = financialStatements?.periods?.[0] ?? null;

  const factorRows = useMemo(() => {
    return [
      {
        factor: "Fundamentals",
        scoreText: cleanText(view.financial.score, "—"),
        scoreNum: parseNumericScore(view.financial.score),
        read: buildStageRead(view.financial),
        label: view.financial.label,
      },
      {
        factor: "Business Quality",
        scoreText: cleanText(view.businessQuality.score, "—"),
        scoreNum: parseNumericScore(view.businessQuality.score),
        read: buildStageRead(view.businessQuality),
        label: view.businessQuality.label,
      },
      {
        factor: "Financial Strength",
        scoreText: cleanText(view.financialStrength.score, "—"),
        scoreNum: parseNumericScore(view.financialStrength.score),
        read: buildStageRead(view.financialStrength),
        label: view.financialStrength.label,
      },
      {
        factor: "Economic Moat",
        scoreText: cleanText(view.moat.score, "—"),
        scoreNum: parseNumericScore(view.moat.score),
        read: buildStageRead(view.moat),
        label: view.moat.label,
      },
      {
        factor: "Management Quality",
        scoreText: cleanText(view.management.score, "—"),
        scoreNum: parseNumericScore(view.management.score),
        read: buildStageRead(view.management),
        label: view.management.label,
      },
      {
        factor: "Earnings Quality",
        scoreText: cleanText(view.earnings.score, "—"),
        scoreNum: parseNumericScore(view.earnings.score),
        read: buildStageRead(view.earnings),
        label: view.earnings.label,
      },
      {
        factor: "Growth Quality",
        scoreText: cleanText(view.growth.score, "—"),
        scoreNum: parseNumericScore(view.growth.score),
        read: buildStageRead(view.growth),
        label: view.growth.label,
      },
      {
        factor: "Valuation",
        scoreText: cleanText(
          view.stages.find((s) => s.stage === "valuation")?.score != null
            ? String(view.stages.find((s) => s.stage === "valuation")?.score)
            : null,
          "—",
        ),
        scoreNum:
          view.stages.find((s) => s.stage === "valuation")?.score ?? null,
        read: `${cleanText(view.valuation.method)} — Intrinsic value ${cleanText(view.valuation.intrinsicValue)}, Margin of safety ${mosText}`,
        label: view.valuation.method,
      },
      {
        factor: "Investment Committee",
        scoreText: cleanText(view.committee.score, "—"),
        scoreNum: committeeScoreNum,
        read: `${verdictText} — Confidence ${confidenceText}${
          isAvailable(view.committeeConsensus) ? ` · ${view.committeeConsensus}` : ""
        }`,
        label: verdictText,
      },
    ];
  }, [
    committeeScoreNum,
    confidenceText,
    mosText,
    verdictText,
    view.businessQuality,
    view.committee.score,
    view.committeeConsensus,
    view.earnings,
    view.financial,
    view.financialStrength,
    view.growth,
    view.management,
    view.moat,
    view.stages,
    view.valuation.intrinsicValue,
    view.valuation.method,
  ]);

  const kpiRows = useMemo(() => {
    const rows: Array<{
      icon: string;
      label: string;
      value: string;
      tone?: "default" | "positive" | "warning" | "muted";
    }> = [];

    const wk52Low = marketQuote?.fields?.week_52_low;
    const wk52High = marketQuote?.fields?.week_52_high;
    const cmpLine = [
      liveCmp ?? "Data unavailable.",
      wk52Low != null && wk52High != null
        ? `52W range: ${formatPlainPrice(wk52Low, currency)} – ${formatPlainPrice(wk52High, currency)}`
        : null,
    ]
      .filter(Boolean)
      .join(" | ");
    rows.push({ icon: "💵", label: "CMP", value: cmpLine });

    rows.push({
      icon: "🎯",
      label: "Intrinsic Value",
      value: `${cleanText(view.valuation.intrinsicValue, "Data unavailable.")} | Margin of Safety: ${mosText}`,
      tone: mosTone,
    });

    const mcap = formatIndianCurrency(marketQuote?.fields?.market_cap, currency);
    const divYield =
      marketQuote?.fields?.dividend_yield != null
        ? `${(marketQuote.fields.dividend_yield * (marketQuote.fields.dividend_yield < 1 ? 100 : 1)).toFixed(2)}%`
        : null;
    if (mcap || divYield) {
      rows.push({
        icon: "🏦",
        label: "Market Cap & Yield",
        value: [
          mcap ? `Market Cap: ${mcap}` : null,
          divYield ? `Div yield: ${divYield}` : null,
        ]
          .filter(Boolean)
          .join(" | "),
      });
    }

    const rev = formatIndianCurrency(
      latestPeriod?.income_statement?.revenue,
      latestPeriod?.reporting_currency ?? currency,
    );
    const netInc = formatIndianCurrency(
      latestPeriod?.income_statement?.net_income,
      latestPeriod?.reporting_currency ?? currency,
    );
    const fcf = formatIndianCurrency(
      latestPeriod?.cash_flow?.free_cash_flow,
      latestPeriod?.reporting_currency ?? currency,
    );
    if (rev || netInc || fcf) {
      rows.push({
        icon: "🧾",
        label: `Financials (${latestPeriod?.fiscal_year ? `FY${latestPeriod.fiscal_year}` : "Latest"})`,
        value: [
          rev ? `Revenue: ${rev}` : null,
          netInc ? `Net income: ${netInc}` : null,
          fcf ? `FCF: ${fcf}` : null,
        ]
          .filter(Boolean)
          .join(" | "),
      });
    }

    const extraFinancialMetrics = [
      ...(view.financial.metrics ?? []),
      ...(view.businessQuality.metrics ?? []),
    ].filter(
      (m) =>
        !["status", "score", "label", "decision", "confidence"].includes(
          m.label.toLowerCase(),
        ) && isAvailable(m.value),
    );

    extraFinancialMetrics.slice(0, 6).forEach((m) => {
      rows.push({
        icon: "⚙️",
        label: m.label,
        value: m.value,
      });
    });

    rows.push({
      icon: "🛡️",
      label: "DSP Ratings & Quality",
      value: `Buffett: ${cleanText(view.buffett?.overallRating)} | Grade: ${cleanText(view.ratings?.overall?.grade)} | Risk: ${cleanText(overallRiskLevel, "Unavailable")}`,
    });

    return rows;
  }, [
    currency,
    latestPeriod,
    liveCmp,
    marketQuote,
    mosText,
    mosTone,
    overallRiskLevel,
    view,
  ]);

  const financialTableRows = useMemo(() => {
    const list: Array<{ metric: string; value: string; period: string }> = [];
    const periodLabel = latestPeriod?.fiscal_year
      ? `FY${latestPeriod.fiscal_year} (${latestPeriod.period_end})`
      : latestPeriod?.period_end ?? "Latest";

    const addStatementField = (
      label: string,
      val: number | null | undefined,
    ) => {
      const formatted = formatIndianCurrency(
        val,
        latestPeriod?.reporting_currency ?? currency,
      );
      if (formatted) {
        list.push({ metric: label, value: formatted, period: periodLabel });
      }
    };

    if (latestPeriod) {
      addStatementField("Revenue", latestPeriod.income_statement?.revenue);
      addStatementField("Net Income", latestPeriod.income_statement?.net_income);
      addStatementField(
        "Operating Cash Flow",
        latestPeriod.cash_flow?.operating_cash_flow,
      );
      addStatementField(
        "Free Cash Flow",
        latestPeriod.cash_flow?.free_cash_flow,
      );
      addStatementField(
        "Total Assets",
        latestPeriod.balance_sheet?.total_assets,
      );
      addStatementField(
        "Total Equity",
        latestPeriod.balance_sheet?.total_equity,
      );
    }

    const stagePairs: Array<{ title: string; stage: StageSectionView }> = [
      { title: "Financials", stage: view.financial },
      { title: "Financial Strength", stage: view.financialStrength },
      { title: "Earnings Quality", stage: view.earnings },
      { title: "Growth Quality", stage: view.growth },
    ];
    stagePairs.forEach(({ title, stage }) => {
      if (isAvailable(stage.label) || isAvailable(stage.score)) {
        list.push({
          metric: title,
          value: [
            isAvailable(stage.label) ? stage.label : null,
            isAvailable(stage.score) ? `Score ${stage.score}` : null,
          ]
            .filter(Boolean)
            .join(" · "),
          period: `Confidence ${cleanText(stage.confidence)}`,
        });
      }
    });

    return list;
  }, [
    currency,
    latestPeriod,
    view.earnings,
    view.financial,
    view.financialStrength,
    view.growth,
  ]);

  const riskCategories = useMemo(() => {
    if (!view.risk) return [];
    const entries = [
      { label: "Business risk", item: view.risk.business_risk },
      { label: "Financial risk", item: view.risk.financial_risk },
      { label: "Regulatory risk", item: view.risk.regulatory_risk },
      { label: "Technology risk", item: view.risk.technology_risk },
      { label: "Currency risk", item: view.risk.currency_risk },
      {
        label: "Customer concentration risk",
        item: view.risk.customer_concentration_risk,
      },
    ];
    return entries.filter((e) => Boolean(e.item));
  }, [view.risk]);

  const bullishPoints = useMemo(() => {
    const merged = [
      ...(view.strengths ?? []),
      ...(view.committee.supportingReasons ?? []),
      ...(view.buffett?.keyStrengths ?? []),
    ];
    return Array.from(new Set(merged.filter((s) => isAvailable(s))));
  }, [view.buffett?.keyStrengths, view.committee.supportingReasons, view.strengths]);

  const bearishPoints = useMemo(() => {
    const merged = [
      ...(view.weaknesses ?? []),
      ...(view.committee.opposingReasons ?? []),
      ...(view.buffett?.keyWeaknesses ?? []),
    ];
    return Array.from(new Set(merged.filter((s) => isAvailable(s))));
  }, [
    view.buffett?.keyWeaknesses,
    view.committee.opposingReasons,
    view.weaknesses,
  ]);

  const thesisParagraphs = useMemo(() => {
    const paragraphs: string[] = [];
    if (isAvailable(view.buffett?.verdict)) {
      paragraphs.push(view.buffett.verdict);
    }
    if (
      isAvailable(view.committeeConsensus) &&
      view.committeeConsensus !== view.buffett?.verdict
    ) {
      paragraphs.push(
        `Investment Committee consensus: ${view.committeeConsensus}. Final recommendation stands at ${verdictText} with ${confidenceText} confidence.`,
      );
    }
    if (paragraphs.length === 0) {
      paragraphs.push(
        `${view.company} (${view.ticker}) is assessed as ${verdictText} under the DSP AI Indicator framework. Business quality is rated ${cleanText(view.businessQuality.label)}, financial strength is ${cleanText(view.financialStrength.label)}, and economic moat is ${cleanText(view.moat.label)}.`,
      );
    }
    return paragraphs;
  }, [confidenceText, verdictText, view]);

  function handleCopySummary() {
    const lines = [
      `${verdictText} — ${view.company} (${view.ticker})`,
      `Score: ${cleanText(view.committee.score)} | Confidence: ${confidenceText}`,
      `CMP: ${liveCmp ?? "Unavailable"} | Intrinsic Value: ${cleanText(view.valuation.intrinsicValue)} | MoS: ${mosText}`,
      `Buffett Assessment: ${cleanText(view.buffett?.overallRating)}`,
      `Thesis: ${thesisParagraphs[0] ?? ""}`,
    ];
    void navigator.clipboard?.writeText(lines.join("\n"));
    setCopiedSummary(true);
    window.setTimeout(() => setCopiedSummary(false), 1800);
  }

  function handleExport(format: "html" | "csv" | "json") {
    setExportMessage(null);
    try {
      if (format === "html") {
        downloadText(
          `${view.ticker.toLowerCase()}-dsp-report.html`,
          researchViewToHtml(view),
          "text/html;charset=utf-8",
        );
        setExportMessage("HTML report downloaded.");
      } else if (format === "csv") {
        downloadText(
          `${view.ticker.toLowerCase()}-dsp-report.csv`,
          researchViewToCsv(view),
          "text/csv;charset=utf-8",
        );
        setExportMessage("CSV export downloaded.");
      } else {
        downloadText(
          `${view.ticker.toLowerCase()}-dsp-report.json`,
          researchViewToJson(view),
          "application/json;charset=utf-8",
        );
        setExportMessage("JSON snapshot downloaded.");
      }
    } catch (err) {
      if (err instanceof PreviewFixtureExportError) {
        setExportMessage(err.message);
      } else {
        setExportMessage("Export could not be completed.");
      }
    }
  }

  const evidenceEntries = Object.entries(view.evidenceCounts ?? {}).filter(
    ([, count]) => typeof count === "number" && count > 0,
  );

  const catalystLine =
    bullishPoints[0] ??
    (isAvailable(view.buffett?.recommendation?.action)
      ? `Buffett framework action: ${view.buffett.recommendation.action}`
      : "Verified source evidence — see Factor Scores and Valuation below.");

  return (
    <article
      role="region"
      aria-label="Main analysis area"
      data-testid="analysis-detail-content"
      className="mx-auto w-full max-w-[780px] px-4 pb-44 pt-4 sm:px-6"
    >
      {/* 1. User Query Header */}
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-[#0f6b53] text-xs font-semibold text-white"
        >
          {getInitials(displayName)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
            {displayName}
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
            <h1
              data-testid="analysis-title"
              className="text-[16px] font-normal text-[#1e293b] dark:text-[#e2e8f0]"
            >
              {view.company}
            </h1>
            <span
              data-testid="analysis-ticker"
              className="font-mono text-xs uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]"
            >
              {view.ticker}
              {view.exchange && view.exchange !== "—" ? ` · ${view.exchange}` : ""}
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopySummary}
              aria-label="Copy report summary"
              title="Copy summary"
              className="inline-flex size-8 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:bg-[#181e2e] dark:hover:text-white"
            >
              {copiedSummary ? (
                <Check className="size-4 text-[#059669]" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
            </button>
            {onRefresh ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={analyzing}
                aria-label="Refresh analysis"
                title="Refresh analysis"
                className="inline-flex size-8 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:opacity-50 dark:text-[#94a3b8] dark:hover:bg-[#181e2e] dark:hover:text-white"
              >
                <RefreshCw
                  className={`size-4 ${analyzing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => handleExport("html")}
              aria-label="Download HTML report"
              title="Download HTML report"
              className="inline-flex size-8 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:bg-[#181e2e] dark:hover:text-white"
            >
              <Download className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleExport("csv")}
              aria-label="Export CSV"
              title="Export CSV"
              className="inline-flex size-8 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:bg-[#181e2e] dark:hover:text-white"
            >
              <FileSpreadsheet className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Analyst Identity Row + sleek horizontal section jump bar */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="grid size-6 place-items-center rounded-md bg-[#e9f5f0] text-[#0f6b53] dark:bg-[#0f6b53]/20 dark:text-[#34d399]"
          >
            <BarChart3 className="size-3.5" />
          </span>
          <span className="text-[14px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
            DSP Research Analyst
          </span>
        </div>

        <nav
          data-testid="analysis-toc"
          aria-label="Analysis sections"
          className="flex flex-wrap items-center gap-1"
        >
          {REPORT_NAV_ANCHORS.slice(0, simpleMode ? 6 : 8).map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="rounded-lg px-2 py-1 text-[12px] font-medium text-[#64748b] transition-colors hover:bg-[#f1f7f4] hover:text-[#0f6b53] dark:text-[#94a3b8] dark:hover:bg-[#181e2e] dark:hover:text-[#34d399]"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>

      {/* 3. Signature Executive Verdict Card */}
      <section
        aria-labelledby="executive-summary-heading"
        data-testid="executive-summary"
        className="mt-4 overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_2px_14px_rgba(15,23,42,0.03)] dark:border-[#1e2538] dark:bg-[#111520]"
      >
        <div className="h-2 w-full bg-[#d8e1ec] dark:bg-[#1e293b]" />

        <div className="flex items-center justify-between gap-3 border-b border-[#f1f5f9] px-5 py-4 dark:border-[#1e2538] sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-full bg-[#94a3b8]"
            />
            <span aria-hidden="true" className="text-base leading-none">
              ✅
            </span>
            <h2
              id="executive-summary-heading"
              className="truncate text-[17px] font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc] sm:text-[18px]"
            >
              {verdictText} — {view.company} ({view.ticker})
            </h2>
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            aria-label="Copy verdict card"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:bg-[#181e2e]"
          >
            {copiedSummary ? (
              <Check className="size-4 text-[#059669]" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <dl className="divide-y divide-[#f1f5f9] dark:divide-[#1e2538]">
          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-center sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">📊</span>
              <span>Score</span>
            </dt>
            <dd className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
              <span>
                {isAvailable(view.committee.score)
                  ? `${view.committee.score}/100`
                  : "Data unavailable"}
              </span>
              <span className="text-[#cbd5e1] dark:text-[#334155]">|</span>
              <span>Confidence:</span>
              <span
                aria-hidden="true"
                className={`inline-block size-2.5 rounded-full ${
                  scoreToneDot(committeeScoreNum, confidenceText).dotClass
                }`}
              />
              <span>{confidenceText}</span>
            </dd>
          </div>

          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-center sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">💰</span>
              <span>CMP</span>
            </dt>
            <dd className="text-[14.5px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
              {liveCmp ?? "Data unavailable."}
              {formattedDate ? (
                <span className="font-medium text-[#475569] dark:text-[#94a3b8]">
                  {" "}
                  | {view.exchange !== "—" ? `${view.exchange} · ` : ""}
                  {formattedDate}
                </span>
              ) : null}
            </dd>
          </div>

          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-center sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">📈</span>
              <span>Quality &amp; Moat</span>
            </dt>
            <dd
              className={`text-[14.5px] font-semibold ${
                scoreToneDot(
                  parseNumericScore(view.businessQuality.score),
                  view.businessQuality.label,
                ).labelTone
              }`}
            >
              Business Quality: {cleanText(view.businessQuality.label)} — Economic
              Moat: {cleanText(view.moat.label)} · Financial Strength:{" "}
              {cleanText(view.financialStrength.label)}
            </dd>
          </div>

          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-center sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">🎯</span>
              <span>Intrinsic Value</span>
            </dt>
            <dd
              className={`text-[14.5px] font-semibold ${
                mosTone === "positive"
                  ? "text-[#059669] dark:text-[#34d399]"
                  : mosTone === "warning"
                    ? "text-[#d97706] dark:text-[#fbbf24]"
                    : "text-[#0f172a] dark:text-[#f8fafc]"
              }`}
            >
              {cleanText(view.valuation.intrinsicValue, "Data unavailable.")} | 🛡️
              Margin of safety: {mosText}
            </dd>
          </div>

          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-center sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">⏳</span>
              <span>Horizon &amp; Method</span>
            </dt>
            <dd className="text-[14.5px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
              Long-term fundamental · {cleanText(view.valuation.method)}
            </dd>
          </div>

          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-center sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">⚠️</span>
              <span>Risk</span>
            </dt>
            <dd
              className={`flex flex-wrap items-center gap-1.5 text-[14.5px] font-semibold ${riskStyle.textClass}`}
            >
              <span
                aria-hidden="true"
                className={`inline-block size-2.5 rounded-full ${riskStyle.dot}`}
              />
              <span className="capitalize">
                {cleanText(overallRiskLevel, "Unavailable")}
              </span>
              {view.risk?.business_risk?.available ? (
                <span>
                  (Business: {cleanText(view.risk.business_risk.level)}, Financial:{" "}
                  {cleanText(view.risk.financial_risk?.level)})
                </span>
              ) : null}
            </dd>
          </div>

          <div className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[195px_1fr] sm:items-start sm:gap-4 sm:px-6">
            <dt className="flex items-center gap-2 text-[14px] text-[#475569] dark:text-[#94a3b8]">
              <span aria-hidden="true">💡</span>
              <span>Key Driver</span>
            </dt>
            <dd className="text-[14.5px] font-semibold leading-snug text-[#0f172a] dark:text-[#f8fafc]">
              {catalystLine}
            </dd>
          </div>
        </dl>
      </section>

      {/* 4. Investment Thesis */}
      <section className="mt-9 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#0f6b53] dark:text-[#34d399]">
          What the research says
        </p>
        <SectionHeading id="summary" icon="💡" title="Investment Thesis" />
        <div className="space-y-3 text-[15px] leading-[1.72] text-[#1e293b] dark:text-[#cbd5e1]">
          {thesisParagraphs.map((paragraph, idx) => (
            <p key={idx}>{paragraph}</p>
          ))}
        </div>
      </section>

      {/* 5. Factor Scores Table */}
      <section className="mt-9 space-y-3">
        <SectionHeading id="factors" icon="📈" title="Factor Scores" />
        <div className="overflow-x-auto rounded-2xl border border-[#e2e8f0] bg-white dark:border-[#1e2538] dark:bg-[#111520]">
          <table className="w-full min-w-[540px] border-collapse text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f1f5f9] text-[#0f172a] dark:border-[#1e2538] dark:bg-[#181e2e] dark:text-[#f8fafc]">
                <th className="px-4 py-3 font-semibold">Factor</th>
                <th className="w-[100px] px-4 py-3 font-semibold">
                  Score /100
                </th>
                <th className="px-4 py-3 font-semibold">Read</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9] dark:divide-[#1e2538]">
              {factorRows.map((row) => {
                const tone = scoreToneDot(row.scoreNum, row.label);
                return (
                  <tr
                    key={row.factor}
                    className="align-top transition-colors hover:bg-[#f8fafc] dark:hover:bg-[#151b28]"
                  >
                    <td className="whitespace-nowrap px-4 py-3.5 font-medium text-[#0f172a] dark:text-[#f8fafc]">
                      {row.factor}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-[#0f172a] dark:text-[#f8fafc]">
                      {row.scoreText}
                    </td>
                    <td className="px-4 py-3.5 leading-relaxed text-[#334155] dark:text-[#cbd5e1]">
                      <span className="inline-flex items-baseline gap-2">
                        <span
                          aria-hidden="true"
                          className={`mt-1 inline-block size-2.5 shrink-0 rounded-full ${tone.dotClass}`}
                        />
                        <span>{row.read}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[#64748b] dark:text-[#94a3b8]">
          Note: All scores and stage labels are returned directly by the DSP
          backend pipeline — no client-side recalculation or score fabrication.
        </p>
      </section>

      {/* 6. Key KPIs */}
      <section className="mt-9 space-y-3">
        <SectionHeading
          id="kpis"
          icon="💰"
          title="Key KPIs"
          subtitle={`${view.company} — Fundamentals snapshot${formattedDate ? ` (${formattedDate})` : ""}`}
        />
        <KeyValueCard rows={kpiRows} />
      </section>

      {/* 7. Company Moats */}
      <section className="mt-9 space-y-3">
        <SectionHeading
          id="moats"
          icon="🛡️"
          title="Company Moats"
          subtitle={`${view.company} competitive advantages (DSP framework)`}
        />
        <KeyValueCard
          rows={
            view.canonicalMoatDimensions.length > 0
              ? [
                  {
                    icon: "🛡️",
                    label: "Overall Economic Moat",
                    value: buildStageRead(view.moat),
                    tone: /strong|wide|high/.test(
                      String(view.moat.label ?? "").toLowerCase(),
                    )
                      ? "positive"
                      : "default",
                  },
                  ...view.canonicalMoatDimensions.map((dim) => ({
                    icon: "🛡️",
                    label: dim.name,
                    value: cleanText(dim.displayRating, "N/A"),
                    tone: (/strong|wide|high|present/.test(
                      String(dim.displayRating ?? "").toLowerCase(),
                    )
                      ? "positive"
                      : "default") as "positive" | "default",
                  })),
                ]
              : [
                  {
                    icon: "🛡️",
                    label: "Overall Economic Moat",
                    value: buildStageRead(view.moat),
                  },
                  {
                    icon: "🏢",
                    label: "Management Quality",
                    value: buildStageRead(view.management),
                  },
                ]
          }
        />
      </section>

      {/* 8. Financial Metrics Table */}
      <section className="mt-9 space-y-3">
        <SectionHeading id="financials" icon="🧾" title="Financial Metrics" />
        <div className="overflow-x-auto rounded-2xl border border-[#e2e8f0] bg-white dark:border-[#1e2538] dark:bg-[#111520]">
          <table className="w-full min-w-[460px] border-collapse text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f1f5f9] text-[#0f172a] dark:border-[#1e2538] dark:bg-[#181e2e] dark:text-[#f8fafc]">
                <th className="px-4 py-3 font-semibold">Metric</th>
                <th className="px-4 py-3 font-semibold">Value</th>
                <th className="px-4 py-3 font-semibold">Period / Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9] dark:divide-[#1e2538]">
              {financialTableRows.length > 0 ? (
                financialTableRows.map((row) => (
                  <tr
                    key={`${row.metric}-${row.period}`}
                    className="hover:bg-[#f8fafc] dark:hover:bg-[#151b28]"
                  >
                    <td className="px-4 py-3 font-medium text-[#0f172a] dark:text-[#f8fafc]">
                      {row.metric}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0f172a] dark:text-[#f8fafc]">
                      {row.value}
                    </td>
                    <td className="px-4 py-3 text-[#64748b] dark:text-[#94a3b8]">
                      {row.period}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={3}
                    className="px-4 py-4 text-sm text-[#64748b] dark:text-[#94a3b8]"
                  >
                    Verified financial statement series unavailable for this session.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 9. Pros / Cons */}
      <section className="mt-9 space-y-5">
        <SectionHeading id="pros-cons" icon="⚖️" title="Pros / Cons" />

        <div className="space-y-2.5">
          <h3 className="flex items-center gap-2 text-[14.5px] font-bold text-[#047857] dark:text-[#34d399]">
            <span aria-hidden="true">✅</span>
            <span>Bullish points</span>
          </h3>
          {bullishPoints.length > 0 ? (
            <ul className="space-y-2 rounded-2xl border border-[#e2e8f0] bg-white p-5 text-[14px] leading-relaxed text-[#1e293b] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]">
              {bullishPoints.map((point) => (
                <li key={point} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 size-2 shrink-0 rounded-full bg-[#10b981]"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-[#e2e8f0] bg-white px-5 py-4 text-sm text-[#526174] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#94a3b8]">
              Supporting evidence unavailable.
            </p>
          )}
        </div>

        <div className="space-y-2.5">
          <h3 className="flex items-center gap-2 text-[14.5px] font-bold text-[#be123c] dark:text-[#fb7185]">
            <span aria-hidden="true">❌</span>
            <span>Bearish points</span>
          </h3>
          {bearishPoints.length > 0 ? (
            <ul className="space-y-2 rounded-2xl border border-[#e2e8f0] bg-white p-5 text-[14px] leading-relaxed text-[#1e293b] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]">
              {bearishPoints.map((point) => (
                <li key={point} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-1.5 size-2 shrink-0 rounded-full bg-[#f43f5e]"
                  />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-[#e2e8f0] bg-white px-5 py-4 text-sm text-[#526174] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#94a3b8]">
              Opposing points unavailable.
            </p>
          )}
        </div>
      </section>

      {/* 10. Valuation Methodology & DSP Buffett Assessment */}
      <section className="mt-9 space-y-3">
        <SectionHeading
          id="valuation"
          icon="🧮"
          title="Valuation Methodology & DSP Buffett Assessment"
          subtitle={`How intrinsic value and margin of safety are derived for ${view.company}`}
        />
        <KeyValueCard
          rows={[
            {
              icon: "📐",
              label: "Method",
              value: cleanText(view.valuation.method),
            },
            {
              icon: "💰",
              label: "Current Price",
              value: liveCmp ?? "Data unavailable.",
            },
            {
              icon: "🎯",
              label: "Intrinsic Value",
              value: cleanText(view.valuation.intrinsicValue, "Data unavailable."),
              tone: mosTone,
            },
            {
              icon: "🛡️",
              label: "Margin of Safety",
              value: mosText,
              tone: mosTone,
            },
            {
              icon: "⭐",
              label: "DSP Buffett Rating",
              value: `${cleanText(view.buffett?.overallRating)}${
                isAvailable(view.buffett?.recommendation?.action)
                  ? ` · Action: ${view.buffett.recommendation.action}`
                  : ""
              }`,
            },
            {
              icon: "📊",
              label: "Valuation Confidence",
              value: cleanText(view.valuation.confidence),
            },
          ]}
        />

        {!simpleMode ? (
          <div>
            <button
              type="button"
              onClick={() => setShowDetailedBuffett((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f6b53] transition-colors hover:border-[#0f6b53]/50 hover:bg-[#f1f7f4] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#34d399]"
            >
              <span>
                {showDetailedBuffett
                  ? "Hide detailed DSP Buffett & valuation breakdown"
                  : "Expand detailed DSP Buffett & valuation breakdown"}
              </span>
              {showDetailedBuffett ? (
                <ChevronUp className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3.5" aria-hidden="true" />
              )}
            </button>

            {showDetailedBuffett ? (
              <div className="mt-4 space-y-4">
                <Suspense
                  fallback={
                    <p className="text-xs text-[#526174] dark:text-[#94a3b8]">
                      Loading detailed breakdown…
                    </p>
                  }
                >
                  <BuffettIndicatorSection report={view.buffett} />
                  <ValuationTransparencySection
                    transparency={view.valuationTransparency}
                  />
                </Suspense>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 11. Key Risks Register */}
      <section className="mt-9 space-y-3">
        <SectionHeading
          id="risks"
          icon="⚠️"
          title="Key Risks"
          subtitle="Risk Register — severity flagged"
        />

        {riskCategories.length > 0 ? (
          <div className="overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white dark:border-[#1e2538] dark:bg-[#111520]">
            <dl className="divide-y divide-[#f1f5f9] dark:divide-[#1e2538]">
              {riskCategories.map(({ label, item }) => {
                const style = riskSeverityStyle(
                  item.available ? item.level : "unavailable",
                );
                const detail = item.available
                  ? `${cleanText(item.level).toUpperCase()}${
                      item.source_stage ? ` (from ${item.source_stage})` : ""
                    }${item.source_rating ? ` — ${item.source_rating}` : ""}`
                  : item.message || "Data unavailable — no data source connected.";
                return (
                  <div
                    key={label}
                    className="grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[200px_1fr] sm:items-baseline sm:gap-4"
                  >
                    <dt className="flex items-center gap-2 text-[13.5px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">
                      <span
                        aria-hidden="true"
                        className={`inline-block size-2.5 shrink-0 rounded-full ${style.dot}`}
                      />
                      <span>{label}</span>
                    </dt>
                    <dd
                      className={`text-[13.5px] leading-relaxed ${
                        item.available
                          ? style.textClass
                          : "text-[#64748b] dark:text-[#94a3b8]"
                      }`}
                    >
                      {detail}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        ) : null}

        {view.risks.length > 0 ? (
          <ul className="space-y-2 rounded-2xl border border-[#e2e8f0] bg-white p-5 text-[14px] leading-relaxed text-[#1e293b] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1]">
            {view.risks.map((risk) => (
              <li key={risk} className="flex items-start gap-2.5">
                <span
                  aria-hidden="true"
                  className="mt-1.5 size-2 shrink-0 rounded-full bg-[#f59e0b]"
                />
                <span>{risk}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* 12. Authenticated Peer Comparison, Ownership, and News */}
      {!simpleMode ? (
        <>
          <section className="mt-9 space-y-3">
            <SectionHeading
              id="peers"
              icon="🤝"
              title="Peer Comparison"
              subtitle={`Compare ${view.ticker} head-to-head via DSP qualitative comparison engine`}
            />
            <Suspense
              fallback={
                <p className="text-xs text-[#526174] dark:text-[#94a3b8]">Loading peers…</p>
              }
            >
              <PeersSection view={view} />
            </Suspense>
          </section>

          <section className="mt-9 space-y-3">
            <SectionHeading
              id="ownership"
              icon="🤝"
              title="Shareholding Composition"
              subtitle="Authenticated promoter, institutional, and insider feeds"
            />
            <Suspense
              fallback={
                <p className="text-xs text-[#526174] dark:text-[#94a3b8]">Loading ownership…</p>
              }
            >
              <OwnershipSection view={view} />
            </Suspense>
          </section>

          <section className="mt-9 space-y-3">
            <SectionHeading
              id="news"
              icon="📰"
              title="News & Sentiment"
              subtitle="Verified company news and market updates"
            />
            <Suspense
              fallback={<p className="text-xs text-[#526174] dark:text-[#94a3b8]">Loading news…</p>}
            >
              <NewsSection view={view} />
            </Suspense>
          </section>
        </>
      ) : null}

      {/* 13. Sources, Export & Next Steps */}
      <section className="mt-10 space-y-5 border-t border-[#e2e8f0] pt-7 dark:border-[#1e2538]">
        <SectionHeading id="sources" icon="📚" title="Sources & Export" />

        <div className="space-y-2 text-[13.5px] leading-relaxed text-[#475569] dark:text-[#94a3b8]">
          <p>
            Verified DSP backend pipeline outputs for{" "}
            <strong className="text-[#0f172a] dark:text-[#f8fafc]">
              {view.company} ({view.ticker})
            </strong>
            {view.analysisId ? ` · Analysis ID: ${view.analysisId}` : ""}
            {view.pipelineVersion ? ` · Pipeline v${view.pipelineVersion}` : ""}.
            {evidenceEntries.length > 0
              ? ` Evidence records: ${evidenceEntries
                  .map(([k, count]) => `${k.replace(/_/g, " ")} (${count})`)
                  .join(", ")}.`
              : ""}
          </p>
          {view.limitations.length > 0 ? (
            <p className="text-xs text-[#64748b] dark:text-[#94a3b8]">
              Limitations: {view.limitations.join(" ")}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport("html")}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1e293b] transition-colors hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#dde2ed]"
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span>Download HTML Report</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("csv")}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1e293b] transition-colors hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#dde2ed]"
          >
            <FileSpreadsheet className="size-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("json")}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1e293b] transition-colors hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#dde2ed]"
          >
            <FileJson className="size-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <Link
            href="/compare"
            className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0f6b53] transition-colors hover:border-[#0f6b53] hover:bg-[#f1f7f4] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#34d399]"
          >
            <span>Open Side-by-Side Compare</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>

        {exportMessage ? (
          <p className="text-xs font-medium text-[#0f6b53] dark:text-[#34d399]">
            {exportMessage}
          </p>
        ) : null}

        {onFollowUpPrompt ? (
          <div className="space-y-2 pt-1">
            <p className="text-xs font-semibold text-[#64748b] dark:text-[#94a3b8]">
              Suggested next steps:
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                `Compare ${view.ticker} with top sector peers on ROCE, valuation, and margins`,
                `Break down the key downside risks and margin sensitivities for ${view.ticker}`,
                `Summarize ${view.ticker} using the DSP Buffett-style checklist`,
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onFollowUpPrompt(suggestion)}
                  className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2 text-left text-xs font-medium text-[#334155] transition-colors hover:border-[#0f6b53] hover:bg-[#f1f7f4] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#cbd5e1] dark:hover:border-[#34d399]"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <p className="rounded-xl bg-[#f8fafc] px-4 py-3 text-xs leading-relaxed text-[#64748b] dark:bg-[#111520] dark:text-[#94a3b8]">
          📋 This is AI-assisted financial research for educational purposes only.
          Always verify source filings independently. Not SEBI-registered
          investment advice. Please consult a SEBI-registered advisor before
          making investment decisions.
        </p>
      </section>
    </article>
  );
}
