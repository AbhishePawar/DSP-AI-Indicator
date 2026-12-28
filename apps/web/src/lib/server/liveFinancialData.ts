/**
 * Server-only live financial data adapters for DSP AI Indicator.
 *
 * Authoritative public data sources verified live from this runtime:
 * 1. Screener.in (Indian listed equities, banks, NBFCs, REITs, InvITs — audited consolidated/standalone statements)
 * 2. MFapi.in / AMFI India (Indian mutual fund scheme metadata and full historical daily NAV series)
 * 3. SEC EDGAR XBRL CompanyFacts (US-listed equities audited 10-K filings)
 *
 * Strict integrity guarantees:
 * - Zero fabricated financial numbers. Missing source values remain `null`.
 * - Explicit currency, unit scale, reporting basis, fiscal period, and source URL provenance on every payload.
 * - Request coalescing + TTL caching + gentle HTTP 429 retry backoff to respect provider rate limits.
 * - Strict SSRF-safe symbol sanitization.
 */

import {
  classifyInstrumentClass,
  type ResearchInstrumentClass,
} from "@/lib/research/researchProgress";
import {
  retrieveAndAnalyzePrimaryDocuments,
  type DocumentAnalysisBundle,
} from "./documentAnalyzer";
import {
  fetchHistoricalMarketRiskBundle,
  type HistoricalMarketBundle,
} from "./historicalMarketData";
import {
  buildFieldLevelProviderRouting,
  fetchIndiaApiEnrichment,
  isIndiaApiEligibleSecurity,
  type FieldLevelProviderRoutingReport,
  type IndiaApiEnrichment,
} from "./indiaApiAdapter";

export type ReportingBasis = "consolidated" | "standalone" | "nav_series" | "unknown";

export type EfficiencyRatioSnapshot = {
  period_label: string;
  debtor_days: number | null;
  inventory_days: number | null;
  days_payable: number | null;
  cash_conversion_cycle: number | null;
  working_capital_days: number | null;
  roce_pct: number | null;
};

export type CostAndDebtScheduleBreakdown = {
  period_label: string | null;
  material_cost_pct: number | null;
  employee_cost_pct: number | null;
  other_expenses_pct: number | null;
  long_term_borrowings: number | null;
  short_term_borrowings: number | null;
  lease_liabilities: number | null;
  other_borrowings: number | null;
  working_capital_cash_change: number | null;
  direct_taxes_paid: number | null;
  dividends_paid: number | null;
};

export type SectorOperatingKpi = {
  short_label: string;
  full_label: string;
  value_text: string;
  numeric_value: number | null;
  period_label: string | null;
  source_url: string | null;
};

export type PeerComparisonRow = {
  company_name: string;
  is_target: boolean;
  positioning_tag: string | null;
  positioning_note: string | null;
  cmp: number | null;
  pe: number | null;
  market_cap_cr: number | null;
  div_yield_pct: number | null;
  np_qtr_cr: number | null;
  qtr_profit_var_pct: number | null;
  sales_qtr_cr: number | null;
  qtr_sales_var_pct: number | null;
  roce_pct: number | null;
  sector_kpis: Record<string, string>;
};

export type PeerComparisonPackage = {
  peer_group_name: string | null;
  kpi_columns: string[];
  target_kpis: SectorOperatingKpi[];
  peers: PeerComparisonRow[];
};

export type FinancialStatementPeriod = {
  period_label: string;
  period_type: "annual" | "ttm" | "quarterly";
  fiscal_year: number | null;
  period_start?: string | null;
  period_end: string;
  filing_date?: string | null;
  accession_number?: string | null;
  form_type?: string | null;
  balance_sheet_period_label?: string | null;
  reporting_currency: string;
  unit_scale: "INR_CRORES" | "USD" | "INR_PER_UNIT";
  restated: boolean;
  income_statement: {
    revenue: number | null;
    expenses: number | null;
    operating_profit: number | null;
    operating_margin_pct: number | null;
    other_income: number | null;
    interest_expense: number | null;
    depreciation: number | null;
    profit_before_tax: number | null;
    tax_rate_pct: number | null;
    net_income: number | null;
    eps: number | null;
    dividend_payout_pct: number | null;
  };
  balance_sheet: {
    equity_capital: number | null;
    reserves: number | null;
    total_equity: number | null;
    deposits: number | null;
    total_debt: number | null;
    other_liabilities: number | null;
    total_liabilities: number | null;
    fixed_assets: number | null;
    cwip: number | null;
    investments: number | null;
    other_assets: number | null;
    total_assets: number | null;
    /** Backward-compatible cash field: strict cash when available, else Cash & Bank Balances */
    cash_and_equivalents: number | null;
    /** Strict Ind-AS 7 / US-GAAP Cash & Cash Equivalents (null when source only reports combined Cash & Bank Balances) */
    cash_and_cash_equivalents_strict: number | null;
    /** Other bank balances (short-term FDs / earmarked accounts) when separately disclosed */
    other_bank_balances: number | null;
    /** Combined Cash & Bank Balances (e.g. Screener "Cash Equivalents" = Cash + Other Bank Balances) */
    cash_and_bank_balances: number | null;
    /** Liquid / marketable investments (Screener Balance Sheet Investments or US-GAAP MarketableSecuritiesCurrent) */
    liquid_investments: number | null;
    cash_classification_basis:
      | "strict_cash_and_equivalents"
      | "cash_and_bank_balances_combined"
      | "unavailable";
  };
  cash_flow: {
    operating_cash_flow: number | null;
    investing_cash_flow: number | null;
    financing_cash_flow: number | null;
    net_cash_flow: number | null;
    /** Backward-compatible CapEx field (= gross_capex) */
    capital_expenditures: number | null;
    /** Gross capital expenditure (Fixed assets purchased) */
    gross_capex: number | null;
    /** Proceeds from sale/disposal of fixed assets (Fixed assets sold) */
    asset_disposal_proceeds: number | null;
    /** Net CapEx = Gross CapEx - Asset Disposal Proceeds */
    net_capex: number | null;
    /** Backward-compatible FCF field (= basic_fcf = OCF - Gross CapEx for non-financials) */
    free_cash_flow: number | null;
    /** Independently calculated Basic FCF = OCF - Gross CapEx */
    basic_fcf: number | null;
    /** Net-CapEx FCF = OCF - Net CapEx (reconciles with Screener provider FCF) */
    net_capex_fcf: number | null;
    /** Provider-reported Free Cash Flow directly from source table */
    reported_provider_fcf: number | null;
    /** False for banks/NBFCs & mutual funds where industrial FCF is financially incompatible */
    fcf_applicable: boolean;
  };
};

export type QuarterlySnapshot = {
  period_label: string;
  sales: number | null;
  yoy_sales_growth_pct: number | null;
  operating_profit: number | null;
  opm_pct: number | null;
  net_profit: number | null;
  eps: number | null;
};

export type QualitativeDocumentLink = {
  label: string;
  url: string;
};

export type QualitativeResearchPackage = {
  pros: string[];
  cons: string[];
  recent_announcements: QualitativeDocumentLink[];
  annual_reports: QualitativeDocumentLink[];
  credit_ratings: QualitativeDocumentLink[];
  concalls_presentations: QualitativeDocumentLink[];
};

export type ShareholdingSnapshot = {
  period_label: string;
  promoters_pct: number | null;
  fii_pct: number | null;
  dii_pct: number | null;
  government_pct: number | null;
  public_pct: number | null;
  shareholders_count: number | null;
};

export type MutualFundMetrics = {
  scheme_code: string;
  scheme_name: string;
  fund_house: string;
  scheme_category: string;
  scheme_type: string;
  isin_growth: string | null;
  latest_nav: number | null;
  latest_nav_date: string | null;
  oldest_nav_date: string | null;
  nav_observations: number;
  cagr_1y_pct: number | null;
  cagr_3y_pct: number | null;
  cagr_5y_pct: number | null;
  cagr_10y_pct: number | null;
  annualized_volatility_pct: number | null;
  max_drawdown_pct: number | null;
  sharpe_proxy: number | null;
};

export type LiveFinancialBundle = {
  ok: boolean;
  provider_id: "screener_in" | "mfapi_amfi" | "sec_edgar" | "yahoo_finance_v8" | "unavailable";
  provider_name: string;
  source_url: string | null;
  retrieved_at: string;
  latency_ms: number;
  http_status: number;
  cache_hit: boolean;
  identity: {
    symbol: string;
    canonical_symbol: string;
    company_name: string;
    exchange: string;
    sector: string | null;
    industry: string | null;
    about: string | null;
    asset_class: ResearchInstrumentClass;
    currency: string;
    reporting_basis: ReportingBasis;
    unit_scale: "INR_CRORES" | "USD" | "INR_PER_UNIT";
    isin: string | null;
  };
  market: {
    current_price: number | null;
    market_cap_cr: number | null;
    market_cap_canonical: number | null;
    week_52_high: number | null;
    week_52_low: number | null;
    pe_ratio: number | null;
    book_value_per_share: number | null;
    dividend_yield_pct: number | null;
    roce_pct: number | null;
    roe_pct: number | null;
    face_value: number | null;
    outstanding_shares_cr: number | null;
    /** Absolute diluted/common share count (used for US equities in USD scale) */
    diluted_shares: number | null;
    dividend_per_share: number | null;
    as_of: string | null;
  };
  periods: FinancialStatementPeriod[];
  quarterly_results: QuarterlySnapshot[];
  qualitative_research: QualitativeResearchPackage;
  efficiency_ratios: EfficiencyRatioSnapshot[];
  schedule_breakdown: CostAndDebtScheduleBreakdown | null;
  peer_comparison: PeerComparisonPackage;
  document_analysis: DocumentAnalysisBundle | null;
  india_api: IndiaApiEnrichment | null;
  historical_market?: HistoricalMarketBundle | null;
  field_provider_routing?: FieldLevelProviderRoutingReport | null;
  shareholding: ShareholdingSnapshot[];
  compounded_metrics: {
    sales_growth_3y_pct: number | null;
    sales_growth_5y_pct: number | null;
    sales_growth_10y_pct: number | null;
    profit_growth_3y_pct: number | null;
    profit_growth_5y_pct: number | null;
    profit_growth_10y_pct: number | null;
    roe_3y_pct: number | null;
    roe_5y_pct: number | null;
    roe_10y_pct: number | null;
  };
  mutual_fund: MutualFundMetrics | null;
  provider_notes: string[];
  limitations: string[];
  error: string | null;
};

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const SEC_USER_AGENT = "DSP-AI-Indicator-Research/2.0 (research-audit@dsp-indicator.local)";

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_BUNDLE_CACHE = 120;
const bundleCache = new Map<string, { expiresAt: number; data: LiveFinancialBundle }>();
const inflightRequests = new Map<string, Promise<LiveFinancialBundle>>();

const KNOWN_US_TICKERS = new Set([
  "AAPL",
  "MSFT",
  "GOOGL",
  "GOOG",
  "AMZN",
  "META",
  "NVDA",
  "TSLA",
  "BRK.B",
  "JPM",
  "V",
  "JNJ",
  "WMT",
  "PG",
]);

const KNOWN_MF_ALIASES: Record<string, string> = {
  "120716": "120716",
  "MF:120716": "120716",
  "UTI-NIFTY50": "120716",
  "NIFTY50-MF": "120716",
  "NIFTY50": "120716",
  "NIFTY50INDEX": "120716",
  "UTINIFTY50": "120716",
  "119063": "119063",
  "HDFC-NIFTY50": "119063",
  "120684": "120684",
  "122639": "122639",
  "100055": "100055",
  "GILT-FUND": "100055",
};

const KNOWN_INDIAN_ETFS: Record<string, { name: string; benchmark: string; category: string }> = {
  NIFTYBEES: { name: "Nippon India ETF Nifty 50 BeES", benchmark: "NIFTY 50 (^NSEI)", category: "Indian Large-Cap Equity ETF" },
  GOLDBEES: { name: "Nippon India ETF Gold BeES", benchmark: "NIFTY 50 (^NSEI)", category: "Indian Gold Commodity ETF" },
  BANKBEES: { name: "Nippon India ETF Nifty Bank BeES", benchmark: "NIFTY 50 (^NSEI)", category: "Indian Banking Sector ETF" },
  JUNIORBEES: { name: "Nippon India ETF Nifty Next 50 Junior BeES", benchmark: "NIFTY 50 (^NSEI)", category: "Indian Next-50 Equity ETF" },
  ITBEES: { name: "Nippon India ETF Nifty IT", benchmark: "NIFTY 50 (^NSEI)", category: "Indian IT Sector ETF" },
  LIQUIDBEES: { name: "Nippon India ETF Nifty 1D Rate Liquid BeES", benchmark: "NIFTY 50 (^NSEI)", category: "Indian Liquid / Money Market ETF" },
  CPSEETF: { name: "CPSE Exchange Traded Fund", benchmark: "NIFTY 50 (^NSEI)", category: "Indian PSU Thematic ETF" },
};

