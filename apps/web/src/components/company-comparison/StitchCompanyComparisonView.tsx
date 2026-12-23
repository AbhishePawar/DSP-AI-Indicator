"use client";

import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

import type { AnalyseRequest, AnalyseResponse } from "@/lib/api/compositionTypes";
import { api } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  computeCompositeHealthScore,
  computeConsistentValuationMath,
  detectReportAssetLens,
  formatInrAmount,
  formatSignedPct,
  parseNumericValue,
  resolveReferencePrice,
  type ReportAssetLens,
} from "@/lib/company-analysis/detailedReportHelpers";
import {
  resolveReportsUserScope,
  upsertSavedReport,
} from "@/lib/reports/savedReportsLibrary";
import { mapResearchView } from "@/lib/research/mapResearchView";
import { cn } from "@/lib/utils";

type MatrixTab = "all" | "valuation" | "profitability" | "forensic";

export interface ComparedSecurityEntry {
  ticker: string;
  companyName: string;
  exchange: string;
  assetClass: ReportAssetLens;
  assetClassLabel: string;
  periodLabel: string;
  currency: string;
  loading: boolean;
  error: string | null;
  referencePrice: number | null;
  marketCap: number | null;
  healthScore: number | null;
  moatLabel: string;
  peRatio: number | null;
  pbRatio: number | null;
  intrinsicValue: number | null;
  marginOfSafetyPct: number | null;
  potentialUpsidePct: number | null;
  roePct: number | null;
  rocePct: number | null;
  operatingMarginPct: number | null;
  revenueGrowthPct: number | null;
  ocfToPatPct: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  promoterPledgePct: number | null;
  riskSummary: string | null;
  rawAnalyse: AnalyseResponse | null;
}

interface MetricRowSpec {
  id: string;
  label: string;
  category: Exclude<MatrixTab, "all">;
  format: (entry: ComparedSecurityEntry) => string;
  numericValue?: (entry: ComparedSecurityEntry) => number | null;
  /** Only highlight best when directionally unambiguous on compatible assets. */
  highlightMode?: "higher" | "lower" | "none";
}

function numFromRecord(
  rec: Record<string, unknown> | undefined | null,
  keys: string[],
): number | null {
  if (!rec) return null;
  for (const k of keys) {
    const val = rec[k];
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string") {
      const cleaned = Number(val.replace(/[^0-9.-]/g, ""));
      if (Number.isFinite(cleaned) && val.trim() !== "") return cleaned;
    }
  }
  return null;
}

