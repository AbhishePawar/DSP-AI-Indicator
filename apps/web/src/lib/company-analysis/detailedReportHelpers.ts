import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import type { ResearchView, StageSectionView } from "@/lib/research/mapResearchView";

export type ReportAssetLens =
  | "equities"
  | "banks"
  | "nbfcs"
  | "reits"
  | "invits"
  | "mutual_funds"
  | "etfs"
  | "fixed_income";

export interface AssetLensConfig {
  id: ReportAssetLens;
  label: string;
  primaryMetrics: string;
  valuationMethodology: string;
  dcfApplicable: boolean;
  nonApplicableSections: number[];
}

export const ASSET_LENS_CONFIGS: readonly AssetLensConfig[] = [
  {
    id: "equities",
    label: "Equities",
    primaryMetrics: "ROIC, Free Cash Flow Conversion, Margins & Intrinsic DCF",
    valuationMethodology: "FCFF / Owner-Earnings DCF + Relative Multiples",
    dcfApplicable: true,
    nonApplicableSections: [],
  },
  {
    id: "banks",
    label: "Banks",
    primaryMetrics: "NIM, CASA Ratio, GNPA/NNPA, CAR, RoA & Price-to-Book",
    valuationMethodology: "Residual Income / Justified P/B (Industrial FCFF DCF Not Applicable)",
    dcfApplicable: false,
    nonApplicableSections: [9],
  },
  {
    id: "nbfcs",
    label: "NBFCs",
    primaryMetrics: "AUM Growth, Net Interest Spreads, Stage-3 Assets, Tier-1 & P/B",
    valuationMethodology: "ROE-Driven P/B & Excess Return Model (Industrial FCFF DCF Not Applicable)",
    dcfApplicable: false,
    nonApplicableSections: [9],
  },
  {
    id: "reits",
    label: "REITs",
    primaryMetrics: "NDCF Yield, Occupancy, WALE, P/NAV & Net Debt / GAV",
    valuationMethodology: "NAV / Cap-Rate & Distribution Discount Model",
    dcfApplicable: false,
    nonApplicableSections: [],
  },
  {
    id: "invits",
    label: "InvITs",
    primaryMetrics: "Toll/Tariff Cash Flows, DSCR, Concession Life & Distribution Yield",
    valuationMethodology: "Concession-Life Cash Flow & Yield Spread Model",
    dcfApplicable: false,
    nonApplicableSections: [],
  },
  {
    id: "mutual_funds",
    label: "Mutual Funds",
    primaryMetrics: "Rolling Alpha, Sharpe Ratio, Expense Ratio, Churn & Portfolio Overlap",
    valuationMethodology: "Risk-Adjusted Benchmark & Expense Comparison (Company DCF Not Applicable)",
    dcfApplicable: false,
    nonApplicableSections: [8, 9, 10, 12],
  },
  {
    id: "etfs",
    label: "ETFs",
    primaryMetrics: "Tracking Difference, Tracking Error, TER & Bid-Ask Liquidity",
    valuationMethodology: "Index Replication & Total Cost Efficiency (Company DCF Not Applicable)",
    dcfApplicable: false,
    nonApplicableSections: [7, 8, 9, 10, 12],
  },
  {
    id: "fixed_income",
    label: "Fixed Income",
    primaryMetrics: "YTM, Modified Duration, Credit Rating, Coupon & Covenant Coverage",
    valuationMethodology: "Yield-to-Maturity & Credit Spread Model (Equity DCF Not Applicable)",
    dcfApplicable: false,
    nonApplicableSections: [4, 5, 10, 12],
  },
] as const;

