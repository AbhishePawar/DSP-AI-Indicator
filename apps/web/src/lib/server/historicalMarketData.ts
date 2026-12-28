/**
 * Server-only Authorized Historical Market Data & Statistical Risk Engine (Phase 12D.3).
 *
 * Provider Priority:
 * 1. For Indian securities (NSE/BSE): IndiaAPI `/historical_data` when `INDIANAPI_API_KEY`
 *    is configured on the server.
 * 2. Authorized public live market history fallback: Yahoo Finance Chart API v8
 *    (`query1.finance.yahoo.com/v8/finance/chart/...`), providing corporate-action-adjusted
 *    daily closes (`adjclose`), split/dividend events, exact currency metadata, and matched
 *    benchmark indices (`^NSEI` for NSE/BSE, `^GSPC` for US equities).
 *
 * Integrity & Security Guarantees:
 * - Strictly allowlists `query1.finance.yahoo.com` over HTTPS (SSRF-safe).
 * - Never fabricates prices, synthetic returns, or missing trading sessions.
 * - Aligns exact `YYYY-MM-DD` trading dates between security and benchmark, verifies
 *   currency consistency, and classifies OLS beta / risk metrics strictly as
 *   `verified` (>= 60 aligned daily returns), `provisional` (20..59), or `unavailable` (< 20).
 */

import { fetchIndiaApiHistoricalPrices } from "./indiaApiAdapter";
import {
  computeAlignedReturns,
  computeStatisticalOlsBeta,
  type DatedPricePoint,
  type StatisticalBetaResult,
} from "./valuationReconciliation";

export type HistoricalRiskMetrics = {
  classification: "verified" | "provisional" | "unavailable";
  observations: number;
  date_start: string | null;
  date_end: string | null;
  currency: string | null;
  benchmark_symbol: string;
  benchmark_name: string;
  benchmark_currency: string | null;
  currency_consistent: boolean;
  corporate_actions_adjusted: boolean;
  splits_count: number;
  dividends_count: number;
  annualized_return_pct: number | null;
  benchmark_annualized_return_pct: number | null;
  excess_return_pct: number | null;
  tracking_difference_pct: number | null;
  tracking_error_pct: number | null;
  annualized_volatility_pct: number | null;
  benchmark_volatility_pct: number | null;
  max_drawdown_pct: number | null;
  sharpe_ratio: number | null;
  downside_deviation_pct: number | null;
  latest_close: number | null;
  high_52w: number | null;
  low_52w: number | null;
  statistical_beta: StatisticalBetaResult;
  note: string;
};

export type HistoricalMarketBundle = {
  ok: boolean;
  provider_id: "indianapi_in" | "yahoo_finance_v8" | "unavailable";
  requested_symbol: string;
  resolved_symbol: string | null;
  instrument_type: string | null;
  exchange_name: string | null;
  currency: string | null;
  source_url: string | null;
  benchmark_source_url: string | null;
  latency_ms: number;
  cache_hit: boolean;
  stock_points_count: number;
  benchmark_points_count: number;
  risk_metrics: HistoricalRiskMetrics | null;
  note: string;
};

type YahooChartParseResult = {
  ok: boolean;
  symbol: string;
  currency: string | null;
  exchangeName: string | null;
  instrumentType: string | null;
  regularMarketPrice: number | null;
  high52w: number | null;
  low52w: number | null;
  adjusted: boolean;
  splitsCount: number;
  dividendsCount: number;
  points: DatedPricePoint[];
  sourceUrl: string;
  note: string;
};