const KNOWN_REIT_INVIT_SYMBOLS = new Set([
  "PGINVIT",
  "MINDSPACE",
  "EMBASSY",
  "BIRET",
  "INDIGRID",
  "NXST",
]);

export function sanitizeSymbolInput(raw: string): string {
  const cleaned = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\.(NS|BO)$/i, "")
    .replace(/[^A-Z0-9._:-]/g, "");
  return cleaned.slice(0, 32);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&#8217;|&rsquo;/gi, "'")
    .replace(/&#x2F;/gi, "/")
    .replace(/&#8377;/gi, "₹")
    .replace(/&ldquo;|&rdquo;/gi, '"');
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

export function parseNumericCell(raw: string | undefined | null): number | null {
  if (raw == null) return null;
  const cleaned = decodeHtmlEntities(String(raw))
    .replace(/[₹$,%\s]/g, "")
    .replace(/Cr\.?/gi, "")
    .replace(/,/g, "")
    .trim();
  if (!cleaned || cleaned === "-" || cleaned === "—" || cleaned.toLowerCase() === "n/a") {
    return null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseFiscalYear(label: string): {
  period_type: "annual" | "ttm" | "quarterly";
  fiscal_year: number | null;
  period_end: string;
} {
  const trimmed = label.trim();
  if (/^ttm$/i.test(trimmed)) {
    return { period_type: "ttm", fiscal_year: null, period_end: "TTM" };
  }
  const m = trimmed.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i);
  if (m) {
    const monthMap: Record<string, string> = {
      jan: "01-31",
      feb: "02-28",
      mar: "03-31",
      apr: "04-30",
      may: "05-31",
      jun: "06-30",
      jul: "07-31",
      aug: "08-31",
      sep: "09-30",
      oct: "10-31",
      nov: "11-30",
      dec: "12-31",
    };
    const mon = m[1]!.toLowerCase();
    const yr = Number(m[2]);
    return {
      period_type: mon === "mar" || mon === "dec" ? "annual" : "quarterly",
      fiscal_year: yr,
      period_end: `${yr}-${monthMap[mon] ?? "03-31"}`,
    };
  }
  const yrOnly = trimmed.match(/(\d{4})/);
  return {
    period_type: "annual",
    fiscal_year: yrOnly ? Number(yrOnly[1]) : null,
    period_end: trimmed,
  };
}

function extractSectionHtml(html: string, sectionId: string): string | null {
  const re = new RegExp(`<section[^>]*id=["']${sectionId}["'][^>]*>([\\s\\S]*?)<\\/section>`, "i");
  const match = html.match(re);
  return match ? match[1] ?? null : null;
}

function parseHtmlTable(sectionHtml: string | null): {
  columns: string[];
  rows: Record<string, string[]>;
} {
  if (!sectionHtml) return { columns: [], rows: {} };
  const tableMatch = sectionHtml.match(/<table[^>]*class="[^"]*data-table[^"]*"[^>]*>([\s\S]*?)<\/table>/i)
    ?? sectionHtml.match(/<table[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return { columns: [], rows: {} };
  const table = tableMatch[1] ?? "";

  const theadMatch = table.match(/<thead[^>]*>([\s\S]*?)<\/thead>/i);
  const columns: string[] = [];
  if (theadMatch) {
    const thMatches = theadMatch[1]!.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi);
    let idx = 0;
    for (const th of thMatches) {
      if (idx > 0) {
        columns.push(stripTags(th[1] ?? ""));
      }
      idx++;
    }
  }

  const rows: Record<string, string[]> = {};
  const trMatches = table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const tr of trMatches) {
    const cells: string[] = [];
    for (const td of tr[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)) {
      cells.push(stripTags(td[1] ?? ""));
    }
    if (cells.length >= 2) {
      const label = cells[0]!.replace(/\s*\+\s*$/, "").trim();
      if (label) {
        rows[label.toLowerCase()] = cells.slice(1);
      }
    }
  }
  return { columns, rows };
}

function getRowValue(
  rows: Record<string, string[]>,
  candidateKeys: string[],
  colIdx: number,
): number | null {
  for (const key of candidateKeys) {
    const lower = key.toLowerCase();
    const direct = rows[lower];
    if (direct && colIdx >= 0 && colIdx < direct.length) {
      const parsed = parseNumericCell(direct[colIdx]);
      if (parsed !== null) return parsed;
    }
    for (const [rowKey, values] of Object.entries(rows)) {
      if (rowKey.startsWith(lower) && colIdx >= 0 && colIdx < values.length) {
        const parsed = parseNumericCell(values[colIdx]);
        if (parsed !== null) return parsed;
      }
    }
  }
  return null;
}

function parseCompoundedRanges(plHtml: string | null): LiveFinancialBundle["compounded_metrics"] {
  const empty: LiveFinancialBundle["compounded_metrics"] = {
    sales_growth_3y_pct: null,
    sales_growth_5y_pct: null,
    sales_growth_10y_pct: null,
    profit_growth_3y_pct: null,
    profit_growth_5y_pct: null,
    profit_growth_10y_pct: null,
    roe_3y_pct: null,
    roe_5y_pct: null,
    roe_10y_pct: null,
  };
  if (!plHtml) return empty;

  const tables = [...plHtml.matchAll(/<table[^>]*class="[^"]*ranges-table[^"]*"[^>]*>([\s\S]*?)<\/table>/gi)];
  for (const t of tables) {
    const body = t[1] ?? "";
    const heading = stripTags((body.match(/<th[^>]*>([\s\S]*?)<\/th>/i)?.[1] ?? "")).toLowerCase();
    const values: Record<string, number | null> = {};
    for (const tr of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const tds = [...tr[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) =>
        stripTags(m[1] ?? ""),
      );
      if (tds.length >= 2) {
        values[tds[0]!.toLowerCase()] = parseNumericCell(tds[1]);
      }
    }
    if (heading.includes("sales growth")) {
      empty.sales_growth_10y_pct = values["10 years:"] ?? null;
      empty.sales_growth_5y_pct = values["5 years:"] ?? null;
      empty.sales_growth_3y_pct = values["3 years:"] ?? null;
    } else if (heading.includes("profit growth")) {
      empty.profit_growth_10y_pct = values["10 years:"] ?? null;
      empty.profit_growth_5y_pct = values["5 years:"] ?? null;
      empty.profit_growth_3y_pct = values["3 years:"] ?? null;
    } else if (heading.includes("return on equity")) {
      empty.roe_10y_pct = values["10 years:"] ?? null;
      empty.roe_5y_pct = values["5 years:"] ?? null;
      empty.roe_3y_pct = values["3 years:"] ?? null;
    }
  }
  return empty;
}

export type ScreenerScheduleMaps = {
  cashEquivalentsByPeriod?: Record<string, number | null>;
  capexByPeriod?: Record<string, number | null>;
  assetDisposalByPeriod?: Record<string, number | null>;
  materialCostPctByPeriod?: Record<string, number | null>;
  employeeCostPctByPeriod?: Record<string, number | null>;
  otherExpensesPctByPeriod?: Record<string, number | null>;
  longTermBorrowingsByPeriod?: Record<string, number | null>;
  shortTermBorrowingsByPeriod?: Record<string, number | null>;
  leaseLiabilitiesByPeriod?: Record<string, number | null>;
  otherBorrowingsByPeriod?: Record<string, number | null>;
  workingCapitalChangeByPeriod?: Record<string, number | null>;
  directTaxesByPeriod?: Record<string, number | null>;
  dividendsPaidByPeriod?: Record<string, number | null>;
};

const EMPTY_QUALITATIVE_RESEARCH: QualitativeResearchPackage = {
  pros: [],
  cons: [],
  recent_announcements: [],
  annual_reports: [],
  credit_ratings: [],
  concalls_presentations: [],
};

const EMPTY_PEER_COMPARISON: PeerComparisonPackage = {
  peer_group_name: null,
  kpi_columns: [],
  target_kpis: [],
  peers: [],
};

function parseScreenerQualitativeResearch(html: string): QualitativeResearchPackage {
  const analysisHtml = extractSectionHtml(html, "analysis") ?? "";
  const extractList = (className: string): string[] => {
    const match = analysisHtml.match(
      new RegExp(`<div[^>]*class=["'][^"']*${className}[^"']*["'][^>]*>([\\s\\S]*?)<\\/div>`, "i"),
    );
    if (!match?.[1]) return [];
    return [...match[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
      .map((m) => stripTags(m[1] ?? ""))
      .filter((t) => t.length > 0)
      .slice(0, 6);
  };

  const docHtml = extractSectionHtml(html, "documents") ?? "";
  const allLinks = [...docHtml.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({
      url: decodeHtmlEntities(m[1] ?? "").trim(),
      label: stripTags(m[2] ?? ""),
    }))
    .filter((l) => l.url.startsWith("http") && l.label.length > 0 && l.label.toLowerCase() !== "all");

  const annualReports: QualitativeDocumentLink[] = [];
  const creditRatings: QualitativeDocumentLink[] = [];
  const concallsPresentations: QualitativeDocumentLink[] = [];
  const recentAnnouncements: QualitativeDocumentLink[] = [];
  const seenUrls = new Set<string>();

  for (const item of allLinks) {
    if (seenUrls.has(item.url)) continue;
    seenUrls.add(item.url);
    const lower = item.label.toLowerCase();
    if (/annual report\s+\d{4}/i.test(item.label) || /financial year\s+\d{4}/i.test(item.label)) {
      if (annualReports.length < 5) annualReports.push(item);
    } else if (/rating update|icra|crisil|care|india ratings/i.test(lower)) {
      if (creditRatings.length < 4) creditRatings.push(item);
    } else if (/^(ppt|transcript|notes)$/i.test(lower) || /presentation|fact sheet|concall|transcript/i.test(lower)) {
      if (concallsPresentations.length < 6) concallsPresentations.push(item);
    } else if (item.label.length >= 16) {
      if (recentAnnouncements.length < 6) recentAnnouncements.push(item);
    }
  }

  return {
    pros: extractList("pros"),
    cons: extractList("cons"),
    recent_announcements: recentAnnouncements,
    annual_reports: annualReports,
    credit_ratings: creditRatings,
    concalls_presentations: concallsPresentations,
  };
}

function parseScreenerQuarterlyResults(html: string): QuarterlySnapshot[] {
  const qHtml = extractSectionHtml(html, "quarters");
  const qTable = parseHtmlTable(qHtml);
  const out: QuarterlySnapshot[] = [];
  for (let i = qTable.columns.length - 1; i >= 0 && out.length < 8; i--) {
    const label = qTable.columns[i]?.trim() ?? "";
    if (!label) continue;
    out.push({
      period_label: label,
      sales: getRowValue(qTable.rows, ["sales", "revenue"], i),
      yoy_sales_growth_pct: getRowValue(qTable.rows, ["yoy sales growth"], i),
      operating_profit: getRowValue(qTable.rows, ["operating profit", "financing profit"], i),
      opm_pct: getRowValue(qTable.rows, ["opm %", "financing margin %"], i),
      net_profit: getRowValue(qTable.rows, ["net profit"], i),
      eps: getRowValue(qTable.rows, ["eps in rs"], i),
    });
  }
  return out;
}

export function extractScreenerCompanyId(html: string): string | null {
  const m = html.match(/data-company-id=["'](\d+)["']/i);
  return m?.[1] ?? null;
}

/**
 * Parses Screener's `<section id="ratios">` table (Debtor Days, Inventory Days,
 * Days Payable, Cash Conversion Cycle, Working Capital Days, ROCE %).
 */
export function parseScreenerEfficiencyRatios(html: string): EfficiencyRatioSnapshot[] {
  const rHtml = extractSectionHtml(html, "ratios");
  const rTable = parseHtmlTable(rHtml);
  const out: EfficiencyRatioSnapshot[] = [];
  for (let i = rTable.columns.length - 1; i >= 0 && out.length < 6; i--) {
    const label = rTable.columns[i]?.trim() ?? "";
    if (!label) continue;
    const snap: EfficiencyRatioSnapshot = {
      period_label: label,
      debtor_days: getRowValue(rTable.rows, ["debtor days"], i),
      inventory_days: getRowValue(rTable.rows, ["inventory days"], i),
      days_payable: getRowValue(rTable.rows, ["days payable"], i),
      cash_conversion_cycle: getRowValue(rTable.rows, ["cash conversion cycle"], i),
      working_capital_days: getRowValue(rTable.rows, ["working capital days"], i),
      roce_pct: getRowValue(rTable.rows, ["roce %"], i),
    };
    if (
      snap.debtor_days !== null ||
      snap.inventory_days !== null ||
      snap.days_payable !== null ||
      snap.cash_conversion_cycle !== null ||
      snap.working_capital_days !== null ||
      snap.roce_pct !== null
    ) {
      out.push(snap);
    }
  }
  return out;
}

/**
 * Parses Screener's `<section id="peers">` rich peer comparison & sector-KPI matrix.
 * Extracts both the target company's primary-sourced sector KPIs (GNPA, CASA, CRAR,
 * Advances, AUM, Occupancy, WALE, DPU, Deal TCV, Attrition, Operational MW, etc.)
 * and peer rows with full financial multiples.
 */
export function parseScreenerPeersAndSectorKpis(
  html: string,
  companyId: string | null,
  targetCompanyName: string,
): PeerComparisonPackage {
  const peersHtml = extractSectionHtml(html, "peers");
  if (!peersHtml) return EMPTY_PEER_COMPARISON;
  const tableMatch = peersHtml.match(/<table[\s\S]*?<\/table>/i);
  if (!tableMatch) return EMPTY_PEER_COMPARISON;
  const tableHtml = tableMatch[0];

  const trs = [...tableHtml.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/gi)];
  if (trs.length < 2) return EMPTY_PEER_COMPARISON;

  // Parse header cells
  const headerThs = [...(trs[0]?.[2] ?? "").matchAll(/<th([^>]*)>([\s\S]*?)<\/th>/gi)].map(
    (m) => {
      const attrs = m[1] ?? "";
      const body = m[2] ?? "";
      // Remove tooltip span text so short column header stays clean
      const withoutTooltip = body.replace(
        /<span[^>]*class=["'][^"']*tooltip[^"']*["'][^>]*>[\s\S]*?<\/span>/gi,
        " ",
      );
      const shortLabel = stripTags(withoutTooltip)
        .replace(/^(?:Rs\.Cr\.|Rs\.|₹\s*crore|USD\s*billion|million\s*litres\s*p\.a\.|count|%|MW|MWh|Acres|ckm|MVA|years|₹\s*per\s*unit|customers)\s*/i, "")
        .trim();
      const tooltipMatch = body.match(
        /<span[^>]*class=["'][^"']*tooltip[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
      );
      const fullLabel = tooltipMatch ? stripTags(tooltipMatch[1] ?? "") : shortLabel;
      const isKeyInsight = /data-column-group=["']key-insights["']/i.test(attrs);
      return { shortLabel, fullLabel, isKeyInsight };
    },
  );

  if (headerThs.length < 3) return EMPTY_PEER_COMPARISON;
  const peerGroupName = headerThs[0]?.shortLabel || null;

  const kpiColumns: string[] = [];
  const targetKpis: SectorOperatingKpi[] = [];
  const peers: PeerComparisonRow[] = [];

  const targetLower = targetCompanyName.toLowerCase();

  for (const tr of trs.slice(1)) {
    const trAttrs = tr[1] ?? "";
    const trBody = tr[2] ?? "";
    const rowCompanyId = trAttrs.match(/data-row-company-id=["'](\d+)["']/i)?.[1] ?? null;
    const tds = [...trBody.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)];
    if (tds.length < 3) continue;

    // First cell: company name + optional positioning badge & note in tooltip
    const firstBody = tds[0]?.[2] ?? "";
    const firstWithoutTooltip = firstBody.replace(
      /<span[^>]*class=["'][^"']*has-tooltip[^"']*["'][^>]*>[\s\S]*?<\/span>\s*<\/span>/gi,
      " ",
    );
    const nameLinkMatch = firstBody.match(/<a[^>]*>([\s\S]*?)<\/a>/i);
    const companyName = stripTags(
      nameLinkMatch ? (nameLinkMatch[1] ?? "") : firstWithoutTooltip.split("<span class=\"has-tooltip")[0] ?? firstWithoutTooltip,
    ).trim();
    if (!companyName || /^median:/i.test(companyName)) continue;

    const tagMatch = firstBody.match(
      /<span[^>]*class=["'][^"']*font-weight-500[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    );
    const noteMatch = firstBody.match(
      /<span[^>]*class=["'][^"']*ink-700[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    );
    const positioningTag = tagMatch ? stripTags(tagMatch[1] ?? "") : null;
    const positioningNote = noteMatch ? stripTags(noteMatch[1] ?? "") : null;

    const isTarget =
      (companyId !== null && rowCompanyId === companyId) ||
      companyName.toLowerCase() === targetLower ||
      (targetLower.length >= 6 &&
        companyName.toLowerCase().length >= 6 &&
        (targetLower.startsWith(companyName.toLowerCase().slice(0, 8)) ||
          companyName.toLowerCase().startsWith(targetLower.slice(0, 8))));

    const sectorKpisMap: Record<string, string> = {};
    let cmp: number | null = null;
    let pe: number | null = null;
    let marketCapCr: number | null = null;
    let divYieldPct: number | null = null;
    let npQtrCr: number | null = null;
    let qtrProfitVarPct: number | null = null;
    let salesQtrCr: number | null = null;
    let qtrSalesVarPct: number | null = null;
    let rocePct: number | null = null;

    for (let c = 1; c < tds.length && c < headerThs.length; c++) {
      const tdAttrs = tds[c]?.[1] ?? "";
      const tdBody = tds[c]?.[2] ?? "";
      const colMeta = headerThs[c]!;
      const isKpiCell =
        colMeta.isKeyInsight || /data-column-group=["']key-insights["']/i.test(tdAttrs);

      if (isKpiCell) {
        const firstSpan = tdBody.match(/<span[^>]*class=["'][^"']*inline-flex[^"']*["'][^>]*>\s*<span>([\s\S]*?)<\/span>/i);
        const valueText = firstSpan
          ? stripTags(firstSpan[1] ?? "")
          : stripTags(tdBody.split("<span class=\"has-tooltip")[0] ?? tdBody);
        const labelPeriodMatch = tdBody.match(
          /<span[^>]*class=["'][^"']*font-weight-500[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
        );
        const rawLabelPeriod = labelPeriodMatch ? stripTags(labelPeriodMatch[1] ?? "") : colMeta.fullLabel;
        const [fullLabelPart, periodPart] = rawLabelPeriod.split("·").map((s) => s.trim());
        const srcHrefMatch = tdBody.match(/<a[^>]*href=["'](https?:\/\/[^"']+)["']/i);
        const sourceUrl = srcHrefMatch ? decodeHtmlEntities(srcHrefMatch[1] ?? "") : null;

        const shortCol = colMeta.shortLabel || fullLabelPart || `KPI ${c}`;
        if (!kpiColumns.includes(shortCol)) kpiColumns.push(shortCol);
        if (valueText && valueText !== "—" && valueText !== "-") {
          sectorKpisMap[shortCol] = valueText;
          if (isTarget) {
            targetKpis.push({
              short_label: shortCol,
              full_label: fullLabelPart || shortCol,
              value_text: valueText,
              numeric_value: parseNumericCell(valueText),
              period_label: periodPart || null,
              source_url: sourceUrl,
            });
          }
        }
      } else {
        const val = parseNumericCell(stripTags(tdBody));
        const hLower = `${colMeta.shortLabel} ${colMeta.fullLabel}`.toLowerCase();
        if (hLower.includes("cmp") || hLower.includes("current price")) cmp = val;
        else if (hLower.includes("p/e") || hLower.includes("price to earning")) pe = val;
        else if (hLower.includes("mar cap") || hLower.includes("market cap")) marketCapCr = val;
        else if (hLower.includes("div yld") || hLower.includes("dividend yield")) divYieldPct = val;
        else if (hLower.includes("np qtr") || hLower.includes("net profit latest")) npQtrCr = val;
        else if (hLower.includes("qtr profit var") || hLower.includes("quarterly profit")) qtrProfitVarPct = val;
        else if (hLower.includes("sales qtr") || hLower.includes("sales latest")) salesQtrCr = val;
        else if (hLower.includes("qtr sales var") || hLower.includes("quarterly sales")) qtrSalesVarPct = val;
        else if (hLower.includes("roce")) rocePct = val;
      }
    }

    if (peers.length < 8) {
      peers.push({
        company_name: companyName,
        is_target: isTarget,
        positioning_tag: positioningTag,
        positioning_note: positioningNote,
        cmp,
        pe,
        market_cap_cr: marketCapCr,
        div_yield_pct: divYieldPct,
        np_qtr_cr: npQtrCr,
        qtr_profit_var_pct: qtrProfitVarPct,
        sales_qtr_cr: salesQtrCr,
        qtr_sales_var_pct: qtrSalesVarPct,
        roce_pct: rocePct,
        sector_kpis: sectorKpisMap,
      });
    }
  }

  return {
    peer_group_name: peerGroupName,
    kpi_columns: kpiColumns,
    target_kpis: targetKpis,
    peers,
  };
}

export function parseScreenerScheduleSeries(
  rawJson: unknown,
  candidateKeys: string[],
): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!rawJson || typeof rawJson !== "object") return out;
  const obj = rawJson as Record<string, unknown>;
  for (const key of candidateKeys) {
    const lowerTarget = key.toLowerCase();
    const matchedKey = Object.keys(obj).find(
      (k) => k.toLowerCase() === lowerTarget || k.toLowerCase().includes(lowerTarget),
    );
    if (!matchedKey) continue;
    const series = obj[matchedKey];
    if (!series || typeof series !== "object") continue;
    for (const [periodLabel, rawVal] of Object.entries(series as Record<string, unknown>)) {
      out[periodLabel.trim()] = parseNumericCell(String(rawVal ?? ""));
    }
    if (Object.keys(out).length > 0) return out;
  }
  return out;
}

/**
 * Pure parser for Screener.in HTML pages. Exported for deterministic unit testing.
 */
export function parseScreenerHtml(options: {
  symbol: string;
  html: string;
  sourceUrl: string;
  basis: "consolidated" | "standalone";
  latencyMs: number;
  httpStatus: number;
  schedules?: ScreenerScheduleMaps;
}): LiveFinancialBundle {
  const { symbol, html, sourceUrl, basis, latencyMs, httpStatus, schedules } = options;
  const retrievedAt = new Date().toISOString();

  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const companyName = h1Match ? stripTags(h1Match[1] ?? "") : symbol;

  const aboutMatch = html.match(/<div[^>]*class="[^"]*about[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const about = aboutMatch ? stripTags(aboutMatch[1] ?? "").slice(0, 480) : null;

  const peersHtml = extractSectionHtml(html, "peers");
  const sectorLinks = peersHtml
    ? [...peersHtml.matchAll(/<a[^>]*href="\/market\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)]
        .map((m) => stripTags(m[1] ?? ""))
        .filter(Boolean)
    : [];
  const sector = sectorLinks[0] ?? null;
  const industry = sectorLinks[1] ?? sectorLinks[0] ?? null;

  // Top ratios — capture full <li> body so multi-span High / Low extracts both numbers
  const topRatios: Record<string, string> = {};
  const topRatioNumbers: Record<string, number[]> = {};
  for (const li of html.matchAll(/<li[^>]*class="[^"]*flex flex-space-between[^"]*"[^>]*>([\s\S]*?)<\/li>/gi)) {
    const liBody = li[1] ?? "";
    const nameMatch = liBody.match(/<span[^>]*class="[^"]*name[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    if (!nameMatch) continue;
    const key = stripTags(nameMatch[1] ?? "").toLowerCase();
    const nums = [...liBody.matchAll(/<span[^>]*class="[^"]*number[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)]
      .map((m) => parseNumericCell(stripTags(m[1] ?? "")))
      .filter((v): v is number => v !== null);
    topRatios[key] = stripTags(liBody);
    topRatioNumbers[key] = nums;
  }

  const marketCapCr = topRatioNumbers["market cap"]?.[0] ?? null;
  const currentPrice = topRatioNumbers["current price"]?.[0] ?? null;
  const highLowNums = topRatioNumbers["high / low"] ?? [];
  const week52High = highLowNums[0] ?? null;
  const week52Low = highLowNums[1] ?? null;
  const peRatio = topRatioNumbers["stock p/e"]?.[0] ?? null;
  const bookValue = topRatioNumbers["book value"]?.[0] ?? null;
  const dividendYieldPct = topRatioNumbers["dividend yield"]?.[0] ?? null;
  const rocePct = topRatioNumbers["roce"]?.[0] ?? null;
  const roePct = topRatioNumbers["roe"]?.[0] ?? null;
  const faceValue = topRatioNumbers["face value"]?.[0] ?? null;

  const plHtml = extractSectionHtml(html, "profit-loss");
  const bsHtml = extractSectionHtml(html, "balance-sheet");
  const cfHtml = extractSectionHtml(html, "cash-flow");
  const shHtml = extractSectionHtml(html, "shareholding");

  const pl = parseHtmlTable(plHtml);
  const bs = parseHtmlTable(bsHtml);
  const cf = parseHtmlTable(cfHtml);
  const sh = parseHtmlTable(shHtml);

  // Align Balance Sheet and Cash Flow columns by exact period label
  const bsColIndex = new Map<string, number>();
  bs.columns.forEach((col, i) => bsColIndex.set(col.trim(), i));
  const cfColIndex = new Map<string, number>();
  cf.columns.forEach((col, i) => cfColIndex.set(col.trim(), i));

  const hasFinancingProfit =
    Boolean(pl.rows["financing profit"]) || Boolean(pl.rows["financing margin %"]);

  // Build chronologically ordered periods (most recent first for API consumers)
  const periods: FinancialStatementPeriod[] = [];
  for (let i = pl.columns.length - 1; i >= 0; i--) {
    const colLabel = pl.columns[i]!.trim();
    if (!colLabel) continue;
    const meta = parseFiscalYear(colLabel);
    // For TTM, use the latest available Balance Sheet column if present
    const bsIdx = bsColIndex.has(colLabel)
      ? bsColIndex.get(colLabel)!
      : meta.period_type === "ttm" && bs.columns.length > 0
        ? bs.columns.length - 1
        : -1;
    const bsColLabel = bsIdx >= 0 ? bs.columns[bsIdx]?.trim() ?? colLabel : colLabel;
    const cfIdx = cfColIndex.has(colLabel) ? cfColIndex.get(colLabel)! : -1;

    const eqCap = bsIdx >= 0 ? getRowValue(bs.rows, ["equity capital"], bsIdx) : null;
    const reserves = bsIdx >= 0 ? getRowValue(bs.rows, ["reserves"], bsIdx) : null;
    const totalEquity =
      eqCap !== null && reserves !== null
        ? Number((eqCap + reserves).toFixed(2))
        : eqCap ?? reserves;

    const revenueVal = getRowValue(pl.rows, ["sales", "revenue"], i);
    const otherIncomeVal = getRowValue(pl.rows, ["other income"], i);
    const rawOpProfit = getRowValue(pl.rows, ["operating profit", "financing profit"], i);
    const rawOpMargin = getRowValue(pl.rows, ["opm %", "financing margin %"], i);
    // For Banks/NBFCs on Screener.in, "Financing Profit" excludes Other Income (fees/treasury),
    // which makes healthy banks appear to have negative operating profit. Pre-Depreciation Operating
    // Profit (PPOP proxy) = Financing Profit + Other Income when Other Income is reported.
    const operatingProfitVal =
      hasFinancingProfit && rawOpProfit !== null && otherIncomeVal !== null
        ? Number((rawOpProfit + otherIncomeVal).toFixed(2))
        : rawOpProfit;
    const operatingMarginVal =
      hasFinancingProfit &&
      operatingProfitVal !== null &&
      revenueVal !== null &&
      otherIncomeVal !== null &&
      revenueVal + otherIncomeVal > 0
        ? Number(((operatingProfitVal / (revenueVal + otherIncomeVal)) * 100).toFixed(2))
        : rawOpMargin;

    const ocf =
      cfIdx >= 0 ? getRowValue(cf.rows, ["cash from operating activity"], cfIdx) : null;
    const icf =
      cfIdx >= 0 ? getRowValue(cf.rows, ["cash from investing activity"], cfIdx) : null;
    const fcfDirect =
      cfIdx >= 0 ? getRowValue(cf.rows, ["free cash flow"], cfIdx) : null;

    const scheduleCapexRaw = schedules?.capexByPeriod?.[colLabel] ?? null;
    const scheduleDisposalRaw = schedules?.assetDisposalByPeriod?.[colLabel] ?? null;
    const grossCapexVal =
      scheduleCapexRaw !== null
        ? Number(Math.abs(scheduleCapexRaw).toFixed(2))
        : ocf !== null && fcfDirect !== null
          ? Number(Math.max(0, ocf - fcfDirect).toFixed(2))
          : null;
    const disposalProceedsVal =
      scheduleDisposalRaw !== null
        ? Number(Math.max(0, scheduleDisposalRaw).toFixed(2))
        : null;
    const netCapexVal =
      grossCapexVal !== null
        ? Number(Math.max(0, grossCapexVal - (disposalProceedsVal ?? 0)).toFixed(2))
        : null;
    const basicFcfVal =
      ocf !== null && grossCapexVal !== null
        ? Number((ocf - grossCapexVal).toFixed(2))
        : fcfDirect;
    const netCapexFcfVal =
      ocf !== null && netCapexVal !== null
        ? Number((ocf - netCapexVal).toFixed(2))
        : fcfDirect;

    // Screener's "Cash Equivalents" schedule aggregates strict Ind-AS 7 Cash & Cash Equivalents
    // plus Other Balances with Banks (short-term deposits / earmarked accounts). We classify it
    // transparently as cash_and_bank_balances and keep cash_and_cash_equivalents_strict null until
    // an official Ind-AS note breakdown is ingested.
    const cashAndBankVal =
      schedules?.cashEquivalentsByPeriod?.[bsColLabel] ??
      schedules?.cashEquivalentsByPeriod?.[colLabel] ??
      null;
    const investmentsVal =
      bsIdx >= 0 ? getRowValue(bs.rows, ["investments"], bsIdx) : null;

    periods.push({
      period_label: colLabel,
      period_type: meta.period_type,
      fiscal_year: meta.fiscal_year,
      period_start: null,
      period_end: meta.period_end,
      filing_date: null,
      accession_number: null,
      form_type: basis === "consolidated" ? "Consolidated Exchange Filing" : "Standalone Exchange Filing",
      balance_sheet_period_label: bsIdx >= 0 ? bsColLabel : null,
      reporting_currency: "INR",
      unit_scale: "INR_CRORES",
      restated: false,
      income_statement: {
        revenue: revenueVal,
        expenses: getRowValue(pl.rows, ["expenses"], i),
        operating_profit: operatingProfitVal,
        operating_margin_pct: operatingMarginVal,
        other_income: otherIncomeVal,
        interest_expense: getRowValue(pl.rows, ["interest"], i),
        depreciation: getRowValue(pl.rows, ["depreciation"], i),
        profit_before_tax: getRowValue(pl.rows, ["profit before tax"], i),
        tax_rate_pct: getRowValue(pl.rows, ["tax %"], i),
        net_income: getRowValue(pl.rows, ["net profit"], i),
        eps: getRowValue(pl.rows, ["eps in rs"], i),
        dividend_payout_pct: getRowValue(pl.rows, ["dividend payout %"], i),
      },
      balance_sheet: {
        equity_capital: eqCap,
        reserves,
        total_equity: totalEquity,
        deposits: bsIdx >= 0 ? getRowValue(bs.rows, ["deposits"], bsIdx) : null,
        total_debt: bsIdx >= 0 ? getRowValue(bs.rows, ["borrowings", "borrowing"], bsIdx) : null,
        other_liabilities:
          bsIdx >= 0 ? getRowValue(bs.rows, ["other liabilities"], bsIdx) : null,
        total_liabilities:
          bsIdx >= 0 ? getRowValue(bs.rows, ["total liabilities"], bsIdx) : null,
        fixed_assets: bsIdx >= 0 ? getRowValue(bs.rows, ["fixed assets"], bsIdx) : null,
        cwip: bsIdx >= 0 ? getRowValue(bs.rows, ["cwip"], bsIdx) : null,
        investments: investmentsVal,
        other_assets: bsIdx >= 0 ? getRowValue(bs.rows, ["other assets"], bsIdx) : null,
        total_assets: bsIdx >= 0 ? getRowValue(bs.rows, ["total assets"], bsIdx) : null,
        cash_and_equivalents: cashAndBankVal,
        cash_and_cash_equivalents_strict: null,
        other_bank_balances: null,
        cash_and_bank_balances: cashAndBankVal,
        liquid_investments: investmentsVal,
        cash_classification_basis:
          cashAndBankVal !== null ? "cash_and_bank_balances_combined" : "unavailable",
      },
      cash_flow: {
        operating_cash_flow: ocf,
        investing_cash_flow: icf,
        financing_cash_flow:
          cfIdx >= 0 ? getRowValue(cf.rows, ["cash from financing activity"], cfIdx) : null,
        net_cash_flow: cfIdx >= 0 ? getRowValue(cf.rows, ["net cash flow"], cfIdx) : null,
        capital_expenditures: grossCapexVal,
        gross_capex: grossCapexVal,
        asset_disposal_proceeds: disposalProceedsVal,
        net_capex: netCapexVal,
        free_cash_flow: basicFcfVal,
        basic_fcf: basicFcfVal,
        net_capex_fcf: netCapexFcfVal,
        reported_provider_fcf: fcfDirect,
        fcf_applicable: !hasFinancingProfit,
      },
    });
  }

  const shareholding: ShareholdingSnapshot[] = [];
  for (let i = sh.columns.length - 1; i >= 0; i--) {
    const colLabel = sh.columns[i]!.trim();
    if (!colLabel) continue;
    shareholding.push({
      period_label: colLabel,
      promoters_pct: getRowValue(sh.rows, ["promoters"], i),
      fii_pct: getRowValue(sh.rows, ["fiis"], i),
      dii_pct: getRowValue(sh.rows, ["diis"], i),
      government_pct: getRowValue(sh.rows, ["government"], i),
      public_pct: getRowValue(sh.rows, ["public"], i),
      shareholders_count: getRowValue(sh.rows, ["no. of shareholders"], i),
    });
  }

  let assetClass: ResearchInstrumentClass = classifyInstrumentClass({
    symbol,
    companyName,
    sector: [sector, industry].filter(Boolean).join(" "),
  });
  if (KNOWN_REIT_INVIT_SYMBOLS.has(symbol)) {
    assetClass = "reit_invit";
  } else if (hasFinancingProfit && assetClass === "equity") {
    assetClass = "bank_nbfc";
  }

  const outstandingSharesCr =
    marketCapCr !== null && currentPrice !== null && currentPrice > 0
      ? Number((marketCapCr / currentPrice).toFixed(2))
      : null;
  const dividendPerShare =
    currentPrice !== null && dividendYieldPct !== null && dividendYieldPct > 0
      ? Number(((currentPrice * dividendYieldPct) / 100).toFixed(2))
      : null;

  const limitations: string[] = [];
  if (shareholding.length === 0) {
    limitations.push(
      `Shareholding pattern table was not reported on ${sourceUrl} (common for REITs/InvITs or trust structures).`,
    );
  }
  if (periods.length === 0) {
    limitations.push(`No multi-year P&L periods were extracted from ${sourceUrl}.`);
  }

  if (assetClass === "bank_nbfc") {
    for (const p of periods) {
      p.cash_flow.fcf_applicable = false;
    }
  }

  const quarterlyResults = parseScreenerQuarterlyResults(html);
  const qualitativeResearch = parseScreenerQualitativeResearch(html);
  const efficiencyRatios = parseScreenerEfficiencyRatios(html);
  const companyId = extractScreenerCompanyId(html);
  const peerComparison = parseScreenerPeersAndSectorKpis(html, companyId, companyName);

  // Latest annual FY label for schedule breakdown alignment
  const latestAnnualLabel =
    periods.find((p) => p.period_type === "annual")?.period_label ??
    periods[0]?.period_label ??
    null;
  const pickSched = (map?: Record<string, number | null>): number | null => {
    if (!map) return null;
    if (latestAnnualLabel && map[latestAnnualLabel] !== undefined && map[latestAnnualLabel] !== null) {
      return map[latestAnnualLabel]!;
    }
    const keys = Object.keys(map).reverse();
    for (const k of keys) {
      if (map[k] !== null && map[k] !== undefined) return map[k]!;
    }
    return null;
  };
  const scheduleBreakdown: CostAndDebtScheduleBreakdown | null = schedules
    ? {
        period_label: latestAnnualLabel,
        material_cost_pct: pickSched(schedules.materialCostPctByPeriod),
        employee_cost_pct: pickSched(schedules.employeeCostPctByPeriod),
        other_expenses_pct: pickSched(schedules.otherExpensesPctByPeriod),
        long_term_borrowings: pickSched(schedules.longTermBorrowingsByPeriod),
        short_term_borrowings: pickSched(schedules.shortTermBorrowingsByPeriod),
        lease_liabilities: pickSched(schedules.leaseLiabilitiesByPeriod),
        other_borrowings: pickSched(schedules.otherBorrowingsByPeriod),
        working_capital_cash_change: pickSched(schedules.workingCapitalChangeByPeriod),
        direct_taxes_paid: pickSched(schedules.directTaxesByPeriod),
        dividends_paid: pickSched(schedules.dividendsPaidByPeriod),
      }
    : null;

  return {
    ok: periods.length > 0 || currentPrice !== null,
    provider_id: "screener_in",
    provider_name: "Screener.in (Exchange Audited Filings)",
    source_url: sourceUrl,
    retrieved_at: retrievedAt,
    latency_ms: latencyMs,
    http_status: httpStatus,
    cache_hit: false,
    identity: {
      symbol,
      canonical_symbol: symbol,
      company_name: companyName,
      exchange: "NSE/BSE",
      sector,
      industry,
      about,
      asset_class: assetClass,
      currency: "INR",
      reporting_basis: basis,
      unit_scale: "INR_CRORES",
      isin: null,
    },
    market: {
      current_price: currentPrice,
      market_cap_cr: marketCapCr,
      market_cap_canonical:
        marketCapCr !== null ? Math.round(marketCapCr * 1e7) : null,
      week_52_high: week52High,
      week_52_low: week52Low,
      pe_ratio: peRatio,
      book_value_per_share: bookValue,
      dividend_yield_pct: dividendYieldPct,
      roce_pct: rocePct,
      roe_pct: roePct,
      face_value: faceValue,
      outstanding_shares_cr: outstandingSharesCr,
      diluted_shares:
        outstandingSharesCr !== null ? Math.round(outstandingSharesCr * 1e7) : null,
      dividend_per_share: dividendPerShare,
      as_of: retrievedAt,
    },
    periods,
    quarterly_results: quarterlyResults,
    qualitative_research: qualitativeResearch,
    efficiency_ratios: efficiencyRatios,
    schedule_breakdown: scheduleBreakdown,
    peer_comparison: peerComparison,
    document_analysis: null,
    india_api: null,
    shareholding,
    compounded_metrics: parseCompoundedRanges(plHtml),
    mutual_fund: null,
    provider_notes: [
      `Live audited ${basis} statements extracted from ${sourceUrl} (Currency: INR, Statement Scale: INR Crores).`,
      "Screener.in 'Cash Equivalents' schedule reports combined Cash & Bank Balances (Cash and cash equivalents + Other balances with banks). Strict Ind-AS 7 Cash & Cash Equivalents requires standalone annual report note decomposition.",
      ...(peerComparison.target_kpis.length > 0
        ? [`Extracted ${peerComparison.target_kpis.length} primary-sourced sector operating KPI(s) and ${peerComparison.peers.length} peer comparison rows.`]
        : []),
    ],
    limitations,
    error: null,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(
  url: string,
  headers: Record<string, string>,
  maxRetries = 2,
): Promise<{ status: number; text: string; latencyMs: number }> {
  let attempt = 0;
  while (true) {
    const t0 = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(url, {
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      const text = await res.text();
      const latencyMs = Date.now() - t0;
      if (res.status === 429 && attempt < maxRetries) {
        attempt++;
        const retryAfterHeader = Number(res.headers.get("retry-after"));
        const waitMs =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.min(retryAfterHeader * 1000, 4000)
            : 1200 * attempt;
        await sleep(waitMs);
        continue;
      }
      return { status: res.status, text, latencyMs };
    } finally {
      clearTimeout(timeout);
    }
  }
}

async function fetchScreenerSchedules(
  companyId: string | null,
  basis: "consolidated" | "standalone",
): Promise<ScreenerScheduleMaps> {
  if (!companyId) return {};
  const suffix = basis === "consolidated" ? "&consolidated=" : "";
  const headers = {
    "User-Agent": USER_AGENT,
    Accept: "application/json",
    "X-Requested-With": "XMLHttpRequest",
  };
  const cid = encodeURIComponent(companyId);
  const [otherAssetsRes, investingRes, expensesRes, borrowingsRes, operatingRes, financingRes] =
    await Promise.allSettled([
      fetchWithRetry(
        `https://www.screener.in/api/company/${cid}/schedules/?parent=Other+Assets&section=balance-sheet${suffix}`,
        headers,
        1,
      ),
      fetchWithRetry(
        `https://www.screener.in/api/company/${cid}/schedules/?parent=Cash+from+Investing+Activity&section=cash-flow${suffix}`,
        headers,
        1,
      ),
      fetchWithRetry(
        `https://www.screener.in/api/company/${cid}/schedules/?parent=Expenses&section=profit-loss${suffix}`,
        headers,
        1,
      ),
      fetchWithRetry(
        `https://www.screener.in/api/company/${cid}/schedules/?parent=Borrowings&section=balance-sheet${suffix}`,
        headers,
        1,
      ),
      fetchWithRetry(
        `https://www.screener.in/api/company/${cid}/schedules/?parent=Cash+from+Operating+Activity&section=cash-flow${suffix}`,
        headers,
        1,
      ),
      fetchWithRetry(
        `https://www.screener.in/api/company/${cid}/schedules/?parent=Cash+from+Financing+Activity&section=cash-flow${suffix}`,
        headers,
        1,
      ),
    ]);

  const parseJsonSafe = (
    res: PromiseSettledResult<{ status: number; text: string; latencyMs: number }>,
  ): unknown => {
    if (res.status !== "fulfilled" || res.value.status !== 200) return null;
    try {
      return JSON.parse(res.value.text);
    } catch {
      return null;
    }
  };

  const otherAssetsJson = parseJsonSafe(otherAssetsRes);
  const investingJson = parseJsonSafe(investingRes);
  const expensesJson = parseJsonSafe(expensesRes);
  const borrowingsJson = parseJsonSafe(borrowingsRes);
  const operatingJson = parseJsonSafe(operatingRes);
  const financingJson = parseJsonSafe(financingRes);

  return {
    cashEquivalentsByPeriod: parseScreenerScheduleSeries(otherAssetsJson, [
      "Cash Equivalents",
      "Cash n Bank",
      "Cash and Cash Equivalents",
    ]),
    capexByPeriod: parseScreenerScheduleSeries(investingJson, [
      "Fixed assets purchased",
      "Capital expenditure",
    ]),
    assetDisposalByPeriod: parseScreenerScheduleSeries(investingJson, [
      "Fixed assets sold",
      "Sale of fixed assets",
    ]),
    materialCostPctByPeriod: parseScreenerScheduleSeries(expensesJson, ["Material Cost %"]),
    employeeCostPctByPeriod: parseScreenerScheduleSeries(expensesJson, ["Employee Cost %"]),
    otherExpensesPctByPeriod: parseScreenerScheduleSeries(expensesJson, ["Other Expenses %"]),
    longTermBorrowingsByPeriod: parseScreenerScheduleSeries(borrowingsJson, [
      "Long term Borrowings",
    ]),
    shortTermBorrowingsByPeriod: parseScreenerScheduleSeries(borrowingsJson, [
      "Short term Borrowings",
    ]),
    leaseLiabilitiesByPeriod: parseScreenerScheduleSeries(borrowingsJson, ["Lease Liabilities"]),
    otherBorrowingsByPeriod: parseScreenerScheduleSeries(borrowingsJson, ["Other Borrowings"]),
    workingCapitalChangeByPeriod: parseScreenerScheduleSeries(operatingJson, [
      "Working capital changes",
    ]),
    directTaxesByPeriod: parseScreenerScheduleSeries(operatingJson, ["Direct taxes"]),
    dividendsPaidByPeriod: parseScreenerScheduleSeries(financingJson, ["Dividends paid"]),
  };
}

async function enrichScreenerBundleWithDocsAndIndiaApi(
  parsed: LiveFinancialBundle,
  bypassCache = false,
): Promise<LiveFinancialBundle> {
  const candidateUrls: Array<{ label: string; url: string; priority?: number }> = [];
  // Highest priority: primary document URLs explicitly cited on Screener's sector KPI cells
  for (const kpi of parsed.peer_comparison.target_kpis) {
    if (kpi.source_url) {
      candidateUrls.push({
        label: `${kpi.full_label} (${kpi.period_label ?? "Primary Filing"})`,
        url: kpi.source_url,
        priority: 30,
      });
    }
  }
  for (const cr of parsed.qualitative_research.credit_ratings) {
    candidateUrls.push({ label: cr.label, url: cr.url, priority: 26 });
  }
  // A12 & A13: Screener Concalls & Presentations (Transcripts & Investor Presentation PPTs)
  for (const cc of parsed.qualitative_research.concalls_presentations.slice(0, 6)) {
    const lower = cc.label.toLowerCase();
    const enrichedLabel =
      lower === "ppt"
        ? `${parsed.identity.symbol} Investor Presentation (PPT)`
        : lower === "transcript"
          ? `${parsed.identity.symbol} Earnings Call Transcript`
          : cc.label;
    candidateUrls.push({
      label: enrichedLabel,
      url: cc.url,
      priority: lower.includes("transcript") ? 24 : lower.includes("ppt") ? 22 : 16,
    });
  }
  // A11: Annual Reports (latest audited annual report PDF)
  for (const ar of parsed.qualitative_research.annual_reports.slice(0, 2)) {
    candidateUrls.push({ label: ar.label, url: ar.url, priority: 20 });
  }
  for (const ann of parsed.qualitative_research.recent_announcements.slice(0, 3)) {
    candidateUrls.push({ label: ann.label, url: ann.url, priority: 8 });
  }

  const indiaApiEligible = isIndiaApiEligibleSecurity({
    exchange: parsed.identity.exchange,
    assetClass: parsed.identity.asset_class,
    currency: parsed.identity.currency,
  });

  const [docAnalysis, indiaApi, historicalMarket] = await Promise.all([
    retrieveAndAnalyzePrimaryDocuments({
      companyName: parsed.identity.company_name,
      symbol: parsed.identity.symbol,
      candidateUrls,
    }),
    indiaApiEligible
      ? fetchIndiaApiEnrichment(parsed.identity.symbol, parsed.identity.company_name, {
          bypassCache,
        })
      : Promise.resolve(null),
    fetchHistoricalMarketRiskBundle({
      symbol: parsed.identity.symbol,
      exchange: parsed.identity.exchange,
      currency: parsed.identity.currency,
      bypassCache,
    }),
  ]);

  const fieldRouting = buildFieldLevelProviderRouting({
    exchange: parsed.identity.exchange,
    assetClass: parsed.identity.asset_class,
    indiaApi,
    hasScreenerStatements: parsed.periods.length > 0,
    hasScreenerQuarters: parsed.quarterly_results.length > 0,
    hasScreenerShareholding: parsed.shareholding.length > 0,
    hasScreenerPeers: parsed.peer_comparison.peers.length > 0,
    hasExchangeAnnouncements:
      parsed.qualitative_research.recent_announcements.length > 0 ||
      parsed.qualitative_research.annual_reports.length > 0,
    hasHistoricalPrices: historicalMarket.ok,
    historicalSource: historicalMarket.ok ? historicalMarket.provider_id : null,
    hasSecEdgar: false,
    hasMfapi: false,
  });

  const iaSnap = indiaApi?.ok ? indiaApi.financial_snapshot ?? null : null;

  const enriched: LiveFinancialBundle = {
    ...parsed,
    document_analysis: docAnalysis,
    india_api: indiaApi,
    historical_market: historicalMarket,
    field_provider_routing: fieldRouting,
    market: {
      ...parsed.market,
      current_price:
        indiaApi?.nse_price ??
        indiaApi?.bse_price ??
        parsed.market.current_price ??
        historicalMarket.risk_metrics?.latest_close ??
        null,
      week_52_high:
        indiaApi?.week_52_high ??
        parsed.market.week_52_high ??
        historicalMarket.risk_metrics?.high_52w ??
        null,
      week_52_low:
        indiaApi?.week_52_low ??
        parsed.market.week_52_low ??
        historicalMarket.risk_metrics?.low_52w ??
        null,
      pe_ratio: parsed.market.pe_ratio ?? iaSnap?.pe_ratio ?? null,
      dividend_yield_pct: parsed.market.dividend_yield_pct ?? iaSnap?.dividend_yield_pct ?? null,
      roce_pct: parsed.market.roce_pct ?? iaSnap?.roce_pct ?? null,
      roe_pct: parsed.market.roe_pct ?? iaSnap?.roe_pct ?? null,
    },
    provider_notes: [
      ...parsed.provider_notes,
      ...(docAnalysis.documents_analyzed > 0
        ? [
            `Primary document analysis retrieved ${docAnalysis.documents_analyzed} live filing/rationale document(s) (${docAnalysis.pdf_documents_analyzed} PDF, ${docAnalysis.html_documents_analyzed} HTML)${docAnalysis.primary_credit_rating ? ` (Rating: ${docAnalysis.primary_credit_rating})` : ""}.`,
          ]
        : []),
      ...(historicalMarket.ok ? [historicalMarket.note] : []),
      ...(indiaApi?.ok ? [indiaApi.note] : []),
    ],
  };

  return enriched;
}

async function fetchScreenerBundle(
  symbol: string,
  bypassCache = false,
): Promise<LiveFinancialBundle> {
  const consolidatedUrl = `https://www.screener.in/company/${encodeURIComponent(symbol)}/consolidated/`;
  const first = await fetchWithRetry(consolidatedUrl, {
    "User-Agent": USER_AGENT,
    Accept: "text/html,application/xhtml+xml",
  });

  if (first.status === 200) {
    const companyId = extractScreenerCompanyId(first.text);
    const schedules = await fetchScreenerSchedules(companyId, "consolidated");
    const parsed = parseScreenerHtml({
      symbol,
      html: first.text,
      sourceUrl: consolidatedUrl,
      basis: "consolidated",
      latencyMs: first.latencyMs,
      httpStatus: first.status,
      schedules,
    });
    if (parsed.periods.length > 0) {
      return enrichScreenerBundleWithDocsAndIndiaApi(parsed, bypassCache);
    }
  }

  const standaloneUrl = `https://www.screener.in/company/${encodeURIComponent(symbol)}/`;
  const second = await fetchWithRetry(standaloneUrl, {
    "User-Agent": USER_AGENT,
    Accept: "text/html,application/xhtml+xml",
  });
  if (second.status === 200) {
    const companyId = extractScreenerCompanyId(second.text);
    const schedules = await fetchScreenerSchedules(companyId, "standalone");
    const parsed = parseScreenerHtml({
      symbol,
      html: second.text,
      sourceUrl: standaloneUrl,
      basis: "standalone",
      latencyMs: second.latencyMs,
      httpStatus: second.status,
      schedules,
    });
    return enrichScreenerBundleWithDocsAndIndiaApi(parsed, bypassCache);
  }

  return buildUnavailableBundle(
    symbol,
    "NSE/BSE",
    "INR",
    `Screener.in returned HTTP ${second.status} (consolidated HTTP ${first.status}) for ${symbol}.`,
    second.status,
    second.latencyMs,
  );
}

/**
 * Pure mutual-fund NAV analytics calculator (CAGR, volatility, max drawdown, Sharpe proxy).
 */
export function computeMutualFundMetrics(options: {
  meta: {
    scheme_code?: string | number;
    scheme_name?: string;
    fund_house?: string;
    scheme_category?: string;
    scheme_type?: string;
    isin_growth?: string | null;
  };
  data: Array<{ date: string; nav: string }>;
}): MutualFundMetrics {
  const parsed = options.data
    .map((row) => {
      const [dd, mm, yyyy] = String(row.date).split("-");
      const iso = yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : null;
      const nav = Number(row.nav);
      const ts = iso ? Date.parse(iso) : NaN;
      return iso && Number.isFinite(nav) && nav > 0 && Number.isFinite(ts)
        ? { date: iso, nav, ts }
        : null;
    })
    .filter((x): x is { date: string; nav: number; ts: number } => x !== null)
    .sort((a, b) => b.ts - a.ts); // newest first

  const latest = parsed[0] ?? null;
  const oldest = parsed[parsed.length - 1] ?? null;

  const findNavYearsAgo = (years: number): { nav: number; actualYears: number } | null => {
    if (!latest) return null;
    const targetTs = latest.ts - years * 365.25 * 24 * 60 * 60 * 1000;
    let best: { date: string; nav: number; ts: number } | null = null;
    let bestDiff = Infinity;
    for (const row of parsed) {
      const diff = Math.abs(row.ts - targetTs);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = row;
      }
    }
    // Require match within 45 days of target horizon
    if (!best || bestDiff > 45 * 24 * 60 * 60 * 1000) return null;
    const actualYears = (latest.ts - best.ts) / (365.25 * 24 * 60 * 60 * 1000);
    if (actualYears < years * 0.85) return null;
    return { nav: best.nav, actualYears };
  };

  const cagr = (years: number): number | null => {
    if (!latest) return null;
    const prior = findNavYearsAgo(years);
    if (!prior || prior.nav <= 0) return null;
    return Number(((Math.pow(latest.nav / prior.nav, 1 / prior.actualYears) - 1) * 100).toFixed(2));
  };

  // Compute annualized volatility and max drawdown over last 3 years (~750 trading days)
  const chronological = [...parsed].reverse();
  const recent3y = chronological.slice(-750);
  const dailyReturns: number[] = [];
  for (let i = 1; i < recent3y.length; i++) {
    const prev = recent3y[i - 1]!.nav;
    const curr = recent3y[i]!.nav;
    if (prev > 0) dailyReturns.push((curr - prev) / prev);
  }
  let annualizedVolatility: number | null = null;
  if (dailyReturns.length >= 60) {
    const mean = dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length;
    const variance =
      dailyReturns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) /
      (dailyReturns.length - 1);
    annualizedVolatility = Number((Math.sqrt(variance * 252) * 100).toFixed(2));
  }

  let maxDrawdown: number | null = null;
  if (recent3y.length >= 2) {
    let peak = recent3y[0]!.nav;
    let worst = 0;
    for (const row of recent3y) {
      if (row.nav > peak) peak = row.nav;
      const dd = (row.nav - peak) / peak;
      if (dd < worst) worst = dd;
    }
    maxDrawdown = Number((worst * 100).toFixed(2));
  }

  const cagr3y = cagr(3);
  const sharpeProxy =
    cagr3y !== null && annualizedVolatility !== null && annualizedVolatility > 0
      ? Number(((cagr3y - 6.5) / annualizedVolatility).toFixed(2))
      : null;

  return {
    scheme_code: String(options.meta.scheme_code ?? ""),
    scheme_name: options.meta.scheme_name ?? "Indian Mutual Fund Scheme",
    fund_house: options.meta.fund_house ?? "AMFI Registered AMC",
    scheme_category: options.meta.scheme_category ?? "Mutual Fund",
    scheme_type: options.meta.scheme_type ?? "Open Ended",
    isin_growth: options.meta.isin_growth ?? null,
    latest_nav: latest?.nav ?? null,
    latest_nav_date: latest?.date ?? null,
    oldest_nav_date: oldest?.date ?? null,
    nav_observations: parsed.length,
    cagr_1y_pct: cagr(1),
    cagr_3y_pct: cagr3y,
    cagr_5y_pct: cagr(5),
    cagr_10y_pct: cagr(10),
    annualized_volatility_pct: annualizedVolatility,
    max_drawdown_pct: maxDrawdown,
    sharpe_proxy: sharpeProxy,
  };
}

async function fetchMutualFundBundle(
  rawSymbol: string,
  schemeCode: string,
): Promise<LiveFinancialBundle> {
  const url = `https://api.mfapi.in/mf/${encodeURIComponent(schemeCode)}`;
  const retrievedAt = new Date().toISOString();
  const res = await fetchWithRetry(url, { "User-Agent": USER_AGENT, Accept: "application/json" });
  if (res.status !== 200) {
    return buildUnavailableBundle(
      rawSymbol,
      "AMFI",
      "INR",
      `MFapi.in returned HTTP ${res.status} for scheme ${schemeCode}.`,
      res.status,
      res.latencyMs,
    );
  }
  const json = JSON.parse(res.text) as {
    meta?: {
      scheme_code?: string | number;
      scheme_name?: string;
      fund_house?: string;
      scheme_category?: string;
      scheme_type?: string;
      isin_growth?: string | null;
    };
    data?: Array<{ date: string; nav: string }>;
  };

  if (!json.meta || !Array.isArray(json.data) || json.data.length === 0) {
    return buildUnavailableBundle(
      rawSymbol,
      "AMFI",
      "INR",
      `MFapi.in returned an empty NAV history for scheme ${schemeCode}.`,
      res.status,
      res.latencyMs,
    );
  }

  const mf = computeMutualFundMetrics({ meta: json.meta, data: json.data });
  return {
    ok: mf.latest_nav !== null,
    provider_id: "mfapi_amfi",
    provider_name: "AMFI India / MFapi.in (Official Daily NAV Series)",
    source_url: url,
    retrieved_at: retrievedAt,
    latency_ms: res.latencyMs,
    http_status: res.status,
    cache_hit: false,
    identity: {
      symbol: rawSymbol,
      canonical_symbol: `AMFI:${mf.scheme_code}`,
      company_name: mf.scheme_name,
      exchange: "AMFI",
      sector: mf.scheme_category,
      industry: mf.fund_house,
      about: `${mf.scheme_name} managed by ${mf.fund_house} (${mf.scheme_type}, ${mf.scheme_category}).`,
      asset_class: "mutual_fund",
      currency: "INR",
      reporting_basis: "nav_series",
      unit_scale: "INR_PER_UNIT",
      isin: mf.isin_growth,
    },
    market: {
      current_price: mf.latest_nav,
      market_cap_cr: null,
      market_cap_canonical: null,
      week_52_high: null,
      week_52_low: null,
      pe_ratio: null,
      book_value_per_share: null,
      dividend_yield_pct: null,
      roce_pct: null,
      roe_pct: null,
      face_value: null,
      outstanding_shares_cr: null,
      diluted_shares: null,
      dividend_per_share: null,
      as_of: mf.latest_nav_date,
    },
    periods: [],
    quarterly_results: [],
    qualitative_research: EMPTY_QUALITATIVE_RESEARCH,
    efficiency_ratios: [],
    schedule_breakdown: null,
    peer_comparison: EMPTY_PEER_COMPARISON,
    document_analysis: null,
    india_api: null,
    shareholding: [],
    compounded_metrics: {
      sales_growth_3y_pct: null,
      sales_growth_5y_pct: null,
      sales_growth_10y_pct: null,
      profit_growth_3y_pct: null,
      profit_growth_5y_pct: null,
      profit_growth_10y_pct: null,
      roe_3y_pct: null,
      roe_5y_pct: null,
      roe_10y_pct: null,
    },
    mutual_fund: mf,
    provider_notes: [
      `Official AMFI NAV history (${mf.nav_observations} daily observations from ${mf.oldest_nav_date} to ${mf.latest_nav_date}) fetched from ${url}.`,
    ],
    limitations: [
      "TER (Total Expense Ratio), monthly portfolio holdings overlap, and fund-manager tenure are not published in AMFI NAV feeds and remain explicitly unavailable.",
    ],
    error: null,
  };
}

export type SecXbrlItem = {
  val: number;
  fy?: number;
  fp?: string;
  form?: string;
  start?: string;
  end?: string;
  filed?: string;
  accn?: string;
  frame?: string;
};

export type SecTaxonomyMap = Record<
  string,
  {
    units?: Record<string, SecXbrlItem[]>;
  }
>;

export type SecCompanyFactsJson = {
  entityName?: string;
  facts?: {
    "us-gaap"?: SecTaxonomyMap;
    dei?: SecTaxonomyMap;
  };
};

export type SecExtractedFact = {
  val: number;
  start: string | null;
  end: string;
  filed: string;
  accn: string | null;
  form: string;
  tag: string;
  restated: boolean;
};

function parseIsoDayMs(iso: string | undefined): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

function deriveFiscalYearFromPeriod(startIso: string | undefined, endIso: string): number {
  const endYear = Number(endIso.slice(0, 4));
  const endMonth = Number(endIso.slice(5, 7));
  const endDay = Number(endIso.slice(8, 10));
  // Retail 52/53-week fiscal years ending in the first week of January belong to the prior calendar year
  if (endMonth === 1 && endDay <= 7 && startIso && Number(startIso.slice(0, 4)) === endYear - 1) {
    return endYear - 1;
  }
  return endYear;
}

/**
 * Pure SEC EDGAR XBRL annual fact selector. Exported for deterministic regression testing.
 *
 * Critical historical integrity guarantees:
 * 1. NEVER infers the reporting fiscal year from `item.fy` (which is the filing's fiscal year
 *    and is shared across all 3 comparative years inside a single 10-K!). Always keys facts by
 *    their actual reporting period `end` date.
 * 2. Strictly separates `duration` facts (Income Statement / Cash Flow: requires `start` & `end`
 *    spanning 330..385 days) from `instant` facts (Balance Sheet: matched to annual fiscal year-end).
 * 3. When multiple 10-K filings report the same `end` date (comparative restatements), selects
 *    the latest `filed` date and sets `restated = true` if the reported value changed.
 */
export function extractSecAnnualFacts(
  taxonomy: SecTaxonomyMap,
  tags: string[],
  options: {
    kind: "duration" | "instant";
    unitKey?: string;
    anchorEndsByYear?: Map<number, string>;
  },
): Map<number, SecExtractedFact> {
  const unitKey = options.unitKey ?? "USD";
  const byReportingYear = new Map<
    number,
    SecExtractedFact & { seenValues: Set<number> }
  >();

  for (const tag of tags) {
    const items = taxonomy[tag]?.units?.[unitKey] ?? [];
    for (const item of items) {
      if (typeof item.val !== "number" || !Number.isFinite(item.val)) continue;
      if (!item.end) continue;
      const form = (item.form ?? "").toUpperCase();
      if (form !== "10-K" && form !== "10-K/A" && form !== "20-F") continue;

      const endMs = parseIsoDayMs(item.end);
      if (endMs === null) continue;

      let reportingYear: number;
      if (options.kind === "duration") {
        if (!item.start) continue;
        const startMs = parseIsoDayMs(item.start);
        if (startMs === null) continue;
        const spanDays = (endMs - startMs) / 86_400_000;
        // Reject quarterly (90d), semi-annual (180d), 9-month (270d), or multi-year spans
        if (spanDays < 330 || spanDays > 385) continue;
        reportingYear = deriveFiscalYearFromPeriod(item.start, item.end);
      } else {
        // Instant Balance Sheet fact: must NOT have a duration start date
        if (item.start) continue;
        if (options.anchorEndsByYear && options.anchorEndsByYear.size > 0) {
          let matchedYr: number | null = null;
          for (const [yr, anchorEnd] of options.anchorEndsByYear.entries()) {
            const anchorMs = parseIsoDayMs(anchorEnd);
            if (anchorMs !== null && Math.abs(endMs - anchorMs) <= 10 * 86_400_000) {
              matchedYr = yr;
              break;
            }
          }
          if (matchedYr === null) continue;
          reportingYear = matchedYr;
        } else {
          reportingYear = Number(item.end.slice(0, 4));
        }
      }

      const filed = item.filed ?? "";
      const existing = byReportingYear.get(reportingYear);
      if (!existing) {
        byReportingYear.set(reportingYear, {
          val: item.val,
          start: item.start ?? null,
          end: item.end,
          filed,
          accn: item.accn ?? null,
          form,
          tag,
          restated: false,
          seenValues: new Set([item.val]),
        });
      } else {
        existing.seenValues.add(item.val);
        // Prefer the latest filed 10-K/10-K-A for the same reporting period (captures comparative restatements)
        const isLaterFiling =
          filed > existing.filed ||
          (filed === existing.filed && form === "10-K/A" && existing.form !== "10-K/A");
        if (isLaterFiling) {
          const changedValue = existing.val !== item.val && existing.end === item.end;
          byReportingYear.set(reportingYear, {
            val: item.val,
            start: item.start ?? null,
            end: item.end,
            filed,
            accn: item.accn ?? null,
            form,
            tag,
            restated: existing.restated || changedValue,
            seenValues: existing.seenValues,
          });
        } else if (existing.val !== item.val && existing.end === item.end) {
          existing.restated = true;
        }
      }
    }
    if (byReportingYear.size >= 4) break;
  }

  const out = new Map<number, SecExtractedFact>();
  for (const [yr, rec] of byReportingYear.entries()) {
    out.set(yr, {
      val: rec.val,
      start: rec.start,
      end: rec.end,
      filed: rec.filed,
      accn: rec.accn,
      form: rec.form,
      tag: rec.tag,
      restated: rec.restated,
    });
  }
  return out;
}

let secTickersCache: Record<string, { cik: string; title: string }> | null = null;

async function fetchSecEdgarBundle(symbol: string): Promise<LiveFinancialBundle> {
  const retrievedAt = new Date().toISOString();
  const t0 = Date.now();
  try {
    if (!secTickersCache) {
      const mapRes = await fetchWithRetry("https://www.sec.gov/files/company_tickers.json", {
        "User-Agent": SEC_USER_AGENT,
        Accept: "application/json",
      });
      if (mapRes.status === 200) {
        const raw = JSON.parse(mapRes.text) as Record<
          string,
          { cik_str: number; ticker: string; title: string }
        >;
        secTickersCache = {};
        for (const entry of Object.values(raw)) {
          secTickersCache[entry.ticker.toUpperCase()] = {
            cik: String(entry.cik_str).padStart(10, "0"),
            title: entry.title,
          };
        }
      }
    }

    const match = secTickersCache?.[symbol.toUpperCase()];
    if (!match) {
      return buildUnavailableBundle(
        symbol,
        "NASDAQ/NYSE",
        "USD",
        `SEC EDGAR CIK mapping not found for ${symbol}.`,
        404,
        Date.now() - t0,
      );
    }

    const factsUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${match.cik}.json`;
    const factsRes = await fetchWithRetry(factsUrl, {
      "User-Agent": SEC_USER_AGENT,
      Accept: "application/json",
    });
    if (factsRes.status !== 200) {
      return buildUnavailableBundle(
        symbol,
        "NASDAQ/NYSE",
        "USD",
        `SEC EDGAR companyfacts returned HTTP ${factsRes.status}.`,
        factsRes.status,
        factsRes.latencyMs,
      );
    }

    const parsed = JSON.parse(factsRes.text) as SecCompanyFactsJson;
    const gaap = parsed.facts?.["us-gaap"] ?? {};
    const dei = parsed.facts?.["dei"] ?? {};

    const revMap = extractSecAnnualFacts(gaap, [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
    ], { kind: "duration", unitKey: "USD" });
    const opMap = extractSecAnnualFacts(gaap, ["OperatingIncomeLoss"], { kind: "duration", unitKey: "USD" });
    const niMap = extractSecAnnualFacts(gaap, ["NetIncomeLoss"], { kind: "duration", unitKey: "USD" });
    const epsMap = extractSecAnnualFacts(gaap, ["EarningsPerShareDiluted"], { kind: "duration", unitKey: "USD/shares" });
    const ocfMap = extractSecAnnualFacts(gaap, ["NetCashProvidedByUsedInOperatingActivities"], { kind: "duration", unitKey: "USD" });
    const capexMap = extractSecAnnualFacts(gaap, ["PaymentsToAcquirePropertyPlantAndEquipment"], { kind: "duration", unitKey: "USD" });
    const dilutedSharesMap = extractSecAnnualFacts(gaap, ["WeightedAverageNumberOfDilutedSharesOutstanding"], { kind: "duration", unitKey: "shares" });

    // Anchor instant Balance Sheet facts to actual annual reporting period end dates
    const anchorEndsByYear = new Map<number, string>();
    for (const [yr, fact] of revMap.entries()) anchorEndsByYear.set(yr, fact.end);
    for (const [yr, fact] of niMap.entries()) {
      if (!anchorEndsByYear.has(yr)) anchorEndsByYear.set(yr, fact.end);
    }

    const assetsMap = extractSecAnnualFacts(gaap, ["Assets"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const liabMap = extractSecAnnualFacts(gaap, ["Liabilities"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const eqMap = extractSecAnnualFacts(gaap, ["StockholdersEquity"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const ltDebtMap = extractSecAnnualFacts(gaap, ["LongTermDebtNoncurrent", "LongTermDebt"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const stDebtMap = extractSecAnnualFacts(gaap, ["LongTermDebtCurrent", "ShortTermBorrowings"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const cpDebtMap = extractSecAnnualFacts(gaap, ["CommercialPaper"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const cashMap = extractSecAnnualFacts(gaap, ["CashAndCashEquivalentsAtCarryingValue"], { kind: "instant", unitKey: "USD", anchorEndsByYear });
    const mktSecCurrentMap = extractSecAnnualFacts(gaap, ["MarketableSecuritiesCurrent", "ShortTermInvestments"], { kind: "instant", unitKey: "USD", anchorEndsByYear });

    const deiSharesItems = (dei["EntityCommonStockSharesOutstanding"]?.units?.["shares"] ?? [])
      .filter((x) => typeof x.val === "number" && x.val > 0 && Boolean(x.end))
      .sort((a, b) => (b.end ?? "").localeCompare(a.end ?? "") || (b.filed ?? "").localeCompare(a.filed ?? ""));
    const latestDeiShares = deiSharesItems[0]?.val ?? null;

    const years = [...new Set([...revMap.keys(), ...niMap.keys(), ...assetsMap.keys()])]
      .sort((a, b) => b - a)
      .slice(0, 8);

    const periods: FinancialStatementPeriod[] = years.map((yr) => {
      const revFact = revMap.get(yr);
      const niFact = niMap.get(yr);
      const rev = revFact?.val ?? null;
      const op = opMap.get(yr)?.val ?? null;
      const ocf = ocfMap.get(yr)?.val ?? null;
      const capexRaw = capexMap.get(yr)?.val ?? null;
      const grossCapex = capexRaw !== null ? Math.abs(capexRaw) : null;
      const basicFcf = ocf !== null && grossCapex !== null ? ocf - grossCapex : null;

      const ltDebt = ltDebtMap.get(yr)?.val ?? null;
      const stDebt = stDebtMap.get(yr)?.val ?? 0;
      const cpDebt = cpDebtMap.get(yr)?.val ?? 0;
      const totalDebt = ltDebt !== null ? ltDebt + stDebt + cpDebt : null;

      const strictCash = cashMap.get(yr)?.val ?? null;
      const liquidInv = mktSecCurrentMap.get(yr)?.val ?? null;

      const primaryFact = revFact ?? niFact ?? assetsMap.get(yr);
      const periodEnd = primaryFact?.end ?? `${yr}-12-31`;
      const periodStart = revFact?.start ?? niFact?.start ?? null;
      const filingDate = primaryFact?.filed ?? null;
      const accession = primaryFact?.accn ?? null;
      const restated = Boolean(revFact?.restated || niFact?.restated || eqMap.get(yr)?.restated);

      return {
        period_label: `FY ${yr}`,
        period_type: "annual",
        fiscal_year: yr,
        period_start: periodStart,
        period_end: periodEnd,
        filing_date: filingDate,
        accession_number: accession,
        form_type: "10-K",
        balance_sheet_period_label: `FY ${yr} (${periodEnd})`,
        reporting_currency: "USD",
        unit_scale: "USD",
        restated,
        income_statement: {
          revenue: rev,
          expenses: null,
          operating_profit: op,
          operating_margin_pct:
            rev && op !== null ? Number(((op / rev) * 100).toFixed(2)) : null,
          other_income: null,
          interest_expense: null,
          depreciation: null,
          profit_before_tax: null,
          tax_rate_pct: null,
          net_income: niFact?.val ?? null,
          eps: epsMap.get(yr)?.val ?? null,
          dividend_payout_pct: null,
        },
        balance_sheet: {
          equity_capital: null,
          reserves: null,
          total_equity: eqMap.get(yr)?.val ?? null,
          deposits: null,
          total_debt: totalDebt,
          other_liabilities: null,
          total_liabilities: liabMap.get(yr)?.val ?? null,
          fixed_assets: null,
          cwip: null,
          investments: liquidInv,
          other_assets: null,
          total_assets: assetsMap.get(yr)?.val ?? null,
          cash_and_equivalents: strictCash,
          cash_and_cash_equivalents_strict: strictCash,
          other_bank_balances: null,
          cash_and_bank_balances: strictCash,
          liquid_investments: liquidInv,
          cash_classification_basis:
            strictCash !== null ? "strict_cash_and_equivalents" : "unavailable",
        },
        cash_flow: {
          operating_cash_flow: ocf,
          investing_cash_flow: null,
          financing_cash_flow: null,
          net_cash_flow: null,
          capital_expenditures: grossCapex,
          gross_capex: grossCapex,
          asset_disposal_proceeds: null,
          net_capex: grossCapex,
          free_cash_flow: basicFcf,
          basic_fcf: basicFcf,
          net_capex_fcf: basicFcf,
          reported_provider_fcf: null,
          fcf_applicable: true,
        },
      };
    });

    // Optional live Yahoo Finance v8 spot quote enrichment for US equities
    let usPrice: number | null = null;
    let us52High: number | null = null;
    let us52Low: number | null = null;
    let usPriceNote: string | null = null;
    try {
      const yRes = await fetchWithRetry(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`,
        {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          Accept: "*/*",
        },
        1,
      );
      if (yRes.status === 200) {
        const yJson = JSON.parse(yRes.text) as {
          chart?: {
            result?: Array<{
              meta?: {
                regularMarketPrice?: number;
                fiftyTwoWeekHigh?: number;
                fiftyTwoWeekLow?: number;
              };
            }>;
          };
        };
        const meta = yJson.chart?.result?.[0]?.meta;
        if (typeof meta?.regularMarketPrice === "number" && Number.isFinite(meta.regularMarketPrice)) {
          usPrice = Number(meta.regularMarketPrice.toFixed(2));
          us52High =
            typeof meta.fiftyTwoWeekHigh === "number" && Number.isFinite(meta.fiftyTwoWeekHigh)
              ? Number(meta.fiftyTwoWeekHigh.toFixed(2))
              : null;
          us52Low =
            typeof meta.fiftyTwoWeekLow === "number" && Number.isFinite(meta.fiftyTwoWeekLow)
              ? Number(meta.fiftyTwoWeekLow.toFixed(2))
              : null;
          usPriceNote = `Live USD spot quote ($${usPrice}) enriched from Yahoo Finance v8 chart API.`;
        }
      }
    } catch {
      // Non-blocking — keep market price null if Yahoo is unreachable
    }

    const latestYear = years[0] ?? null;
    const latestDilutedShares =
      (latestYear !== null ? dilutedSharesMap.get(latestYear)?.val : null) ??
      latestDeiShares;
    const latestEps = periods[0]?.income_statement.eps ?? null;
    const latestEquity = periods[0]?.balance_sheet.total_equity ?? null;
    const computedPe =
      usPrice !== null && latestEps !== null && latestEps > 0
        ? Number((usPrice / latestEps).toFixed(2))
        : null;
    const computedMarketCapUsd =
      usPrice !== null && latestDilutedShares !== null && latestDilutedShares > 0
        ? Math.round(usPrice * latestDilutedShares)
        : null;
    const computedBvpsUsd =
      latestEquity !== null && latestDilutedShares !== null && latestDilutedShares > 0
        ? Number((latestEquity / latestDilutedShares).toFixed(2))
        : null;

    return {
      ok: periods.length > 0,
      provider_id: "sec_edgar",
      provider_name: "SEC EDGAR XBRL CompanyFacts (Audited 10-K)",
      source_url: factsUrl,
      retrieved_at: retrievedAt,
      latency_ms: factsRes.latencyMs,
      http_status: factsRes.status,
      cache_hit: false,
      identity: {
        symbol,
        canonical_symbol: symbol,
        company_name: parsed.entityName ?? match.title,
        exchange: "NASDAQ/NYSE",
        sector: null,
        industry: null,
        about: `US SEC-registered issuer (${match.title}, CIK ${match.cik}). Audited US-GAAP annual 10-K filings sourced directly from SEC EDGAR (latest fiscal year ended ${periods[0]?.period_end ?? "N/A"}).`,
        asset_class: classifyInstrumentClass({ symbol, companyName: match.title }),
        currency: "USD",
        reporting_basis: "consolidated",
        unit_scale: "USD",
        isin: null,
      },
      market: {
        current_price: usPrice,
        market_cap_cr: null,
        market_cap_canonical: computedMarketCapUsd,
        week_52_high: us52High,
        week_52_low: us52Low,
        pe_ratio: computedPe,
        book_value_per_share: computedBvpsUsd,
        dividend_yield_pct: null,
        roce_pct: null,
        roe_pct: null,
        face_value: null,
        outstanding_shares_cr: null,
        diluted_shares: latestDilutedShares,
        dividend_per_share: null,
        as_of: usPrice !== null ? retrievedAt : null,
      },
      periods,
      quarterly_results: [],
      qualitative_research: {
        ...EMPTY_QUALITATIVE_RESEARCH,
        annual_reports: periods.slice(0, 3).map((p) => ({
          label: `SEC Form 10-K ${p.period_label} (ended ${p.period_end}, filed ${p.filing_date ?? "N/A"})`,
          url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${match.cik}&type=10-K&dateb=&owner=include&count=10`,
        })),
      },
      efficiency_ratios: [],
      schedule_breakdown: null,
      peer_comparison: EMPTY_PEER_COMPARISON,
      document_analysis: null,
      india_api: null,
      historical_market: await fetchHistoricalMarketRiskBundle({
        symbol,
        exchange: "NASDAQ/NYSE",
        currency: "USD",
      }),
      field_provider_routing: buildFieldLevelProviderRouting({
        exchange: "NASDAQ/NYSE",
        assetClass: "equity",
        indiaApi: null,
        hasScreenerStatements: false,
        hasScreenerQuarters: false,
        hasScreenerShareholding: false,
        hasScreenerPeers: false,
        hasExchangeAnnouncements: false,
        hasHistoricalPrices: true,
        historicalSource: "yahoo_finance_v8",
        hasSecEdgar: periods.length > 0,
        hasMfapi: false,
      }),
      shareholding: [],
      compounded_metrics: {
        sales_growth_3y_pct: null,
        sales_growth_5y_pct: null,
        sales_growth_10y_pct: null,
        profit_growth_3y_pct: null,
        profit_growth_5y_pct: null,
        profit_growth_10y_pct: null,
        roe_3y_pct: null,
        roe_5y_pct: null,
        roe_10y_pct: null,
      },
      mutual_fund: null,
      provider_notes: [
        `Audited US-GAAP 10-K filings extracted directly from ${factsUrl} keyed by actual reporting period end date (Currency: USD).`,
        ...(usPriceNote ? [usPriceNote] : []),
      ],
      limitations: usPrice === null
        ? [
            "Live US market quote was unavailable during retrieval; market price and price-dependent valuation multiples remain explicitly unavailable rather than fabricated.",
          ]
        : [],
      error: null,
    };
  } catch (err) {
    return buildUnavailableBundle(
      symbol,
      "NASDAQ/NYSE",
      "USD",
      err instanceof Error ? err.message : "SEC EDGAR lookup failed.",
      0,
      Date.now() - t0,
    );
  }
}

async function fetchEtfMarketBundle(
  symbol: string,
  meta: { name: string; benchmark: string; category: string } | null,
): Promise<LiveFinancialBundle> {
  const t0 = Date.now();
  const hist = await fetchHistoricalMarketRiskBundle({
    symbol,
    exchange: "NSE",
    currency: "INR",
  });
  const latencyMs = Date.now() - t0;
  if (!hist.ok || !hist.risk_metrics) {
    return buildUnavailableBundle(
      symbol,
      "NSE",
      "INR",
      hist.note || `Live market history unavailable for ETF ${symbol}.`,
      404,
      latencyMs,
    );
  }
  const rm = hist.risk_metrics;
  const retrievedAt = new Date().toISOString();
  const fieldRouting = buildFieldLevelProviderRouting({
    exchange: "NSE",
    assetClass: "etf",
    indiaApi: null,
    hasScreenerStatements: false,
    hasScreenerQuarters: false,
    hasScreenerShareholding: false,
    hasScreenerPeers: false,
    hasExchangeAnnouncements: false,
    hasHistoricalPrices: true,
    historicalSource: hist.provider_id,
    hasSecEdgar: false,
    hasMfapi: false,
  });

  return {
    ok: true,
    provider_id: "yahoo_finance_v8",
    provider_name: "Yahoo Finance v8 Adjusted Market Data (Indian ETF)",
    source_url: hist.source_url,
    retrieved_at: retrievedAt,
    latency_ms: latencyMs,
    http_status: 200,
    cache_hit: hist.cache_hit,
    identity: {
      symbol,
      canonical_symbol: hist.resolved_symbol ?? `${symbol}.NS`,
      company_name: meta?.name ?? `${symbol} Exchange Traded Fund`,
      exchange: hist.exchange_name ?? "NSE",
      sector: "Exchange Traded Fund",
      industry: meta?.category ?? "Passive / Index ETF",
      about: `${meta?.name ?? symbol} (${meta?.category ?? "Exchange Traded Fund"}) tracked against ${rm.benchmark_name}. Live corporate-action-adjusted daily price history (${rm.observations} aligned sessions) used for tracking difference, tracking error, volatility, drawdown, and Sharpe analytics.`,
      asset_class: "etf",
      currency: rm.currency ?? "INR",
      reporting_basis: "nav_series",
      unit_scale: "INR_PER_UNIT",
      isin: null,
    },
    market: {
      current_price: rm.latest_close,
      market_cap_cr: null,
      market_cap_canonical: null,
      week_52_high: rm.high_52w,
      week_52_low: rm.low_52w,
      pe_ratio: null,
      book_value_per_share: null,
      dividend_yield_pct: null,
      roce_pct: null,
      roe_pct: null,
      face_value: null,
      outstanding_shares_cr: null,
      diluted_shares: null,
      dividend_per_share: null,
      as_of: rm.date_end ?? retrievedAt,
    },
    periods: [],
    quarterly_results: [],
    qualitative_research: EMPTY_QUALITATIVE_RESEARCH,
    efficiency_ratios: [],
    schedule_breakdown: null,
    peer_comparison: EMPTY_PEER_COMPARISON,
    document_analysis: null,
    india_api: null,
    historical_market: hist,
    field_provider_routing: fieldRouting,
    shareholding: [],
    compounded_metrics: {
      sales_growth_3y_pct: null,
      sales_growth_5y_pct: null,
      sales_growth_10y_pct: null,
      profit_growth_3y_pct: null,
      profit_growth_5y_pct: null,
      profit_growth_10y_pct: null,
      roe_3y_pct: null,
      roe_5y_pct: null,
      roe_10y_pct: null,
    },
    mutual_fund: null,
    provider_notes: [
      `Live NSE ETF historical market prices retrieved via ${hist.provider_id} (${rm.observations} aligned daily sessions vs ${rm.benchmark_name}).`,
      hist.note,
    ],
    limitations: [
      "ETF expense ratio, iNAV intraday spread, and constituent weightings require AMC factsheet or licensed ETF feed; market-return tracking difference and tracking error are computed from live adjusted NSE closes vs NIFTY 50.",
    ],
    error: null,
  };
}

function buildUnavailableBundle(
  symbol: string,
  exchange: string,
  currency: string,
  error: string,
  httpStatus: number,
  latencyMs: number,
): LiveFinancialBundle {
  return {
    ok: false,
    provider_id: "unavailable",
    provider_name: "Unavailable",
    source_url: null,
    retrieved_at: new Date().toISOString(),
    latency_ms: latencyMs,
    http_status: httpStatus,
    cache_hit: false,
    identity: {
      symbol,
      canonical_symbol: symbol,
      company_name: symbol,
      exchange,
      sector: null,
      industry: null,
      about: null,
      asset_class: classifyInstrumentClass({ symbol }),
      currency,
      reporting_basis: "unknown",
      unit_scale: currency === "USD" ? "USD" : "INR_CRORES",
      isin: null,
    },
    market: {
      current_price: null,
      market_cap_cr: null,
      market_cap_canonical: null,
      week_52_high: null,
      week_52_low: null,
      pe_ratio: null,
      book_value_per_share: null,
      dividend_yield_pct: null,
      roce_pct: null,
      roe_pct: null,
      face_value: null,
      outstanding_shares_cr: null,
      diluted_shares: null,
      dividend_per_share: null,
      as_of: null,
    },
    periods: [],
    quarterly_results: [],
    qualitative_research: EMPTY_QUALITATIVE_RESEARCH,
    efficiency_ratios: [],
    schedule_breakdown: null,
    peer_comparison: EMPTY_PEER_COMPARISON,
    document_analysis: null,
    india_api: null,
    shareholding: [],
    compounded_metrics: {
      sales_growth_3y_pct: null,
      sales_growth_5y_pct: null,
      sales_growth_10y_pct: null,
      profit_growth_3y_pct: null,
      profit_growth_5y_pct: null,
      profit_growth_10y_pct: null,
      roe_3y_pct: null,
      roe_5y_pct: null,
      roe_10y_pct: null,
    },
    mutual_fund: null,
    provider_notes: [],
    limitations: [error],
    error,
  };
}

/**
 * Resolve and fetch live verified financial data for Indian equities, Banks/NBFCs,
 * REITs/InvITs, Indian Mutual Funds (AMFI), and US equities (SEC EDGAR).
 */
export async function fetchLiveFinancialBundle(
  rawSymbol: string,
  options?: { exchange?: string | null; bypassCache?: boolean },
): Promise<LiveFinancialBundle> {
  const symbol = sanitizeSymbolInput(rawSymbol);
  if (!symbol) {
    return buildUnavailableBundle("", "UNKNOWN", "INR", "Symbol is required.", 400, 0);
  }

  const cacheKey = `${symbol}:${(options?.exchange ?? "").toUpperCase()}`;
  const now = Date.now();
  if (!options?.bypassCache) {
    const cached = bundleCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return { ...cached.data, cache_hit: true };
    }
    const pending = inflightRequests.get(cacheKey);
    if (pending) return pending;
  }

  const task = (async (): Promise<LiveFinancialBundle> => {
    try {
      let bundle: LiveFinancialBundle;
      const mfCode =
        KNOWN_MF_ALIASES[symbol] ??
        (/^\d{6}$/.test(symbol) ? symbol : null) ??
        (symbol.startsWith("MF:") && /^\d{6}$/.test(symbol.slice(3))
          ? symbol.slice(3)
          : null);

      const isExplicitUs =
        KNOWN_US_TICKERS.has(symbol) ||
        /^(NASDAQ|NYSE|AMEX)$/i.test(options?.exchange ?? "");

      const knownEtf = KNOWN_INDIAN_ETFS[symbol] ?? null;

      if (mfCode) {
        bundle = await fetchMutualFundBundle(symbol, mfCode);
      } else if (knownEtf) {
        bundle = await fetchEtfMarketBundle(symbol, knownEtf);
      } else if (isExplicitUs) {
        bundle = await fetchSecEdgarBundle(symbol);
      } else {
        bundle = await fetchScreenerBundle(symbol, Boolean(options?.bypassCache));
        if (!bundle.ok && bundle.http_status === 404) {
          // Try live Indian ETF/market chart first, then US SEC EDGAR
          const etfTry = await fetchEtfMarketBundle(symbol, null);
          if (etfTry.ok) {
            bundle = etfTry;
          } else {
            const secFallback = await fetchSecEdgarBundle(symbol);
            if (secFallback.ok) bundle = secFallback;
          }
        }
      }

      if (bundle.ok) {
        if (bundleCache.size >= MAX_BUNDLE_CACHE) {
          const oldestKey = bundleCache.keys().next().value;
          if (oldestKey) bundleCache.delete(oldestKey);
        }
        bundleCache.set(cacheKey, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          data: bundle,
        });
      }
      return bundle;
    } catch (err) {
      return buildUnavailableBundle(
        symbol,
        options?.exchange ?? "NSE/BSE",
        "INR",
        err instanceof Error ? err.message : "Live financial data retrieval failed.",
        0,
        0,
      );
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, task);
  return task;
}