export function detectReportAssetLens(
  view: ResearchView,
  sector?: string | null,
): ReportAssetLens {
  const haystack = `${view.ticker} ${view.company} ${sector ?? ""}`.toLowerCase();
  if (/\breit\b|embassy|mindspace|brookfield/.test(haystack)) return "reits";
  if (/\binvit\b|indigrid|powergrid invit|irb invit/.test(haystack)) return "invits";
  if (/\betf\b|bees\b|niftybees|juniorbees|goldbees/.test(haystack)) return "etfs";
  if (/\bmutual fund\b|\bfund\b|\bamc\b/.test(haystack) && !/bank/.test(haystack)) {
    return "mutual_funds";
  }
  if (/\bbond\b|\bg-sec\b|\bgsec\b|\bncd\b|\bnhai-|\btax-free\b/.test(haystack)) {
    return "fixed_income";
  }
  if (/\bnbfc\b|bajfinance|bajaj finance|cholafin|shriram|muthoot|manappuram/.test(haystack)) {
    return "nbfcs";
  }
  if (/\bbank\b|hdfcbank|icicibank|sbin|kotakbank|axisbank|indusind/.test(haystack)) {
    return "banks";
  }
  return "equities";
}

export function getAssetLensConfig(lens: ReportAssetLens): AssetLensConfig {
  return (
    ASSET_LENS_CONFIGS.find((c) => c.id === lens) ?? ASSET_LENS_CONFIGS[0]!
  );
}

export function parseNumericValue(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[₹$,%\s,]/g, "").trim();
  if (!cleaned) return null;
  const match = cleaned.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeScoreTo100(raw: string | number | null | undefined): number | null {
  const n = parseNumericValue(raw);
  if (n === null) return null;
  if (n >= 0 && n <= 1) return Math.round(n * 100);
  if (n > 1 && n <= 10) return Math.round(n * 10);
  if (n > 10 && n <= 100) return Math.round(n);
  return null;
}

/**
 * Canonical valuation spread calculations — guarantees Margin of Safety and
 * Potential Upside/Downside are ALWAYS distinct and computed consistently:
 *   Margin of Safety (%)      = ((IntrinsicValue - Price) / IntrinsicValue) * 100
 *   Potential Upside/Downside = ((IntrinsicValue - Price) / Price) * 100
 */
export interface ValuationComparisonMath {
  price: number | null;
  intrinsicValue: number | null;
  marginOfSafetyPct: number | null;
  potentialUpsidePct: number | null;
}

export function computeConsistentValuationMath(
  price: number | null,
  intrinsicValue: number | null,
): ValuationComparisonMath {
  if (
    price === null ||
    intrinsicValue === null ||
    !Number.isFinite(price) ||
    !Number.isFinite(intrinsicValue) ||
    price <= 0 ||
    intrinsicValue <= 0
  ) {
    return {
      price,
      intrinsicValue,
      marginOfSafetyPct: null,
      potentialUpsidePct: null,
    };
  }
  const marginOfSafetyPct = ((intrinsicValue - price) / intrinsicValue) * 100;
  const potentialUpsidePct = ((intrinsicValue - price) / price) * 100;
  return {
    price,
    intrinsicValue,
    marginOfSafetyPct,
    potentialUpsidePct,
  };
}

export function computeCompositeHealthScore(view: ResearchView): {
  overall: number | null;
  components: { label: string; score: number | null; stage: StageSectionView }[];
} {
  const components: {
    label: string;
    score: number | null;
    stage: StageSectionView;
  }[] = [
    {
      label: "Financial & Profitability",
      score: normalizeScoreTo100(view.financial.score),
      stage: view.financial,
    },
    {
      label: "Balance Sheet Strength",
      score: normalizeScoreTo100(view.financialStrength.score),
      stage: view.financialStrength,
    },
    {
      label: "Business Quality & Moat",
      score: normalizeScoreTo100(view.businessQuality.score),
      stage: view.businessQuality,
    },
    {
      label: "Forensic & Governance",
      score: normalizeScoreTo100(view.management.score) ?? normalizeScoreTo100(view.earnings.score),
      stage: view.management,
    },
  ];

  const committeeScore = normalizeScoreTo100(view.committee.score);
  if (committeeScore !== null) {
    return { overall: committeeScore, components };
  }
  const available = components
    .map((c) => c.score)
    .filter((s): s is number => s !== null);
  if (available.length === 0) {
    return { overall: null, components };
  }
  const avg = Math.round(
    available.reduce((acc, v) => acc + v, 0) / available.length,
  );
  return { overall: avg, components };
}