const YAHOO_HOSTS = ["query2.finance.yahoo.com", "query1.finance.yahoo.com"] as const;
const FETCH_TIMEOUT_MS = 6_500;
const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE = 120;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const chartCache = new Map<string, { expiresAt: number; data: YahooChartParseResult }>();
const bundleCache = new Map<string, { expiresAt: number; data: HistoricalMarketBundle }>();

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function epochToIsoDate(epochSec: number, gmtOffsetSec: number): string {
  const shiftedMs = (epochSec + gmtOffsetSec) * 1000;
  const d = new Date(shiftedMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Pure parser for Yahoo Finance `/v8/finance/chart` JSON responses.
 * Uses corporate-action-adjusted closes (`adjclose`) when available and deduplicates by date.
 */
export function parseYahooChartResponse(
  rawJson: unknown,
  sourceUrl: string,
  requestedSymbol: string,
): YahooChartParseResult {
  const fail = (note: string): YahooChartParseResult => ({
    ok: false,
    symbol: requestedSymbol,
    currency: null,
    exchangeName: null,
    instrumentType: null,
    regularMarketPrice: null,
    high52w: null,
    low52w: null,
    adjusted: false,
    splitsCount: 0,
    dividendsCount: 0,
    points: [],
    sourceUrl,
    note,
  });

  if (!rawJson || typeof rawJson !== "object") {
    return fail("Empty or invalid Yahoo chart JSON.");
  }
  const chart = (rawJson as { chart?: { result?: Array<Record<string, unknown>>; error?: { description?: string } } })
    .chart;
  const result = chart?.result?.[0];
  if (!result) {
    return fail(chart?.error?.description ?? `No Yahoo chart result for ${requestedSymbol}.`);
  }

  const meta = (result.meta ?? {}) as Record<string, unknown>;
  const timestamps = Array.isArray(result.timestamp) ? (result.timestamp as number[]) : [];
  const indicators = (result.indicators ?? {}) as {
    quote?: Array<{ close?: Array<number | null> }>;
    adjclose?: Array<{ adjclose?: Array<number | null> }>;
  };
  const adjCloses = indicators.adjclose?.[0]?.adjclose ?? null;
  const rawCloses = indicators.quote?.[0]?.close ?? null;
  const useAdj = Array.isArray(adjCloses) && adjCloses.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0).length >= 20;
  const series = useAdj ? adjCloses! : rawCloses ?? [];
  const gmtOffset = typeof meta.gmtoffset === "number" && Number.isFinite(meta.gmtoffset) ? meta.gmtoffset : 0;

  const byDate = new Map<string, number>();
  for (let i = 0; i < Math.min(timestamps.length, series.length); i += 1) {
    const ts = timestamps[i];
    const price = series[i];
    if (typeof ts === "number" && Number.isFinite(ts) && typeof price === "number" && Number.isFinite(price) && price > 0) {
      byDate.set(epochToIsoDate(ts, gmtOffset), price);
    }
  }

  const points: DatedPricePoint[] = Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, close]) => ({ date, close }));

  const events = (result.events ?? {}) as { splits?: Record<string, unknown>; dividends?: Record<string, unknown> };
  const splitsCount = events.splits && typeof events.splits === "object" ? Object.keys(events.splits).length : 0;
  const dividendsCount = events.dividends && typeof events.dividends === "object" ? Object.keys(events.dividends).length : 0;

  const regPrice =
    typeof meta.regularMarketPrice === "number" && Number.isFinite(meta.regularMarketPrice)
      ? meta.regularMarketPrice
      : points.length > 0
        ? points[points.length - 1]!.close
        : null;

  return {
    ok: points.length >= 20,
    symbol: typeof meta.symbol === "string" ? meta.symbol : requestedSymbol,
    currency: typeof meta.currency === "string" ? meta.currency.toUpperCase() : null,
    exchangeName: typeof meta.fullExchangeName === "string" ? meta.fullExchangeName : typeof meta.exchangeName === "string" ? meta.exchangeName : null,
    instrumentType: typeof meta.instrumentType === "string" ? meta.instrumentType : null,
    regularMarketPrice: regPrice,
    high52w: typeof meta.fiftyTwoWeekHigh === "number" && Number.isFinite(meta.fiftyTwoWeekHigh) ? meta.fiftyTwoWeekHigh : null,
    low52w: typeof meta.fiftyTwoWeekLow === "number" && Number.isFinite(meta.fiftyTwoWeekLow) ? meta.fiftyTwoWeekLow : null,
    adjusted: useAdj,
    splitsCount,
    dividendsCount,
    points,
    sourceUrl,
    note:
      points.length >= 20
        ? `Retrieved ${points.length} ${useAdj ? "corporate-action-adjusted" : "unadjusted"} daily bars (${splitsCount} splits, ${dividendsCount} dividends).`
        : `Insufficient daily price bars returned (${points.length}).`,
  };
}