function escapeCsvCell(val: string): string {
  const s = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

const MATRIX_ROWS: MetricRowSpec[] = [
  {
    id: "market_cap",
    label: "Market Cap (INR)",
    category: "valuation",
    format: (e) => formatInrAmount(e.marketCap, e.currency),
    numericValue: (e) => e.marketCap,
    highlightMode: "none",
  },
  {
    id: "reference_price",
    label: "Reference Price (INR)",
    category: "valuation",
    format: (e) => formatInrAmount(e.referencePrice, e.currency),
    numericValue: (e) => e.referencePrice,
    highlightMode: "none",
  },
  {
    id: "health_score",
    label: "DSP Financial Health Score",
    category: "profitability",
    format: (e) => (e.healthScore !== null ? `${e.healthScore} / 100` : "Unavailable"),
    numericValue: (e) => e.healthScore,
    highlightMode: "higher",
  },
  {
    id: "pe_ratio",
    label: "P/E Ratio (TTM)",
    category: "valuation",
    format: (e) => (e.peRatio !== null ? `${e.peRatio.toFixed(1)}x` : "Unavailable"),
    numericValue: (e) => e.peRatio,
    // Never automatically highlight lower P/E as "superior" without quality context.
    highlightMode: "none",
  },
  {
    id: "pb_ratio",
    label: "P/B Ratio",
    category: "valuation",
    format: (e) => (e.pbRatio !== null ? `${e.pbRatio.toFixed(2)}x` : "Unavailable"),
    numericValue: (e) => e.pbRatio,
    highlightMode: "none",
  },
  {
    id: "intrinsic_value",
    label: "Intrinsic Value (Model-Specific)",
    category: "valuation",
    format: (e) => formatInrAmount(e.intrinsicValue, e.currency),
    numericValue: (e) => e.intrinsicValue,
    highlightMode: "none",
  },
  {
    id: "margin_of_safety",
    label: "Margin of Safety ((IV − Price) / IV)",
    category: "valuation",
    format: (e) => formatSignedPct(e.marginOfSafetyPct),
    numericValue: (e) => e.marginOfSafetyPct,
    highlightMode: "higher",
  },
  {
    id: "potential_upside",
    label: "Potential Upside ((IV − Price) / Price)",
    category: "valuation",
    format: (e) => formatSignedPct(e.potentialUpsidePct),
    numericValue: (e) => e.potentialUpsidePct,
    highlightMode: "none",
  },
  {
    id: "roe",
    label: "Return on Equity (ROE)",
    category: "profitability",
    format: (e) => (e.roePct !== null ? `${e.roePct.toFixed(1)}%` : "Unavailable"),
    numericValue: (e) => e.roePct,
    highlightMode: "higher",
  },
  {
    id: "roce",
    label: "Return on Capital (ROCE / ROIC)",
    category: "profitability",
    format: (e) => (e.rocePct !== null ? `${e.rocePct.toFixed(1)}%` : "Unavailable"),
    numericValue: (e) => e.rocePct,
    highlightMode: "higher",
  },
  {
    id: "op_margin",
    label: "Operating Margin / Core Spread",
    category: "profitability",
    format: (e) =>
      e.operatingMarginPct !== null
        ? `${e.operatingMarginPct.toFixed(1)}%`
        : "Unavailable",
    numericValue: (e) => e.operatingMarginPct,
    highlightMode: "higher",
  },
  {
    id: "rev_growth",
    label: "Revenue / Income Growth",
    category: "profitability",
    format: (e) =>
      e.revenueGrowthPct !== null ? `${e.revenueGrowthPct.toFixed(1)}%` : "Unavailable",
    numericValue: (e) => e.revenueGrowthPct,
    highlightMode: "higher",
  },
  {
    id: "moat",
    label: "Economic Moat & Business Quality",
    category: "profitability",
    format: (e) => e.moatLabel,
    highlightMode: "none",
  },
  {
    id: "ocf_pat",
    label: "OCF / PAT Cash Conversion",
    category: "forensic",
    format: (e) =>
      e.ocfToPatPct !== null ? `${e.ocfToPatPct.toFixed(1)}%` : "Unavailable",
    numericValue: (e) => e.ocfToPatPct,
    highlightMode: "higher",
  },
  {
    id: "debt_equity",
    label: "Debt / Equity Leverage",
    category: "forensic",
    format: (e) =>
      e.debtToEquity !== null ? `${e.debtToEquity.toFixed(2)}x` : "Unavailable",
    numericValue: (e) => e.debtToEquity,
    highlightMode: "none",
  },
  {
    id: "dividend_yield",
    label: "Dividend / Distribution Yield",
    category: "forensic",
    format: (e) =>
      e.dividendYieldPct !== null ? `${e.dividendYieldPct.toFixed(2)}%` : "Unavailable",
    numericValue: (e) => e.dividendYieldPct,
    // Never automatically call higher dividend yield superior without sustainability check.
    highlightMode: "none",
  },
  {
    id: "promoter_pledge",
    label: "Promoter Pledge / Governance Flag",
    category: "forensic",
    format: (e) =>
      e.promoterPledgePct !== null
        ? `${e.promoterPledgePct.toFixed(1)}%`
        : "Unavailable",
    numericValue: (e) => e.promoterPledgePct,
    highlightMode: "lower",
  },
];

export function buildDeterministicComparisonSynthesis(
  entries: ComparedSecurityEntry[],
): {
  crossAssetMismatch: boolean;
  distinctClasses: string[];
  summary: string;
  bullets: string[];
  limitations: string[];
} {
  const ready = entries.filter((e) => !e.loading && !e.error);
  const distinctClasses = Array.from(new Set(ready.map((e) => e.assetClassLabel)));
  const crossAssetMismatch = distinctClasses.length > 1;

  if (ready.length === 0) {
    return {
      crossAssetMismatch: false,
      distinctClasses: [],
      summary:
        "Add two to four securities above to run a deterministic DSP comparison across verified backend filings.",
      bullets: [],
      limitations: [],
    };
  }

  if (ready.length === 1) {
    const only = ready[0];
    return {
      crossAssetMismatch: false,
      distinctClasses,
      summary: `${only.companyName} (${only.ticker}) is loaded. Add at least one more security (up to 4) to evaluate relative quality, financial strength, and valuation.`,
      bullets: [],
      limitations: [],
    };
  }

  const bullets: string[] = [];
  const limitations: string[] = [];

  if (crossAssetMismatch) {
    limitations.push(
      `Cross-asset comparison detected (${distinctClasses.join(" vs ")}). Overall ranking is restricted because banking/NBFC, REIT/InvIT, fund, and industrial equity accounting bases are structurally non-comparable.`,
    );
  }

  const withHealth = ready
    .filter((e) => e.healthScore !== null)
    .sort((a, b) => (b.healthScore ?? 0) - (a.healthScore ?? 0));

  if (withHealth.length >= 2 && !crossAssetMismatch) {
    const leader = withHealth[0];
    const trailer = withHealth[withHealth.length - 1];
    bullets.push(
      `Composite Financial Health: ${leader.ticker} leads (${leader.healthScore}/100) ahead of ${trailer.ticker} (${trailer.healthScore}/100) across verified DSP quality pillars.`,
    );
  } else if (withHealth.length === 0) {
    limitations.push(
      "Composite Financial Health Scores were unavailable from the backend payload for one or more selected securities.",
    );
  }

  const withRoe = ready
    .filter((e) => e.roePct !== null)
    .sort((a, b) => (b.roePct ?? 0) - (a.roePct ?? 0));
  if (withRoe.length >= 2) {
    bullets.push(
      `Profitability & Capital Efficiency: ${withRoe[0].ticker} reports the highest verified ROE (${withRoe[0].roePct?.toFixed(1)}%), compared with ${withRoe[withRoe.length - 1].ticker} (${withRoe[withRoe.length - 1].roePct?.toFixed(1)}%).`,
    );
  }

  const withMos = ready
    .filter((e) => e.marginOfSafetyPct !== null)
    .sort((a, b) => (b.marginOfSafetyPct ?? -999) - (a.marginOfSafetyPct ?? -999));
  if (withMos.length >= 2) {
    bullets.push(
      `Valuation Discipline: ${withMos[0].ticker} shows a ${formatSignedPct(withMos[0].marginOfSafetyPct)} margin of safety against its model-specific intrinsic estimate. Multiples alone (such as lower P/E or higher dividend yield) do not establish superiority without business quality and cash conversion.`,
    );
  } else {
    limitations.push(
      "Intrinsic valuation and Margin of Safety are withheld where verified cash-flow or asset-specific inputs are incomplete.",
    );
  }

  const missingDataTickers = ready
    .filter((e) => e.referencePrice === null || e.marketCap === null)
    .map((e) => e.ticker);
  if (missingDataTickers.length > 0) {
    limitations.push(
      `Incomplete reference price or market-cap data for: ${missingDataTickers.join(", ")}.`,
    );
  }

  const summary = crossAssetMismatch
    ? `Comparing ${ready.map((e) => e.ticker).join(", ")} across different asset classes (${distinctClasses.join(", ")}). Review asset-specific disclosures rather than headline multiples.`
    : `Deterministic comparison across ${ready.map((e) => e.ticker).join(", ")} (${distinctClasses[0] || "Equities"}). Evaluate business quality, cash conversion, governance, and margin of safety together before drawing conclusions.`;

  return {
    crossAssetMismatch,
    distinctClasses,
    summary,
    bullets,
    limitations,
  };
}

function parseInitialSymbols(param: string | null): string[] {
  if (!param) return [];
  const unique = new Set<string>();
  for (const part of param.split(/[\s,;|]+/)) {
    const clean = part.trim().toUpperCase().replace(/[^A-Z0-9.&-]/g, "");
    if (clean && unique.size < 4) unique.add(clean);
  }
  return Array.from(unique);
}

export function StitchCompanyComparisonView() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const userScope = useMemo(() => resolveReportsUserScope(user), [user]);

  const [symbols, setSymbols] = useState<string[]>(() =>
    parseInitialSymbols(
      searchParams.get("symbols") || searchParams.get("symbol"),
    ),
  );
  const [entriesMap, setEntriesMap] = useState<Record<string, ComparedSecurityEntry>>({});
  const [activeTab, setActiveTab] = useState<MatrixTab>("all");

  // Add Security Dialog State
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTickerInput, setNewTickerInput] = useState("");
  const [replaceTarget, setReplaceTarget] = useState<string | null>(null);

  // Follow-up Ask DSP State
  const [followUpInput, setFollowUpInput] = useState("");
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const [followUpReplies, setFollowUpReplies] = useState<
    { question: string; answer: string }[]
  >([]);

  const [notice, setNotice] = useState<string | null>(null);

  const loadSecurity = useCallback(async (ticker: string) => {
    const clean = ticker.trim().toUpperCase();
    setEntriesMap((prev) => ({
      ...prev,
      [clean]: {
        ticker: clean,
        companyName: prev[clean]?.companyName || clean,
        exchange: prev[clean]?.exchange || "NSE",
        assetClass: prev[clean]?.assetClass || "equity",
        assetClassLabel: prev[clean]?.assetClassLabel || "Equity",
        periodLabel: "Latest verified filing",
        currency: "INR",
        loading: true,
        error: null,
        referencePrice: null,
        marketCap: null,
        healthScore: null,
        moatLabel: "Pending",
        peRatio: null,
        pbRatio: null,
        intrinsicValue: null,
        marginOfSafetyPct: null,
        potentialUpsidePct: null,
        roePct: null,
        rocePct: null,
        operatingMarginPct: null,
        revenueGrowthPct: null,
        ocfToPatPct: null,
        debtToEquity: null,
        dividendYieldPct: null,
        promoterPledgePct: null,
        riskSummary: null,
        rawAnalyse: null,
      },
    }));

    try {
      const analyseReq: AnalyseRequest = {
        ticker: clean,
        company_name: clean,
        exchange: "NSE",
      };
      const [analyseRes, quoteRes] = await Promise.allSettled([
        api.analyse(analyseReq),
        api.marketQuote(clean),
      ]);

      const analyse =
        analyseRes.status === "fulfilled" ? analyseRes.value : null;
      const quote = quoteRes.status === "fulfilled" ? quoteRes.value : null;

      if (!analyse && !quote) {
        throw new Error(`No verified data returned for ${clean}.`);
      }

      const view = analyse ? mapResearchView(analyse, analyseReq) : null;
      const lens = view ? detectReportAssetLens(view) : "equity";
      const quotePrice =
        quote && typeof quote.price === "number" ? quote.price : null;
      const refPrice = view
        ? resolveReferencePrice(
            view,
            quote
              ? ({
                  price: quotePrice,
                  currency: quote.currency || "INR",
                } as Parameters<typeof resolveReferencePrice>[1])
              : null,
          )
        : {
            price: quotePrice,
            marketCap: null,
            currency: "INR",
          };

      const price = refPrice.price ?? quotePrice;
      const health = view
        ? computeCompositeHealthScore(view)
        : { overall: null, components: [] };
      const ivNum = view ? parseNumericValue(view.valuation.intrinsicValue) : null;
      const valMath = computeConsistentValuationMath(price, ivNum);

      const raw = ((analyse?.payload ?? analyse ?? {}) as unknown) as Record<
        string,
        unknown
      >;
      const fundamentals = (raw.fundamentals ?? raw.ratios ?? raw.metrics ?? {}) as Record<
        string,
        unknown
      >;

      const assetLabelMap: Record<ReportAssetLens, string> = {
        equity: "Equity",
        bank_nbfc: "Bank / NBFC",
        reit_invit: "REIT / InvIT",
        fund_etf: "Mutual Fund / ETF",
        bond: "Fixed Income",
      };

      const moatRaw = view?.moat?.summary || view?.moat?.verdict || "";
      const moatLabel =
        moatRaw && moatRaw.toLowerCase() !== "unavailable"
          ? moatRaw.slice(0, 36)
          : "Unverified";

      setEntriesMap((prev) => ({
        ...prev,
        [clean]: {
          ticker: clean,
          companyName: view?.company || clean,
          exchange: view?.exchange || "NSE",
          assetClass: lens,
          assetClassLabel: assetLabelMap[lens],
          periodLabel: "Latest verified filing",
          currency: refPrice.currency || "INR",
          loading: false,
          error: null,
          referencePrice: price,
          marketCap: refPrice.marketCap,
          healthScore: health.overall,
          moatLabel,
          peRatio: numFromRecord(fundamentals, ["pe", "pe_ratio", "trailing_pe"]),
          pbRatio: numFromRecord(fundamentals, ["pb", "pb_ratio", "price_to_book"]),
          intrinsicValue: valMath.intrinsicValue,
          marginOfSafetyPct: valMath.marginOfSafetyPct,
          potentialUpsidePct: valMath.potentialUpsidePct,
          roePct: numFromRecord(fundamentals, ["roe", "roe_pct", "return_on_equity"]),
          rocePct: numFromRecord(fundamentals, ["roce", "roic", "roce_pct"]),
          operatingMarginPct: numFromRecord(fundamentals, [
            "operating_margin",
            "ebit_margin",
            "nim",
          ]),
          revenueGrowthPct: numFromRecord(fundamentals, [
            "revenue_growth",
            "sales_growth",
            "revenue_cagr_3y",
          ]),
          ocfToPatPct: numFromRecord(fundamentals, ["ocf_pat", "ocf_to_pat", "fcf_conversion"]),
          debtToEquity: numFromRecord(fundamentals, ["debt_to_equity", "de_ratio"]),
          dividendYieldPct: numFromRecord(fundamentals, ["dividend_yield", "yield_pct"]),
          promoterPledgePct: numFromRecord(fundamentals, ["promoter_pledge", "pledge_pct"]),
          riskSummary: view?.weaknesses?.[0] || null,
          rawAnalyse: analyse,
        },
      }));
    } catch (err) {
      setEntriesMap((prev) => ({
        ...prev,
        [clean]: {
          ...(prev[clean] || {
            ticker: clean,
            companyName: clean,
            exchange: "NSE",
            assetClass: "equity" as const,
            assetClassLabel: "Equity",
            periodLabel: "Unavailable",
            currency: "INR",
            referencePrice: null,
            marketCap: null,
            healthScore: null,
            moatLabel: "Unavailable",
            peRatio: null,
            pbRatio: null,
            intrinsicValue: null,
            marginOfSafetyPct: null,
            potentialUpsidePct: null,
            roePct: null,
            rocePct: null,
            operatingMarginPct: null,
            revenueGrowthPct: null,
            ocfToPatPct: null,
            debtToEquity: null,
            dividendYieldPct: null,
            promoterPledgePct: null,
            riskSummary: null,
            rawAnalyse: null,
          }),
          loading: false,
          error: err instanceof Error ? err.message : "Failed to load security data.",
        },
      }));
    }
  }, []);

  useEffect(() => {
    for (const sym of symbols) {
      if (!entriesMap[sym]) {
        void loadSecurity(sym);
      }
    }
  }, [symbols, entriesMap, loadSecurity]);

  const entries = useMemo(
    () => symbols.map((sym) => entriesMap[sym]).filter(Boolean),
    [symbols, entriesMap],
  );

  const visibleRows = useMemo(
    () =>
      activeTab === "all"
        ? MATRIX_ROWS
        : MATRIX_ROWS.filter((r) => r.category === activeTab),
    [activeTab],
  );

  const synthesis = useMemo(
    () => buildDeterministicComparisonSynthesis(entries),
    [entries],
  );

  function handleAddOrReplaceSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = newTickerInput
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9.&-]/g, "");
    if (!cleaned) return;

    if (replaceTarget) {
      setSymbols((prev) =>
        prev.map((s) => (s === replaceTarget ? cleaned : s)).filter((v, i, a) => a.indexOf(v) === i),
      );
      setReplaceTarget(null);
      setNewTickerInput("");
      setAddModalOpen(false);
      void loadSecurity(cleaned);
      return;
    }

    if (symbols.includes(cleaned)) {
      setNotice(`${cleaned} is already in this comparison matrix.`);
      return;
    }
    if (symbols.length >= 4) {
      setNotice("Maximum 4 securities can be compared side-by-side. Remove or replace one first.");
      return;
    }
    setSymbols((prev) => [...prev, cleaned]);
    setNewTickerInput("");
    setAddModalOpen(false);
    setNotice(null);
  }

  function handleRemoveSecurity(ticker: string) {
    setSymbols((prev) => prev.filter((s) => s !== ticker));
  }

  function handleExportCsv() {
    if (entries.length === 0) return;
    const headers = ["Metric", ...entries.map((e) => `${e.ticker} (${e.assetClassLabel})`)];
    const rows = visibleRows.map((row) => [
      row.label,
      ...entries.map((entry) => row.format(entry)),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => escapeCsvCell(cell)).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dsp-comparison-${symbols.join("-")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setNotice(`Exported comparison matrix CSV for ${symbols.join(", ")}.`);
  }

  function handleSaveComparison() {
    if (entries.length < 2) {
      setNotice("Add at least two securities before saving a comparison report.");
      return;
    }
    const id = `cmp_${symbols.join("_").toLowerCase()}_${Date.now().toString(36)}`;
    const topScore = entries
      .map((e) => e.healthScore)
      .filter((s): s is number => s !== null)
      .sort((a, b) => b - a)[0] ?? null;

    upsertSavedReport(userScope, {
      reportId: id,
      title: `${symbols.join(" vs ")} — Side-by-Side DSP Comparison`,
      tickers: [...symbols],
      primaryTicker: symbols[0],
      exchange: entries[0]?.exchange || "NSE",
      companyName: entries.map((e) => e.companyName).join(" vs "),
      assetClass: synthesis.crossAssetMismatch
        ? "Multi-Asset"
        : entries[0]?.assetClassLabel || "Equity",
      kind: "comparison",
      summary: synthesis.summary,
      healthScore: synthesis.crossAssetMismatch ? null : topScore,
      referencePrice: entries[0]
        ? formatInrAmount(entries[0].referencePrice, entries[0].currency)
        : null,
      valuationBand: null,
      marginOfSafety: entries[0]
        ? formatSignedPct(entries[0].marginOfSafetyPct)
        : null,
      qualityHighlights: synthesis.bullets,
      forensicHighlights: [],
      historicalRows: [],
      citations: [],
      limitations: synthesis.limitations,
      filingTags: ["Comparison Matrix", ...symbols],
      calculationVersion: "DSP Comparison v2",
      reopenHref: `/analysis/compare?symbols=${encodeURIComponent(symbols.join(","))}`,
      share: null,
    });
    setNotice("Comparison saved to your Saved Reports library (/reports).");
  }

  async function handleFollowUpSubmit(event: FormEvent) {
    event.preventDefault();
    const q = followUpInput.trim();
    if (!q || symbols.length === 0) return;

    setFollowUpLoading(true);
    setFollowUpInput("");
    try {
      const res = await api.copilotV2Chat({
        message: `Comparing ${symbols.join(", ")}: ${q}`,
        symbols,
      });
      const answer =
        (res as unknown as { answer?: string; reply?: string; message?: string })
          ?.answer ||
        (res as unknown as { reply?: string })?.reply ||
        (res as unknown as { message?: string })?.message ||
        "Follow-up comparison response returned without narrative text.";
      setFollowUpReplies((prev) => [...prev, { question: q, answer }]);
    } catch (err) {
      setFollowUpReplies((prev) => [
        ...prev,
        {
          question: q,
          answer:
            err instanceof Error
              ? `Could not complete AI follow-up: ${err.message}`
              : "AI follow-up service is currently unavailable.",
        },
      ]);
    } finally {
      setFollowUpLoading(false);
    }
  }

  return (
    <div
      data-testid="stitch-company-comparison"
      className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 pb-10"
    >
      {/* Title & Primary Controls */}
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold text-[var(--fg)]">
            Side-by-Side Security Comparison
          </h1>
          <p className="text-sm text-[var(--muted)]">
            Compare up to four securities across verified filings, Buffett quality,
            forensic governance, and model-specific valuation in INR.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={symbols.length >= 4}
            onClick={() => {
              setReplaceTarget(null);
              setAddModalOpen(true);
            }}
            data-testid="comparison-add-security"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-xs font-bold text-[var(--fg)] hover:bg-[var(--surface-2)] disabled:opacity-50"
          >
            <Plus className="size-4" aria-hidden />
            <span>Add Security ({symbols.length}/4)</span>
          </button>

          <button
            type="button"
            disabled={entries.length < 2}
            onClick={handleSaveComparison}
            data-testid="comparison-save-report"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-xs font-bold text-[var(--fg)] hover:bg-[var(--surface-2)] disabled:opacity-50"
          >
            <BookmarkCheck className="size-4 text-[var(--dsp-secondary)]" aria-hidden />
            <span>Save to Reports</span>
          </button>

          <button
            type="button"
            disabled={entries.length === 0}
            onClick={handleExportCsv}
            data-testid="comparison-export-matrix"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dsp-primary)] px-4 py-2 text-xs font-bold text-[var(--dsp-on-primary)] hover:opacity-90 disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden />
            <span>Export Matrix</span>
          </button>
        </div>
      </section>

      {notice && (
        <div
          role="status"
          data-testid="comparison-notice"
          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--dsp-secondary)]/40 bg-[var(--dsp-secondary-container)]/30 px-4 py-2.5 text-xs text-[var(--fg)]"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {/* Cross-Asset Methodological Limitation Warning */}
      {synthesis.crossAssetMismatch && (
        <div
          role="status"
          data-testid="comparison-cross-asset-warning"
          className="flex items-start gap-2.5 rounded-xl border border-[var(--dsp-tertiary)]/50 bg-[var(--dsp-tertiary-container)]/35 p-4 text-xs text-[var(--fg)]"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[var(--dsp-tertiary)]" aria-hidden />
          <div>
            <strong className="font-bold">Cross-Asset Comparison Limitation:</strong>{" "}
            Selected securities span different asset classes (
            {synthesis.distinctClasses.join(", ")}). Composite ranking is withheld
            across incompatible accounting structures.
          </div>
        </div>
      )}

      {/* Metric Focus Tabs */}
      <div
        role="tablist"
        aria-label="Comparison category"
        className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-3"
      >
        {(
          [
            ["all", "All Metrics"],
            ["valuation", "Valuation & DCF"],
            ["profitability", "Profitability & Moat"],
            ["forensic", "Forensic & Payout"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            data-testid={`comparison-tab-${id}`}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors",
              activeTab === id
                ? "bg-[var(--dsp-primary)] text-[var(--dsp-on-primary)]"
                : "text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Selected Security Scorecards (Empty State or 1-4 Cards) */}
      {entries.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--card)] p-10 text-center">
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-[var(--fg)]">
            Select Securities to Compare Side-by-Side
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[var(--muted)]">
            Enter 2 to 4 tickers (equities, banks, NBFCs, REITs, InvITs, ETFs, or
            funds) to load live verified backend analytics via{" "}
            <span className="font-mono">/api/v1/analyse</span>. No hardcoded
            sample figures are displayed.
          </p>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[var(--dsp-primary)] px-5 py-2.5 text-xs font-bold text-[var(--dsp-on-primary)] hover:opacity-90"
          >
            <Plus className="size-4" aria-hidden />
            <span>Add First Security</span>
          </button>
        </section>
      ) : (
        <>
          <section
            aria-label="Selected securities summary"
            className={cn(
              "grid grid-cols-1 gap-4",
              entries.length === 2
                ? "md:grid-cols-2"
                : entries.length === 3
                  ? "md:grid-cols-3"
                  : entries.length >= 4
                    ? "md:grid-cols-2 lg:grid-cols-4"
                    : "md:grid-cols-2",
            )}
          >
            {entries.map((entry) => (
              <article
                key={entry.ticker}
                data-testid={`comparison-card-${entry.ticker}`}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-xs text-[var(--dsp-secondary)]">
                      {entry.exchange}: {entry.ticker} · {entry.assetClassLabel}
                    </span>
                    <h2 className="truncate text-base font-bold text-[var(--fg)]">
                      {entry.companyName}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setReplaceTarget(entry.ticker);
                        setNewTickerInput("");
                        setAddModalOpen(true);
                      }}
                      title={`Replace ${entry.ticker}`}
                      aria-label={`Replace ${entry.ticker}`}
                      className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]"
                    >
                      <RefreshCw className="size-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSecurity(entry.ticker)}
                      title={`Remove ${entry.ticker}`}
                      aria-label={`Remove ${entry.ticker}`}
                      className="rounded p-1 text-[var(--muted)] hover:bg-[var(--dsp-error-container)]/40 hover:text-[var(--dsp-error)]"
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </div>
                </div>

                {entry.loading ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-[var(--muted)]">
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    <span>Loading verified filings…</span>
                  </div>
                ) : entry.error ? (
                  <p className="text-xs text-[var(--dsp-error)]">{entry.error}</p>
                ) : (
                  <div className="flex items-baseline justify-between border-t border-[var(--border)] pt-3">
                    <div>
                      <span className="block text-[11px] font-bold text-[var(--muted)]">
                        Reference Price
                      </span>
                      <span className="font-mono text-base font-bold tabular-nums text-[var(--fg)]">
                        {formatInrAmount(entry.referencePrice, entry.currency)}
                      </span>
                    </div>
                    <span className="rounded-full bg-[var(--dsp-secondary-container)] px-2.5 py-0.5 font-mono text-xs font-bold text-[var(--dsp-on-secondary-container)]">
                      {entry.healthScore !== null
                        ? `${entry.healthScore}/100`
                        : "N/A"}
                    </span>
                  </div>
                )}

                <Link
                  href={`/analysis?symbol=${encodeURIComponent(entry.ticker)}&mode=full`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[var(--dsp-secondary)] hover:underline"
                >
                  <span>Open 17-Section Report</span>
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </article>
            ))}
          </section>

          {/* Dynamic Side-by-Side Comparison Matrix */}
          <section
            aria-label="Financial comparison matrix"
            className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]"
          >
            <table className="w-full min-w-[600px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]">
                  <th
                    scope="col"
                    className="px-4 py-3 text-xs font-bold text-[var(--muted)]"
                  >
                    Metric (INR · Matched Basis)
                  </th>
                  {entries.map((entry) => (
                    <th
                      key={entry.ticker}
                      scope="col"
                      className="px-4 py-3 text-right font-mono text-xs font-bold text-[var(--fg)]"
                    >
                      {entry.ticker}
                      <span className="block font-sans text-[10px] font-normal text-[var(--muted)]">
                        {entry.periodLabel}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-sm">
                {visibleRows.map((row) => {
                  let bestVal: number | null = null;
                  if (
                    !synthesis.crossAssetMismatch &&
                    row.numericValue &&
                    row.highlightMode &&
                    row.highlightMode !== "none"
                  ) {
                    const nums = entries
                      .map((e) => row.numericValue!(e))
                      .filter((v): v is number => v !== null);
                    if (nums.length >= 2) {
                      bestVal =
                        row.highlightMode === "higher"
                          ? Math.max(...nums)
                          : Math.min(...nums);
                    }
                  }

                  return (
                    <tr key={row.id}>
                      <th
                        scope="row"
                        className="px-4 py-3 text-xs font-bold text-[var(--fg)]"
                      >
                        {row.label}
                      </th>
                      {entries.map((entry) => {
                        const rawNum = row.numericValue?.(entry) ?? null;
                        const isBest = bestVal !== null && rawNum === bestVal;
                        return (
                          <td
                            key={entry.ticker}
                            className={cn(
                              "px-4 py-3 text-right font-mono text-xs tabular-nums",
                              isBest
                                ? "font-bold text-[var(--dsp-secondary)]"
                                : "text-[var(--fg)]",
                            )}
                          >
                            {entry.loading ? "…" : row.format(entry)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          {/* Evidence-Based DSP AI Comparison Synthesis & Interactive Follow-Up */}
          <section className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-5 text-[var(--dsp-secondary)]" aria-hidden />
                <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-[var(--fg)]">
                  DSP AI Comparison Synthesis
                </h2>
              </div>
              <span className="font-mono text-xs text-[var(--muted)]">
                Verified Filings · INR · Research Use Only
              </span>
            </div>

            <p className="text-sm leading-relaxed text-[var(--fg)]">
              {synthesis.summary}
            </p>

            {synthesis.bullets.length > 0 && (
              <ul className="space-y-2 text-sm text-[var(--muted)]">
                {synthesis.bullets.map((b, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--dsp-secondary)]" aria-hidden />
                    <span className="text-[var(--fg)]">{b}</span>
                  </li>
                ))}
              </ul>
            )}

            {synthesis.limitations.length > 0 && (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)]/60 p-3 text-xs text-[var(--muted)]">
                <strong className="font-bold text-[var(--fg)]">
                  Methodology &amp; Data Notes:
                </strong>{" "}
                {synthesis.limitations.join(" ")}
              </div>
            )}

            {/* Follow-up Answers Thread (Preserving Selected Securities) */}
            {followUpReplies.length > 0 && (
              <div className="space-y-3 border-t border-[var(--border)] pt-4">
                {followUpReplies.map((item, idx) => (
                  <div
                    key={idx}
                    className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs"
                  >
                    <p className="font-bold text-[var(--fg)]">Q: {item.question}</p>
                    <p className="leading-relaxed text-[var(--muted)]">
                      {item.answer}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Follow-up Ask DSP Form */}
            <form
              onSubmit={handleFollowUpSubmit}
              className="flex items-center gap-3 border-t border-[var(--border)] pt-4"
            >
              <label htmlFor="comparison-followup-input" className="sr-only">
                Ask DSP a follow-up question about these securities
              </label>
              <input
                id="comparison-followup-input"
                type="text"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                placeholder={`Ask DSP to compare specific ratios, governance, or risks across ${symbols.join(", ")}...`}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={followUpLoading || !followUpInput.trim()}
                data-testid="comparison-ask-dsp"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--dsp-primary)] px-4 py-2 text-xs font-bold text-[var(--dsp-on-primary)] hover:opacity-90 disabled:opacity-50"
              >
                {followUpLoading ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Send className="size-3.5" aria-hidden />
                )}
                <span>Ask DSP</span>
              </button>
            </form>
          </section>
        </>
      )}

      {/* Add / Replace Security Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-security-title"
          data-testid="comparison-add-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2
                id="add-security-title"
                className="font-[family-name:var(--font-display)] text-xl font-semibold text-[var(--fg)]"
              >
                {replaceTarget
                  ? `Replace ${replaceTarget}`
                  : "Add Security to Comparison"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setAddModalOpen(false);
                  setReplaceTarget(null);
                }}
                aria-label="Close modal"
                className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-2)]"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <form onSubmit={handleAddOrReplaceSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="comparison-ticker-input"
                  className="block text-xs font-bold text-[var(--fg)]"
                >
                  NSE / BSE Ticker Symbol
                </label>
                <input
                  id="comparison-ticker-input"
                  type="text"
                  autoFocus
                  value={newTickerInput}
                  onChange={(e) => setNewTickerInput(e.target.value)}
                  placeholder="e.g., TCS, INFY, HDFCBANK, EMBASSY"
                  data-testid="comparison-ticker-input"
                  className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-sm uppercase text-[var(--fg)] placeholder:normal-case placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddModalOpen(false);
                    setReplaceTarget(null);
                  }}
                  className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-xs font-bold text-[var(--fg)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="comparison-confirm-add"
                  className="rounded-lg bg-[var(--dsp-primary)] px-4 py-2 text-xs font-bold text-[var(--dsp-on-primary)] hover:opacity-90"
                >
                  {replaceTarget ? "Replace Security" : "Add Security"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