export function formatInrAmount(
  value: number | null | undefined,
  currency = "INR",
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Unavailable";
  }
  const code = (currency || "INR").toUpperCase();
  const prefix = code === "INR" ? "₹" : `${code} `;
  const abs = Math.abs(value);
  if (code === "INR" && abs >= 1e7) {
    return `${prefix}${(value / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
  }
  if (code !== "INR" && abs >= 1e9) {
    return `${prefix}${(value / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 })}B`;
  }
  return `${prefix}${value.toLocaleString(code === "INR" ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Unavailable";
  }
  return `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export interface HistoricalStatementRow {
  period: string;
  revenue: number | null;
  operatingIncome: number | null;
  netIncome: number | null;
  freeCashFlow: number | null;
  operatingMarginPct: number | null;
  basis: "Audited / Reported" | "Estimated";
}

export function extractHistoricalStatementRows(
  statements?: FinancialStatementsPayload | null,
): HistoricalStatementRow[] {
  if (!statements || typeof statements !== "object") return [];
  const rawList =
    (statements as { statements?: unknown[]; periods?: unknown[]; rows?: unknown[] })
      .statements ??
    (statements as { periods?: unknown[] }).periods ??
    (statements as { rows?: unknown[] }).rows ??
    [];

  if (!Array.isArray(rawList)) return [];

  const rows: HistoricalStatementRow[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const period = String(
      rec.period ?? rec.fiscal_year ?? rec.fiscalYear ?? rec.year ?? "",
    ).trim();
    if (!period) continue;

    const revenue = parseNumericValue(
      (rec.revenue ?? rec.total_revenue ?? rec.sales) as number | string | null,
    );
    const operatingIncome = parseNumericValue(
      (rec.operating_income ?? rec.ebit ?? rec.ebitda) as number | string | null,
    );
    const netIncome = parseNumericValue(
      (rec.net_income ?? rec.pat ?? rec.net_profit) as number | string | null,
    );
    const freeCashFlow = parseNumericValue(
      (rec.free_cash_flow ?? rec.fcf) as number | string | null,
    );
    const operatingMarginPct =
      revenue && operatingIncome !== null && revenue > 0
        ? (operatingIncome / revenue) * 100
        : parseNumericValue(
            (rec.operating_margin ?? rec.ebit_margin) as number | string | null,
          );

    const isEstimate = /e$/i.test(period) || Boolean(rec.is_estimate);
    rows.push({
      period,
      revenue,
      operatingIncome,
      netIncome,
      freeCashFlow,
      operatingMarginPct,
      basis: isEstimate ? "Estimated" : "Audited / Reported",
    });
  }

  return rows.slice(-5);
}

export function resolveReferencePrice(
  view: ResearchView,
  marketQuote?: MarketQuotePayload | null,
): { price: number | null; marketCap: number | null; timestamp: string | null; currency: string } {
  const quoteObj = (marketQuote ?? {}) as Record<string, unknown>;
  const quotePrice = parseNumericValue(
    (quoteObj.price ?? quoteObj.last_price ?? quoteObj.ltp ?? quoteObj.close) as
      | number
      | string
      | null,
  );
  const viewPrice = parseNumericValue(view.valuation.currentPrice);
  const price = quotePrice ?? viewPrice;

  const marketCap = parseNumericValue(
    (quoteObj.market_cap ?? quoteObj.marketCap) as number | string | null,
  );
  const timestamp =
    typeof quoteObj.as_of === "string"
      ? quoteObj.as_of
      : typeof quoteObj.timestamp === "string"
        ? quoteObj.timestamp
        : view.analysedAt;

  const currency =
    typeof quoteObj.currency === "string" && quoteObj.currency.trim()
      ? quoteObj.currency.trim().toUpperCase()
      : view.exchange?.toUpperCase() === "NASDAQ" || view.exchange?.toUpperCase() === "NYSE"
        ? "USD"
        : "INR";

  return { price, marketCap, timestamp, currency };
}

export interface SanitizedPublicReportSnapshot {
  shareToken: string;
  createdAt: string;
  revoked: boolean;
  ticker: string;
  company: string;
  exchange: string;
  assetClass: ReportAssetLens;
  healthScore: number | null;
  referencePriceDisplay: string;
  intrinsicValueDisplay: string;
  marginOfSafetyDisplay: string;
  executiveSummary: string;
  branding: {
    brand: "DSP AI Indicator";
    joinPath: "/signup";
    blogPath: "/blog";
  };
}

export function buildSanitizedPublicSnapshot(args: {
  view: ResearchView;
  assetClass: ReportAssetLens;
  healthScore: number | null;
  referencePriceDisplay: string;
  intrinsicValueDisplay: string;
  marginOfSafetyDisplay: string;
  executiveSummary: string;
}): SanitizedPublicReportSnapshot {
  const token = `dsp-pub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    shareToken: token,
    createdAt: new Date().toISOString(),
    revoked: false,
    ticker: args.view.ticker,
    company: args.view.company,
    exchange: args.view.exchange,
    assetClass: args.assetClass,
    healthScore: args.healthScore,
    referencePriceDisplay: args.referencePriceDisplay,
    intrinsicValueDisplay: args.intrinsicValueDisplay,
    marginOfSafetyDisplay: args.marginOfSafetyDisplay,
    executiveSummary: args.executiveSummary.slice(0, 420),
    branding: {
      brand: "DSP AI Indicator",
      joinPath: "/signup",
      blogPath: "/blog",
    },
  };
}