/**
 * Pure deterministic historical risk, return, drawdown, volatility, Sharpe, tracking difference,
 * and OLS statistical beta engine over aligned security & benchmark series.
 */
export function computeHistoricalRiskAnalytics(options: {
  stockSeries: DatedPricePoint[];
  benchmarkSeries: DatedPricePoint[];
  benchmarkSymbol: string;
  benchmarkName: string;
  stockCurrency: string | null;
  benchmarkCurrency: string | null;
  corporateActionsAdjusted: boolean;
  splitsCount?: number;
  dividendsCount?: number;
  riskFreeRateAnnualPct?: number;
  high52w?: number | null;
  low52w?: number | null;
}): HistoricalRiskMetrics {
  const {
    stockSeries,
    benchmarkSeries,
    benchmarkSymbol,
    benchmarkName,
    stockCurrency,
    benchmarkCurrency,
    corporateActionsAdjusted,
    splitsCount = 0,
    dividendsCount = 0,
    riskFreeRateAnnualPct = stockCurrency === "USD" ? 4.25 : 6.85,
    high52w = null,
    low52w = null,
  } = options;

  const aligned = computeAlignedReturns(stockSeries, benchmarkSeries);
  const beta = computeStatisticalOlsBeta({
    stockReturns: aligned.stockReturns,
    benchmarkReturns: aligned.benchmarkReturns,
    benchmarkName,
    frequency: "daily",
  });

  const n = aligned.stockReturns.length;
  const currencyConsistent =
    !stockCurrency || !benchmarkCurrency || stockCurrency.toUpperCase() === benchmarkCurrency.toUpperCase();

  const sortedStock = [...stockSeries]
    .filter((p) => Number.isFinite(p.close) && p.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latestClose = sortedStock.length > 0 ? round2(sortedStock[sortedStock.length - 1]!.close) : null;

  // Compute 52-week high/low from trailing ~252 trading sessions when not passed
  const lastYearSlice = sortedStock.slice(-252);
  const computedHigh52w =
    high52w ?? (lastYearSlice.length > 0 ? round2(Math.max(...lastYearSlice.map((p) => p.close))) : null);
  const computedLow52w =
    low52w ?? (lastYearSlice.length > 0 ? round2(Math.min(...lastYearSlice.map((p) => p.close))) : null);

  if (n < 20) {
    return {
      classification: "unavailable",
      observations: n,
      date_start: aligned.alignedDates[0] ?? null,
      date_end: aligned.alignedDates[aligned.alignedDates.length - 1] ?? null,
      currency: stockCurrency,
      benchmark_symbol: benchmarkSymbol,
      benchmark_name: benchmarkName,
      benchmark_currency: benchmarkCurrency,
      currency_consistent: currencyConsistent,
      corporate_actions_adjusted: corporateActionsAdjusted,
      splits_count: splitsCount,
      dividends_count: dividendsCount,
      annualized_return_pct: null,
      benchmark_annualized_return_pct: null,
      excess_return_pct: null,
      tracking_difference_pct: null,
      tracking_error_pct: null,
      annualized_volatility_pct: null,
      benchmark_volatility_pct: null,
      max_drawdown_pct: null,
      sharpe_ratio: null,
      downside_deviation_pct: null,
      latest_close: latestClose,
      high_52w: computedHigh52w,
      low_52w: computedLow52w,
      statistical_beta: beta,
      note: `Insufficient aligned daily observations (n=${n}; minimum 20 provisional / 60 verified required).`,
    };
  }

  // Geometric annualized return over aligned period (252 trading days/yr)
  const stockCum = aligned.stockReturns.reduce((acc, r) => acc * (1 + r), 1);
  const benchCum = aligned.benchmarkReturns.reduce((acc, r) => acc * (1 + r), 1);
  const years = n / 252;
  const annReturn = stockCum > 0 && years > 0 ? (Math.pow(stockCum, 1 / years) - 1) * 100 : null;
  const benchAnnReturn = benchCum > 0 && years > 0 ? (Math.pow(benchCum, 1 / years) - 1) * 100 : null;

  const meanStock = aligned.stockReturns.reduce((a, b) => a + b, 0) / n;
  const meanBench = aligned.benchmarkReturns.reduce((a, b) => a + b, 0) / n;
  const varStock = aligned.stockReturns.reduce((a, r) => a + (r - meanStock) ** 2, 0) / Math.max(1, n - 1);
  const varBench = aligned.benchmarkReturns.reduce((a, r) => a + (r - meanBench) ** 2, 0) / Math.max(1, n - 1);

  const annVolPct = Math.sqrt(varStock * 252) * 100;
  const benchVolPct = Math.sqrt(varBench * 252) * 100;

  // Tracking error & tracking difference (annualized)
  const diffs = aligned.stockReturns.map((r, i) => r - aligned.benchmarkReturns[i]!);
  const meanDiff = diffs.reduce((a, b) => a + b, 0) / n;
  const varDiff = diffs.reduce((a, d) => a + (d - meanDiff) ** 2, 0) / Math.max(1, n - 1);
  const trackingErrorPct = Math.sqrt(varDiff * 252) * 100;
  const trackingDifferencePct =
    annReturn !== null && benchAnnReturn !== null ? annReturn - benchAnnReturn : null;

  // Downside deviation (daily returns below 0)
  const negSqSum = aligned.stockReturns.reduce((acc, r) => acc + (r < 0 ? r * r : 0), 0);
  const downsideDevPct = Math.sqrt((negSqSum / n) * 252) * 100;

  // Max drawdown from cumulative wealth curve
  let peak = 1;
  let maxDd = 0;
  let wealth = 1;
  for (const r of aligned.stockReturns) {
    wealth *= 1 + r;
    if (wealth > peak) peak = wealth;
    const dd = (peak - wealth) / peak;
    if (dd > maxDd) maxDd = dd;
  }

  const sharpe =
    annReturn !== null && annVolPct > 0.01
      ? (annReturn - riskFreeRateAnnualPct) / annVolPct
      : null;

  const classification: HistoricalRiskMetrics["classification"] =
    !currencyConsistent ? "provisional" : n >= 60 ? "verified" : "provisional";

  return {
    classification,
    observations: n,
    date_start: aligned.alignedDates[0] ?? null,
    date_end: aligned.alignedDates[aligned.alignedDates.length - 1] ?? null,
    currency: stockCurrency,
    benchmark_symbol: benchmarkSymbol,
    benchmark_name: benchmarkName,
    benchmark_currency: benchmarkCurrency,
    currency_consistent: currencyConsistent,
    corporate_actions_adjusted: corporateActionsAdjusted,
    splits_count: splitsCount,
    dividends_count: dividendsCount,
    annualized_return_pct: annReturn !== null ? round2(annReturn) : null,
    benchmark_annualized_return_pct: benchAnnReturn !== null ? round2(benchAnnReturn) : null,
    excess_return_pct: trackingDifferencePct !== null ? round2(trackingDifferencePct) : null,
    tracking_difference_pct: trackingDifferencePct !== null ? round2(trackingDifferencePct) : null,
    tracking_error_pct: round2(trackingErrorPct),
    annualized_volatility_pct: round2(annVolPct),
    benchmark_volatility_pct: round2(benchVolPct),
    max_drawdown_pct: round2(maxDd * 100),
    sharpe_ratio: sharpe !== null ? round2(sharpe) : null,
    downside_deviation_pct: round2(downsideDevPct),
    latest_close: latestClose,
    high_52w: computedHigh52w,
    low_52w: computedLow52w,
    statistical_beta: beta,
    note: `${classification.toUpperCase()} (${n} aligned daily bars vs ${benchmarkName}, ${aligned.alignedDates[0]} to ${aligned.alignedDates[n - 1]}): raw β=${beta.raw_beta}, Blume β=${beta.blume_adjusted_beta}, R²=${beta.r_squared}, ann. vol=${round2(annVolPct)}%, max DD=-${round2(maxDd * 100)}%, Sharpe=${sharpe !== null ? round2(sharpe) : "N/A"}.`,
  };
}

async function fetchYahooChartSeries(
  yahooSymbol: string,
  range: "2y" | "3y" = "2y",
  bypassCache = false,
): Promise<YahooChartParseResult> {
  const cacheKey = `${yahooSymbol}:${range}`;
  const now = Date.now();
  if (!bypassCache) {
    const cached = chartCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
  }

  let lastStatus: number | null = null;
  let lastUrl = `https://${YAHOO_HOSTS[0]}/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=${range}&interval=1d&events=div%2Csplits`;

  for (const host of YAHOO_HOSTS) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=${range}&interval=1d&events=div%2Csplits`;
    lastUrl = url;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
        cache: "no-store",
        signal: controller.signal,
      });
      lastStatus = res.status;
      if (res.status === 200) {
        const raw = JSON.parse(await res.text());
        const parsed = parseYahooChartResponse(raw, url, yahooSymbol);
        if (parsed.ok) {
          if (chartCache.size >= MAX_CACHE) {
            const oldest = chartCache.keys().next().value;
            if (oldest) chartCache.delete(oldest);
          }
          chartCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: parsed });
        }
        return parsed;
      }
      if (res.status === 404) {
        break;
      }
    } catch {
      // Try next allowlisted host
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    symbol: yahooSymbol,
    currency: null,
    exchangeName: null,
    instrumentType: null,
    regularMarketPrice: null,
    high52w: null,
    low52w: null,
    adjusted: false,
    splitsCount: 0,
    dividendsCount: 0,
    points: [],
    sourceUrl: lastUrl,
    note: `Yahoo chart endpoint returned HTTP ${lastStatus ?? "timeout"} for ${yahooSymbol}.`,
  };
}

/**
 * Fetches live authorized historical price & benchmark series and computes full
 * statistical risk + OLS beta analytics (A06 Historical Market Data Collector).
 */
export async function fetchHistoricalMarketRiskBundle(options: {
  symbol: string;
  exchange: string;
  currency: string;
  bypassCache?: boolean;
}): Promise<HistoricalMarketBundle> {
  const { symbol, exchange, currency, bypassCache = false } = options;
  const cleanSym = symbol.trim().toUpperCase().replace(/[^A-Z0-9._^-]/g, "");
  const isUs = /^(NASDAQ|NYSE|AMEX|US)$/i.test(exchange) || currency.toUpperCase() === "USD";
  const cacheKey = `${cleanSym}:${isUs ? "US" : "IN"}`;
  const now = Date.now();
  if (!bypassCache) {
    const cached = bundleCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return { ...cached.data, cache_hit: true };
    }
  }

  const t0 = Date.now();
  const benchmarkSymbol = isUs ? "^GSPC" : "^NSEI";
  const benchmarkName = isUs ? "S&P 500 (^GSPC)" : "NIFTY 50 (^NSEI)";
  const rfPct = isUs ? 4.25 : 6.85;

  // Step 1: Fetch benchmark index history in parallel (reuse 15m benchmark cache to avoid upstream 429s)
  const benchmarkPromise = fetchYahooChartSeries(benchmarkSymbol, "2y", false);

  // Step 2: For Indian securities, prioritize IndiaAPI /historical_data when configured
  let providerUsed: HistoricalMarketBundle["provider_id"] = "unavailable";
  let stockPoints: DatedPricePoint[] = [];
  let stockCurrency: string | null = currency.toUpperCase();
  let resolvedSymbol: string | null = null;
  let instrumentType: string | null = null;
  let exchangeName: string | null = exchange;
  let sourceUrl: string | null = null;
  let corporateActionsAdjusted = false;
  let splitsCount = 0;
  let dividendsCount = 0;
  let high52w: number | null = null;
  let low52w: number | null = null;

  if (!isUs) {
    const iaHist = await fetchIndiaApiHistoricalPrices(cleanSym, "3yr", { bypassCache });
    if (iaHist.ok && iaHist.points.length >= 20) {
      providerUsed = "indianapi_in";
      stockPoints = iaHist.points;
      resolvedSymbol = cleanSym;
      sourceUrl = iaHist.source_url;
      corporateActionsAdjusted = true;
    }
  }

  // Step 3: Authorized Yahoo Finance v8 Chart fallback (or primary for US equities)
  if (stockPoints.length < 20) {
    const candidates = isUs
      ? [cleanSym]
      : cleanSym.endsWith(".NS") || cleanSym.endsWith(".BO")
        ? [cleanSym]
        : [`${cleanSym}.NS`, `${cleanSym}.BO`];

    for (const cand of candidates) {
      const yRes = await fetchYahooChartSeries(cand, "2y", bypassCache);
      if (yRes.ok && yRes.points.length >= 20) {
        providerUsed = "yahoo_finance_v8";
        stockPoints = yRes.points;
        stockCurrency = yRes.currency ?? stockCurrency;
        resolvedSymbol = yRes.symbol;
        instrumentType = yRes.instrumentType;
        exchangeName = yRes.exchangeName ?? exchangeName;
        sourceUrl = yRes.sourceUrl;
        corporateActionsAdjusted = yRes.adjusted;
        splitsCount = yRes.splitsCount;
        dividendsCount = yRes.dividendsCount;
        high52w = yRes.high52w;
        low52w = yRes.low52w;
        break;
      }
    }
  }

  const benchRes = await benchmarkPromise;
  const latencyMs = Date.now() - t0;

  if (stockPoints.length < 20 || !benchRes.ok) {
    return {
      ok: false,
      provider_id: providerUsed,
      requested_symbol: cleanSym,
      resolved_symbol: resolvedSymbol,
      instrument_type: instrumentType,
      exchange_name: exchangeName,
      currency: stockCurrency,
      source_url: sourceUrl,
      benchmark_source_url: benchRes.sourceUrl,
      latency_ms: latencyMs,
      cache_hit: false,
      stock_points_count: stockPoints.length,
      benchmark_points_count: benchRes.points.length,
      risk_metrics: null,
      note: `Historical market data incomplete for ${cleanSym} (stock bars=${stockPoints.length}, benchmark ${benchmarkSymbol} bars=${benchRes.points.length}).`,
    };
  }

  const riskMetrics = computeHistoricalRiskAnalytics({
    stockSeries: stockPoints,
    benchmarkSeries: benchRes.points,
    benchmarkSymbol,
    benchmarkName,
    stockCurrency,
    benchmarkCurrency: benchRes.currency,
    corporateActionsAdjusted,
    splitsCount,
    dividendsCount,
    riskFreeRateAnnualPct: rfPct,
    high52w,
    low52w,
  });

  const bundle: HistoricalMarketBundle = {
    ok: riskMetrics.classification !== "unavailable",
    provider_id: providerUsed,
    requested_symbol: cleanSym,
    resolved_symbol: resolvedSymbol,
    instrument_type: instrumentType,
    exchange_name: exchangeName,
    currency: stockCurrency,
    source_url: sourceUrl,
    benchmark_source_url: benchRes.sourceUrl,
    latency_ms: latencyMs,
    cache_hit: false,
    stock_points_count: stockPoints.length,
    benchmark_points_count: benchRes.points.length,
    risk_metrics: riskMetrics,
    note: `A06 Historical Market Data (${providerUsed}): ${riskMetrics.note}`,
  };

  if (bundle.ok) {
    if (bundleCache.size >= MAX_CACHE) {
      const oldest = bundleCache.keys().next().value;
      if (oldest) bundleCache.delete(oldest);
    }
    bundleCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: bundle });
  }

  return bundle;
}