export function buildSocialShareUrl(
  platform: "linkedin" | "x" | "whatsapp" | "telegram" | "facebook",
  snapshotUrl: string,
  headline: string,
): string {
  const encodedUrl = encodeURIComponent(snapshotUrl);
  const encodedText = encodeURIComponent(
    `${headline} — Verified research snapshot via DSP AI Indicator (Research use only, not investment advice).`,
  );
  switch (platform) {
    case "linkedin":
      return `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`;
    case "x":
      return `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`;
    case "whatsapp":
      return `https://wa.me/?text=${encodedText}%20${encodedUrl}`;
    case "telegram":
      return `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`;
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`;
  }
}

export const REPORT_SECTIONS_17 = [
  { num: 1, id: "sec-1", shortLabel: "Overview", title: "1. Company Overview & Business Model" },
  { num: 2, id: "sec-2", shortLabel: "Financials", title: "2. Financial Statement Analysis" },
  { num: 3, id: "sec-3", shortLabel: "Performance", title: "3. Historical Financial Performance" },
  { num: 4, id: "sec-4", shortLabel: "Buffett & Quality", title: "4. Business Quality & Buffett Analysis" },
  { num: 5, id: "sec-5", shortLabel: "Moat", title: "5. Economic Moat & Competitive Advantage" },
  { num: 6, id: "sec-6", shortLabel: "Growth", title: "6. Growth & Profitability Analysis" },
  { num: 7, id: "sec-7", shortLabel: "Management", title: "7. Management Quality & Capital Allocation" },
  { num: 8, id: "sec-8", shortLabel: "Forensics", title: "8. Forensic Accounting & Corporate Governance" },
  { num: 9, id: "sec-9", shortLabel: "Financial Strength", title: "9. Debt, Liquidity & Financial Strength" },
  { num: 10, id: "sec-10", shortLabel: "Dividends", title: "10. Dividend History & Sustainability" },
  { num: 11, id: "sec-11", shortLabel: "Peers", title: "11. Industry Outlook & Peer Comparison" },
  { num: 12, id: "sec-12", shortLabel: "Valuation", title: "12. Intrinsic Valuation & DCF" },
  { num: 13, id: "sec-13", shortLabel: "Scenarios", title: "13. Bull, Base & Bear Scenarios" },
  { num: 14, id: "sec-14", shortLabel: "Risks", title: "14. Risk Assessment & Future Outlook" },
  { num: 15, id: "sec-15", shortLabel: "Committee", title: "15. AI Investment Committee Assessment" },
  { num: 16, id: "sec-16", shortLabel: "Summary", title: "16. Consolidated Research Summary" },
  { num: 17, id: "sec-17", shortLabel: "Sources", title: "17. Verified Sources, Assumptions & Missing Data" },
] as const;

export const MOBILE_SECTION_JUMPS = [
  { id: "sec-1", label: "Overview" },
  { id: "sec-2", label: "Financials" },
  { id: "sec-4", label: "Buffett & Moat" },
  { id: "sec-11", label: "Peers" },
  { id: "sec-12", label: "Valuation" },
  { id: "sec-17", label: "Sources" },
] as const;
