/**
 * Server-only IndiaAPI (stock.indianapi.in) Primary Indian Financial Data Adapter,
 * Free-Plan Quota & Freshness-Tiered Caching Engine, and Field-Level Multi-Provider Router.
 *
 * Plan & Cost Governance:
 * - Configuration-driven plan profiles (`INDIANAPI_PLAN_TIER`: `free` | `starter` | `pro` | `enterprise`).
 *   Upgrading from Free Plan to any paid tier requires ONLY environment configuration changes —
 *   zero source-code modifications.
 * - Strictly NEVER auto-purchases or auto-upgrades subscriptions (`auto_upgrade_allowed: false`).
 * - On Free Plan (`free`, default):
 *   - Uses a single `/stock?name=` call per eligible Indian equity/bank/REIT to retrieve quotes,
 *     52W range, statements, ratios, shareholding, peers, corporate events, news & analyst consensus.
 *   - Conserves credits by skipping `/historical_data` and `/corporate_actions` by default
 *     (delegating adjusted daily history to Yahoo Finance v8 and announcements to Screener/BSE).
 *   - Deduplicates concurrent requests via in-flight request coalescing.
 *   - Applies freshness-tiered caching (quotes vs news vs fundamentals vs historical) and reuses
 *     verified data across all 68 agents via `SharedFinancialEvidenceStore`.
 *   - Monitors daily/monthly credit consumption, parses upstream rate-limit headers when present,
 *     and automatically falls back to Screener.in / Yahoo Finance v8 / AMFI / SEC EDGAR upon
 *     quota exhaustion, HTTP 401/402/429, or missing credentials.
 *
 * Security & Integrity Guarantees:
 * - Reads API key exclusively from server-side environment variables
 *   (`INDIANAPI_API_KEY` or `DSP_FINANCIAL_STATEMENT_API_KEY`). Never hardcoded, logged, or exposed.
 * - Validates returned company identity against requested symbol before accepting any field.
 * - Never fabricates values or classifies fallback data as live IndiaAPI data.
 */

import type { DatedPricePoint } from "./valuationReconciliation";

export type IndiaApiDataDomain =
  | "market_quotes"
  | "historical_prices"
  | "annual_statements"
  | "quarterly_statements"
  | "balance_sheet"
  | "cash_flow"
  | "financial_ratios"
  | "shareholding"
  | "peer_comparison"
  | "corporate_events"
  | "financial_news"
  | "analyst_consensus";

export type IndiaApiPlanTier = "free" | "starter" | "pro" | "enterprise";

export type IndiaApiPlanConfig = {
  plan_tier: IndiaApiPlanTier;
  base_url: string;
  auto_upgrade_allowed: false;
  daily_credit_limit: number;
  monthly_credit_limit: number;
  quote_ttl_sec: number;
  fundamentals_ttl_sec: number;
  news_ttl_sec: number;
  historical_ttl_sec: number;
  enable_historical_endpoint: boolean;
  enable_corporate_actions_endpoint: boolean;
  conserve_quote_refreshes: boolean;
  cooldown_auth_sec: number;
  cooldown_quota_sec: number;
  enabled: boolean;
  access_authorized: boolean;
  quota_source: "upstream_headers" | "configured_env_limit" | "free_plan_default";
};

export type IndiaApiEndpointSpec = {
  endpoint: string;
  path: string;
  domains: IndiaApiDataDomain[];
  credits_per_call: number;
  free_plan_supported: boolean;
  enabled_under_current_config: boolean;
  fallback_provider: string;
  note: string;
};

export const INDIA_API_PLAN_PROFILES: Readonly<
  Record<
    IndiaApiPlanTier,
    Omit<
      IndiaApiPlanConfig,
      "base_url" | "auto_upgrade_allowed" | "enabled" | "access_authorized" | "quota_source"
    >
  >
> = {
  free: {
    plan_tier: "free",
    daily_credit_limit: 50,
    monthly_credit_limit: 500,
    quote_ttl_sec: 300, // 5 min quote freshness window
    fundamentals_ttl_sec: 21_600, // 6 hours for statements, ratios, shareholding, peers, consensus
    news_ttl_sec: 1_800, // 30 min news freshness
    historical_ttl_sec: 86_400, // 24 hours when enabled
    enable_historical_endpoint: false, // Conserved on Free Plan; Yahoo Finance v8 provides adjusted daily bars
    enable_corporate_actions_endpoint: false, // Conserved on Free Plan; extracted from /stock + BSE fallback
    conserve_quote_refreshes: true, // Reuse cached /stock bundle through fundamentals TTL to minimize credit burn
    cooldown_auth_sec: 300,
    cooldown_quota_sec: 1_800,
  },
  starter: {
    plan_tier: "starter",
    daily_credit_limit: 250,
    monthly_credit_limit: 5_000,
    quote_ttl_sec: 180,
    fundamentals_ttl_sec: 7_200,
    news_ttl_sec: 900,
    historical_ttl_sec: 43_200,
    enable_historical_endpoint: true,
    enable_corporate_actions_endpoint: true,
    conserve_quote_refreshes: false,
    cooldown_auth_sec: 300,
    cooldown_quota_sec: 900,
  },
  pro: {
    plan_tier: "pro",
    daily_credit_limit: 1_500,
    monthly_credit_limit: 30_000,
    quote_ttl_sec: 60,
    fundamentals_ttl_sec: 3_600,
    news_ttl_sec: 600,
    historical_ttl_sec: 14_400,
    enable_historical_endpoint: true,
    enable_corporate_actions_endpoint: true,
    conserve_quote_refreshes: false,
    cooldown_auth_sec: 180,
    cooldown_quota_sec: 600,
  },
  enterprise: {
    plan_tier: "enterprise",
    daily_credit_limit: 10_000,
    monthly_credit_limit: 250_000,
    quote_ttl_sec: 30,
    fundamentals_ttl_sec: 1_800,
    news_ttl_sec: 300,
    historical_ttl_sec: 7_200,
    enable_historical_endpoint: true,
    enable_corporate_actions_endpoint: true,
    conserve_quote_refreshes: false,
    cooldown_auth_sec: 120,
    cooldown_quota_sec: 300,
  },
};

export const INDIA_API_PRIMARY_CAPABILITIES: ReadonlyArray<{
  domain: IndiaApiDataDomain;
  endpoint: string;
  description: string;
}> = [
  { domain: "market_quotes", endpoint: "/stock?name=", description: "Live NSE/BSE quotations and 52-week range" },
  { domain: "historical_prices", endpoint: "/historical_data?stock_name=", description: "Daily historical market prices for OLS beta & risk" },
  { domain: "annual_statements", endpoint: "/stock?name= (financials)", description: "Annual income statements and multi-year growth" },
  { domain: "quarterly_statements", endpoint: "/stock?name= (financials)", description: "Quarterly revenue, margins & net profit" },
  { domain: "balance_sheet", endpoint: "/stock?name= (financials)", description: "Assets, borrowings, equity & cash balances" },
  { domain: "cash_flow", endpoint: "/stock?name= (financials)", description: "Operating, investing & financing cash flows" },
  { domain: "financial_ratios", endpoint: "/stock?name= (keyMetrics)", description: "P/E, P/B, ROE, ROCE, debt & dividend ratios" },
  { domain: "shareholding", endpoint: "/stock?name= (shareholding)", description: "Promoter, FII, DII & public holding trends" },
  { domain: "peer_comparison", endpoint: "/stock?name= (peerCompanyList)", description: "Sector peer comparison multiples and scale" },
  { domain: "corporate_events", endpoint: "/stock?name= / /corporate_actions", description: "Dividends, splits, bonuses & board actions" },
  { domain: "financial_news", endpoint: "/stock?name= (recentNews)", description: "Issuer-specific real-time financial news" },
  { domain: "analyst_consensus", endpoint: "/stock?name= (recosBar)", description: "Street analyst consensus and target views" },
];

export type IndiaApiAuthStatus =
  | "live_verified"
  | "configured_unverified"
  | "not_configured"
  | "auth_failed"
  | "quota_exhausted"
  | "cooldown";

export type IndiaApiUsageTelemetry = {
  plan_tier: IndiaApiPlanTier;
  base_url: string;
  configured: boolean;
  live_verified: boolean;
  auth_status: IndiaApiAuthStatus;
  auto_upgrade_allowed: false;
  requests_made_total: number;
  requests_made_today: number;
  requests_made_month: number;
  daily_credit_limit: number;
  monthly_credit_limit: number;
  remaining_daily_credits: number;
  remaining_monthly_credits: number;
  upstream_ratelimit_limit: number | null;
  upstream_ratelimit_remaining: number | null;
  upstream_ratelimit_reset: string | null;
  cache_hits: number;
  coalesced_duplicates_avoided: number;
  conserved_endpoint_skips: number;
  credits_saved_estimate: number;
  fallback_activations: number;
  quota_exhausted: boolean;
  cooldown_active: boolean;
  cooldown_reason: string | null;
  cooldown_until: string | null;
  last_http_status: number | null;
  last_error: string | null;
  last_checked_at: string | null;
  last_verified_at: string | null;
  cached_symbols_count: number;
  endpoint_usage: Record<string, number>;
  freshness_policy: {
    quote_ttl_sec: number;
    fundamentals_ttl_sec: number;
    news_ttl_sec: number;
    historical_ttl_sec: number;
    conserve_quote_refreshes: boolean;
  };
  endpoints: IndiaApiEndpointSpec[];
};

export type IndiaApiStatus = {
  configured: boolean;
  enabled: boolean;
  access_authorized: boolean;
  quota_source: "upstream_headers" | "configured_env_limit" | "free_plan_default";
  provider_role: "primary_indian_financial_provider";
  plan_tier: IndiaApiPlanTier;
  auth_status: IndiaApiAuthStatus;
  live_verified: boolean;
  base_url: string;
  auto_upgrade_allowed: false;
  cooldown_active: boolean;
  cooldown_reason: string | null;
  quota_exhausted: boolean;
  last_http_status: number | null;
  last_checked_at: string | null;
  last_verified_at: string | null;
  supported_domains: IndiaApiDataDomain[];
  usage: IndiaApiUsageTelemetry;
};

export type IndiaApiCorporateEvent = {
  event_type: string;
  date: string | null;
  detail: string;
};

export type IndiaApiFinancialSnapshot = {
  annual_periods_count: number;
  quarterly_periods_count: number;
  has_balance_sheet: boolean;
  has_cash_flow: boolean;
  pe_ratio: number | null;
  pb_ratio: number | null;
  roe_pct: number | null;
  roce_pct: number | null;
  dividend_yield_pct: number | null;
  market_cap_cr: number | null;
  promoter_holding_pct: number | null;
  fii_holding_pct: number | null;
  dii_holding_pct: number | null;
};

export type IndiaApiEnrichment = {
  ok: boolean;
  provider_priority: "primary_subscribed";
  plan_tier?: IndiaApiPlanTier;
  status:
    | "enriched"
    | "not_configured"
    | "cooldown"
    | "quota_exhausted"
    | "identity_mismatch"
    | "unavailable";
  http_status: number | null;
  latency_ms: number;
  source_url: string | null;
  cache_hit?: boolean;
  coalesced_hit?: boolean;
  cached_at?: string | null;
  cache_ttl_sec?: number | null;
  freshness_tier?: "live" | "quote_fresh" | "fundamentals_cached" | "none";
  credits_consumed?: number;
  ticker_id?: string | null;
  percent_change?: number | null;
  nse_price: number | null;
  bse_price: number | null;
  week_52_high: number | null;
  week_52_low: number | null;
  company_name: string | null;
  industry: string | null;
  analyst_consensus: string | null;
  analyst_count?: number | null;
  recent_news: Array<{ headline: string; date: string | null; source: string | null }>;
  peer_names: string[];
  corporate_events?: IndiaApiCorporateEvent[];
  technical_moving_averages?: Array<{ days: number; bse_price: number | null; nse_price: number | null }>;
  risk_meter?: { category: string | null; std_dev: number | null } | null;
  financial_snapshot?: IndiaApiFinancialSnapshot | null;
  fields_received_count?: number;
  fields_utilized_count?: number;
  fields_rejected_count?: number;
  received_field_keys?: string[];
  utilized_field_keys?: string[];
  unutilized_field_keys?: Array<{ key: string; reason: string }>;
  note: string;
};

export type FieldProviderRouteRecord = {
  domain: IndiaApiDataDomain;
  configured_primary: string;
  actual_source: string;
  fallback_used: boolean;
  status: "live_primary" | "live_fallback" | "unavailable";
  reconciliation_note: string;
};

export type FieldLevelProviderRoutingReport = {
  configured_indian_primary: "indianapi_in";
  india_api_active: boolean;
  domains_served_by_india_api: number;
  domains_served_by_fallback: number;
  domains_unavailable: number;
  routes: FieldProviderRouteRecord[];
};

export type IndiaApiHistoricalPriceResult = {
  ok: boolean;
  status:
    | "fetched"
    | "not_configured"
    | "conserved_free_plan"
    | "quota_exhausted"
    | "cooldown"
    | "unavailable";
  http_status: number | null;
  latency_ms: number;
  source_url: string | null;
  cache_hit?: boolean;
  credits_consumed?: number;
  points: DatedPricePoint[];
  note: string;
};

const DEFAULT_INDIA_API_BASE_URL = "https://stock.indianapi.in";
const MAX_CACHE_ENTRIES = 120;

type EnrichmentCacheEntry = {
  fetchedAtMs: number;
  quoteExpiresAt: number;
  fundamentalsExpiresAt: number;
  data: IndiaApiEnrichment;
};

type HistoryCacheEntry = {
  fetchedAtMs: number;
  expiresAt: number;
  data: IndiaApiHistoricalPriceResult;
};

let cooldownUntil = 0;
let cooldownReason: string | null = null;
let quotaExhausted = false;
let authFailed = false;
let lastHttpStatus: number | null = null;
let lastError: string | null = null;
let lastCheckedAt: string | null = null;
let lastVerifiedAt: string | null = null;
let everLiveVerified = false;

// Process-scoped credit & efficiency ledger (with UTC daily & monthly rollover)
let usageDayKey = new Date().toISOString().slice(0, 10);
let usageMonthKey = new Date().toISOString().slice(0, 7);
let requestsMadeTotal = 0;
let requestsMadeToday = 0;
let requestsMadeMonth = 0;
let cacheHits = 0;
let coalescedDuplicatesAvoided = 0;
let conservedEndpointSkips = 0;
let fallbackActivations = 0;
let upstreamRateLimitLimit: number | null = null;
let upstreamRateLimitRemaining: number | null = null;
let upstreamRateLimitReset: string | null = null;
const endpointUsageCounts: Record<string, number> = {
  "/stock": 0,
  "/historical_data": 0,
  "/corporate_actions": 0,
};

const enrichmentCache = new Map<string, EnrichmentCacheEntry>();
const historyCache = new Map<string, HistoryCacheEntry>();
const inFlightStockRequests = new Map<string, Promise<IndiaApiEnrichment>>();
const inFlightHistoryRequests = new Map<string, Promise<IndiaApiHistoricalPriceResult>>();

function rolloverUsageCountersIfNeeded(): void {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const month = nowIso.slice(0, 7);
  if (today !== usageDayKey) {
    usageDayKey = today;
    requestsMadeToday = 0;
    if (quotaExhausted && (!cooldownUntil || Date.now() >= cooldownUntil)) {
      quotaExhausted = false;
    }
  }
  if (month !== usageMonthKey) {
    usageMonthKey = month;
    requestsMadeMonth = 0;
    quotaExhausted = false;
  }
}

function parseEnvInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function parseEnvBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  const norm = raw.trim().toLowerCase();
  if (norm === "true" || norm === "1" || norm === "yes") return true;
  if (norm === "false" || norm === "0" || norm === "no") return false;
  return fallback;
}

/**
 * Optional external/shared quota ledger adapter (e.g., PostgreSQL / Redis / file-backed
 * store on VPS) so IndiaAPI credit tracking is not exclusively process-local.
 */
export interface IndiaApiQuotaLedgerAdapter {
  recordCreditUsage(event: {
    endpoint: string;
    symbol: string;
    credits: number;
    day_key: string;
    month_key: string;
    upstream_remaining: number | null;
    upstream_limit: number | null;
    recorded_at: string;
  }): void;
  getExternalUsageSnapshot?: () => {
    requests_today: number;
    requests_month: number;
    day_key: string;
    month_key: string;
  } | null;
}

let externalQuotaLedgerAdapter: IndiaApiQuotaLedgerAdapter | null = null;

export function setIndiaApiQuotaLedgerAdapter(adapter: IndiaApiQuotaLedgerAdapter | null): void {
  externalQuotaLedgerAdapter = adapter;
}

function getConfiguredApiKey(): string | null {
  const key = (
    process.env.DSP_INDIANAPI_API_KEY ||
    process.env.INDIANAPI_API_KEY ||
    process.env.DSP_FINANCIAL_STATEMENT_API_KEY ||
    ""
  ).trim();
  return key.length > 0 ? key : null;
}

export function isIndiaApiEnabledByConfig(): boolean {
  return parseEnvBool("DSP_INDIANAPI_ENABLED", true);
}

export function isIndiaApiAccessAuthorizedByConfig(): boolean {
  return parseEnvBool("DSP_INDIANAPI_ACCESS_AUTHORIZED", true);
}

function getConfiguredBaseUrl(): string {
  const rawHost = (process.env.DSP_INDIANAPI_HOST || "").trim();
  const rawUrl = (process.env.INDIANAPI_BASE_URL || "").trim();
  const candidate = rawHost
    ? /^https?:\/\//i.test(rawHost)
      ? rawHost
      : `https://${rawHost}`
    : rawUrl || DEFAULT_INDIA_API_BASE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_INDIA_API_BASE_URL;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "169.254.169.254" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return DEFAULT_INDIA_API_BASE_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_INDIA_API_BASE_URL;
  }
}

/**
 * Resolves the active IndiaAPI plan configuration from environment variables.
 * Supports consistent resolution across Python (`DSP_INDIANAPI_*`) and TypeScript
 * (`INDIANAPI_*`) variables without ever exposing credentials.
 * Auto-upgrading/purchasing is permanently disabled (`auto_upgrade_allowed: false`).
 */
export function getIndiaApiPlanConfig(): IndiaApiPlanConfig {
  const rawTier = (process.env.INDIANAPI_PLAN_TIER || "free").trim().toLowerCase();
  const planTier: IndiaApiPlanTier =
    rawTier === "starter" || rawTier === "pro" || rawTier === "enterprise" ? rawTier : "free";
  const profile = INDIA_API_PLAN_PROFILES[planTier];

  const hasEnvLimitOverride = Boolean(
    process.env.INDIANAPI_DAILY_CREDIT_LIMIT?.trim() ||
      process.env.INDIANAPI_MONTHLY_CREDIT_LIMIT?.trim(),
  );
  const quotaSource: IndiaApiPlanConfig["quota_source"] =
    upstreamRateLimitLimit !== null
      ? "upstream_headers"
      : hasEnvLimitOverride
        ? "configured_env_limit"
        : "free_plan_default";

  return {
    plan_tier: planTier,
    base_url: getConfiguredBaseUrl(),
    auto_upgrade_allowed: false,
    daily_credit_limit: parseEnvInt("INDIANAPI_DAILY_CREDIT_LIMIT", profile.daily_credit_limit, 1, 1_000_000),
    monthly_credit_limit: parseEnvInt("INDIANAPI_MONTHLY_CREDIT_LIMIT", profile.monthly_credit_limit, 1, 10_000_000),
    quote_ttl_sec: parseEnvInt("INDIANAPI_QUOTE_TTL_SEC", profile.quote_ttl_sec, 15, 86_400),
    fundamentals_ttl_sec: parseEnvInt("INDIANAPI_FUNDAMENTALS_TTL_SEC", profile.fundamentals_ttl_sec, 60, 604_800),
    news_ttl_sec: parseEnvInt("INDIANAPI_NEWS_TTL_SEC", profile.news_ttl_sec, 60, 86_400),
    historical_ttl_sec: parseEnvInt("INDIANAPI_HISTORICAL_TTL_SEC", profile.historical_ttl_sec, 300, 604_800),
    enable_historical_endpoint: parseEnvBool(
      "INDIANAPI_ENABLE_HISTORICAL_ENDPOINT",
      profile.enable_historical_endpoint,
    ),
    enable_corporate_actions_endpoint: parseEnvBool(
      "INDIANAPI_ENABLE_CORPORATE_ACTIONS_ENDPOINT",
      profile.enable_corporate_actions_endpoint,
    ),
    conserve_quote_refreshes: parseEnvBool(
      "INDIANAPI_CONSERVE_QUOTE_REFRESHES",
      profile.conserve_quote_refreshes,
    ),
    cooldown_auth_sec: profile.cooldown_auth_sec,
    cooldown_quota_sec: profile.cooldown_quota_sec,
    enabled: isIndiaApiEnabledByConfig(),
    access_authorized: isIndiaApiAccessAuthorizedByConfig(),
    quota_source: quotaSource,
  };
}

export function getIndiaApiEndpointCatalog(config: IndiaApiPlanConfig = getIndiaApiPlanConfig()): IndiaApiEndpointSpec[] {
  return [
    {
      endpoint: "Single-Call Stock Bundle",
      path: "/stock?name={symbol}",
      domains: [
        "market_quotes",
        "annual_statements",
        "quarterly_statements",
        "balance_sheet",
        "cash_flow",
        "financial_ratios",
        "shareholding",
        "peer_comparison",
        "corporate_events",
        "financial_news",
        "analyst_consensus",
      ],
      credits_per_call: 1,
      free_plan_supported: true,
      enabled_under_current_config: true,
      fallback_provider: "screener_in + bse_exchange_announcements",
      note: "Primary single-call endpoint reused across all 68 agents via SharedFinancialEvidenceStore.",
    },
    {
      endpoint: "Historical Daily Prices",
      path: "/historical_data?stock_name={symbol}",
      domains: ["historical_prices"],
      credits_per_call: 1,
      free_plan_supported: false,
      enabled_under_current_config: config.enable_historical_endpoint,
      fallback_provider: "yahoo_finance_v8",
      note: config.enable_historical_endpoint
        ? "Enabled via plan configuration for adjusted daily OHLC history."
        : "Conserved on Free Plan (0 credits used); Yahoo Finance v8 supplies corporate-action-adjusted daily bars.",
    },
    {
      endpoint: "Dedicated Corporate Actions",
      path: "/corporate_actions?stock_name={symbol}",
      domains: ["corporate_events"],
      credits_per_call: 1,
      free_plan_supported: false,
      enabled_under_current_config: config.enable_corporate_actions_endpoint,
      fallback_provider: "stock_bundle_and_bse_announcements",
      note: config.enable_corporate_actions_endpoint
        ? "Enabled via plan configuration."
        : "Conserved on Free Plan; corporate actions extracted from /stock payload + BSE exchange announcements.",
    },
  ];
}

/**
 * Guard ensuring IndiaAPI credits are only spent on eligible Indian equities, banks/NBFCs,
 * and REITs/InvITs — never on US equities, AMFI mutual funds, or ETFs.
 */
export function isIndiaApiEligibleSecurity(options: {
  exchange?: string | null;
  assetClass?: string | null;
  currency?: string | null;
}): boolean {
  const ex = (options.exchange ?? "").trim().toUpperCase();
  const ac = (options.assetClass ?? "").trim().toLowerCase();
  const cur = (options.currency ?? "").trim().toUpperCase();
  if (ac === "mutual_fund" || ac === "etf" || ac === "fixed_income") return false;
  if (/^(NASDAQ|NYSE|AMEX|US|AMFI)$/i.test(ex)) return false;
  if (cur && cur !== "INR") return false;
  return true;
}

function extractRateLimitHeaders(headers: Headers | null | undefined): void {
  if (!headers) return;
  const readNum = (...names: string[]): number | null => {
    for (const name of names) {
      const val = headers.get(name);
      if (val !== null && val.trim() !== "") {
        const n = Number(val.trim());
        if (Number.isFinite(n) && n >= 0) return n;
      }
    }
    return null;
  };

  const limit = readNum("x-ratelimit-limit", "ratelimit-limit", "x-credits-limit", "x-quota-limit");
  const remaining = readNum(
    "x-ratelimit-remaining",
    "ratelimit-remaining",
    "x-credits-remaining",
    "x-quota-remaining",
  );
  const resetRaw =
    headers.get("x-ratelimit-reset") ??
    headers.get("ratelimit-reset") ??
    headers.get("retry-after") ??
    null;

  if (limit !== null) upstreamRateLimitLimit = limit;
  if (remaining !== null) {
    upstreamRateLimitRemaining = remaining;
    if (remaining <= 0) {
      quotaExhausted = true;
    }
  }
  if (resetRaw && resetRaw.trim()) {
    const trimmed = resetRaw.trim();
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000) {
      upstreamRateLimitReset = new Date(asNum * 1000).toISOString();
    } else if (Number.isFinite(asNum) && asNum > 0 && asNum <= 86_400) {
      upstreamRateLimitReset = new Date(Date.now() + asNum * 1000).toISOString();
    } else {
      upstreamRateLimitReset = trimmed;
    }
  }
}

function checkLocalBudgetAvailable(config: IndiaApiPlanConfig): {
  allowed: boolean;
  reason: string | null;
} {
  rolloverUsageCountersIfNeeded();
  const extSnap = externalQuotaLedgerAdapter?.getExternalUsageSnapshot?.();
  const effectiveToday =
    extSnap && extSnap.day_key === usageDayKey
      ? Math.max(requestsMadeToday, extSnap.requests_today)
      : requestsMadeToday;
  const effectiveMonth =
    extSnap && extSnap.month_key === usageMonthKey
      ? Math.max(requestsMadeMonth, extSnap.requests_month)
      : requestsMadeMonth;

  if (effectiveToday >= config.daily_credit_limit) {
    return {
      allowed: false,
      reason: `Account ${config.plan_tier} plan daily credit cap reached (${effectiveToday}/${config.daily_credit_limit}); fallback providers active.`,
    };
  }
  if (effectiveMonth >= config.monthly_credit_limit) {
    return {
      allowed: false,
      reason: `Account ${config.plan_tier} plan monthly credit cap reached (${effectiveMonth}/${config.monthly_credit_limit}); fallback providers active.`,
    };
  }
  if (upstreamRateLimitRemaining !== null && upstreamRateLimitRemaining <= 0) {
    return {
      allowed: false,
      reason: "Upstream IndiaAPI response headers reported 0 remaining credits; fallback providers active.",
    };
  }
  return { allowed: true, reason: null };
}

function deriveAuthStatus(configured: boolean, cooldownActive: boolean): IndiaApiAuthStatus {
  if (!configured) return "not_configured";
  if (quotaExhausted) return "quota_exhausted";
  if (authFailed && cooldownActive) return "auth_failed";
  if (cooldownActive) return "cooldown";
  if (everLiveVerified) return "live_verified";
  return "configured_unverified";
}

export function getIndiaApiUsageTelemetry(): IndiaApiUsageTelemetry {
  rolloverUsageCountersIfNeeded();
  const config = getIndiaApiPlanConfig();
  const configured = getConfiguredApiKey() !== null;
  const now = Date.now();
  const activeCooldown = cooldownUntil > now;
  const authStatus = deriveAuthStatus(configured, activeCooldown);

  const effectiveDailyLimit = config.daily_credit_limit;
  const effectiveMonthlyLimit = upstreamRateLimitLimit ?? config.monthly_credit_limit;
  const remainingDaily = Math.max(0, effectiveDailyLimit - requestsMadeToday);
  const remainingMonthly =
    upstreamRateLimitRemaining !== null
      ? Math.max(0, upstreamRateLimitRemaining)
      : Math.max(0, effectiveMonthlyLimit - requestsMadeMonth);

  return {
    plan_tier: config.plan_tier,
    base_url: config.base_url,
    configured,
    live_verified: configured && everLiveVerified && !activeCooldown && !quotaExhausted,
    auth_status: authStatus,
    auto_upgrade_allowed: false,
    requests_made_total: requestsMadeTotal,
    requests_made_today: requestsMadeToday,
    requests_made_month: requestsMadeMonth,
    daily_credit_limit: effectiveDailyLimit,
    monthly_credit_limit: effectiveMonthlyLimit,
    remaining_daily_credits: remainingDaily,
    remaining_monthly_credits: remainingMonthly,
    upstream_ratelimit_limit: upstreamRateLimitLimit,
    upstream_ratelimit_remaining: upstreamRateLimitRemaining,
    upstream_ratelimit_reset: upstreamRateLimitReset,
    cache_hits: cacheHits,
    coalesced_duplicates_avoided: coalescedDuplicatesAvoided,
    conserved_endpoint_skips: conservedEndpointSkips,
    credits_saved_estimate: cacheHits + coalescedDuplicatesAvoided + conservedEndpointSkips,
    fallback_activations: fallbackActivations,
    quota_exhausted: quotaExhausted || remainingDaily <= 0 || remainingMonthly <= 0,
    cooldown_active: activeCooldown,
    cooldown_reason: activeCooldown ? cooldownReason : null,
    cooldown_until: activeCooldown ? new Date(cooldownUntil).toISOString() : null,
    last_http_status: lastHttpStatus,
    last_error: lastError,
    last_checked_at: lastCheckedAt,
    last_verified_at: lastVerifiedAt,
    cached_symbols_count: enrichmentCache.size,
    endpoint_usage: { ...endpointUsageCounts },
    freshness_policy: {
      quote_ttl_sec: config.quote_ttl_sec,
      fundamentals_ttl_sec: config.fundamentals_ttl_sec,
      news_ttl_sec: config.news_ttl_sec,
      historical_ttl_sec: config.historical_ttl_sec,
      conserve_quote_refreshes: config.conserve_quote_refreshes,
    },
    endpoints: getIndiaApiEndpointCatalog(config),
  };
}

export function getIndiaApiStatus(): IndiaApiStatus {
  const config = getIndiaApiPlanConfig();
  const usage = getIndiaApiUsageTelemetry();
  return {
    configured: usage.configured,
    enabled: config.enabled,
    access_authorized: config.access_authorized,
    quota_source: config.quota_source,
    provider_role: "primary_indian_financial_provider",
    plan_tier: usage.plan_tier,
    auth_status: usage.auth_status,
    live_verified: usage.live_verified,
    base_url: usage.base_url,
    auto_upgrade_allowed: false,
    cooldown_active: usage.cooldown_active,
    cooldown_reason: usage.cooldown_reason,
    quota_exhausted: usage.quota_exhausted,
    last_http_status: usage.last_http_status,
    last_checked_at: usage.last_checked_at,
    last_verified_at: usage.last_verified_at,
    supported_domains: INDIA_API_PRIMARY_CAPABILITIES.map((c) => c.domain),
    usage,
  };
}

export function resetIndiaApiStateForTests(): void {
  cooldownUntil = 0;
  cooldownReason = null;
  quotaExhausted = false;
  authFailed = false;
  lastHttpStatus = null;
  lastError = null;
  lastCheckedAt = null;
  lastVerifiedAt = null;
  everLiveVerified = false;
  usageDayKey = new Date().toISOString().slice(0, 10);
  usageMonthKey = new Date().toISOString().slice(0, 7);
  requestsMadeTotal = 0;
  requestsMadeToday = 0;
  requestsMadeMonth = 0;
  cacheHits = 0;
  coalescedDuplicatesAvoided = 0;
  conservedEndpointSkips = 0;
  fallbackActivations = 0;
  upstreamRateLimitLimit = null;
  upstreamRateLimitRemaining = null;
  upstreamRateLimitReset = null;
  endpointUsageCounts["/stock"] = 0;
  endpointUsageCounts["/historical_data"] = 0;
  endpointUsageCounts["/corporate_actions"] = 0;
  enrichmentCache.clear();
  historyCache.clear();
  inFlightStockRequests.clear();
  inFlightHistoryRequests.clear();
}

function parseNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[₹$,%\s,]/g, "").trim();
    if (!cleaned || cleaned === "-" || cleaned === "NA" || cleaned === "N/A") return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function stripHtmlAndDecode(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractKeyMetricNumber(
  container: Record<string, unknown>,
  candidates: string[],
): number | null {
  for (const key of candidates) {
    if (key in container) {
      const n = parseNum(container[key]);
      if (n !== null) return n;
    }
  }
  return null;
}

function buildFlatMetricsMap(
  keyMetricsRaw: unknown,
  reusableRaw: unknown,
): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  const addEntry = (k: string, val: unknown) => {
    if (!k || val === null || val === undefined || val === "") return;
    if (!(k in flat)) flat[k] = val;
    const lower = k.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (lower && !(lower in flat)) flat[lower] = val;
  };

  if (reusableRaw && typeof reusableRaw === "object" && !Array.isArray(reusableRaw)) {
    for (const [k, v] of Object.entries(reusableRaw as Record<string, unknown>)) {
      if (typeof v === "number" || typeof v === "string") {
        addEntry(k, v);
      }
    }
  }

  if (keyMetricsRaw && typeof keyMetricsRaw === "object" && !Array.isArray(keyMetricsRaw)) {
    for (const [groupKey, groupVal] of Object.entries(keyMetricsRaw as Record<string, unknown>)) {
      if (typeof groupVal === "number" || typeof groupVal === "string") {
        addEntry(groupKey, groupVal);
      } else if (Array.isArray(groupVal)) {
        for (const item of groupVal) {
          if (!item || typeof item !== "object" || Array.isArray(item)) continue;
          const rec = item as Record<string, unknown>;
          const val = rec.value ?? rec.val ?? rec.number;
          if (typeof rec.key === "string") addEntry(rec.key, val);
          if (typeof rec.displayName === "string") addEntry(rec.displayName, val);
          if (typeof rec.name === "string") addEntry(rec.name, val);
        }
      } else if (groupVal && typeof groupVal === "object") {
        for (const [subK, subV] of Object.entries(groupVal as Record<string, unknown>)) {
          if (typeof subV === "number" || typeof subV === "string") {
            addEntry(subK, subV);
          }
        }
      }
    }
  }
  return flat;
}

function extractShareholdingFromIndiaApi(raw: unknown): {
  promoter_holding_pct: number | null;
  fii_holding_pct: number | null;
  dii_holding_pct: number | null;
} {
  let promoter: number | null = null;
  let fii: number | null = null;
  let dii: number | null = null;

  const pickLatestPercentage = (entry: Record<string, unknown>): number | null => {
    const direct = parseNum(entry.percentage ?? entry.value ?? entry.holding);
    if (direct !== null) return direct;
    const cats = Array.isArray(entry.categories) ? entry.categories : [];
    if (cats.length === 0) return null;
    const parsedCats = cats
      .map((c) => {
        const cr = (c ?? {}) as Record<string, unknown>;
        return {
          date: typeof cr.holdingDate === "string" ? cr.holdingDate : typeof cr.date === "string" ? cr.date : "",
          pct: parseNum(cr.percentage ?? cr.value),
        };
      })
      .filter((x): x is { date: string; pct: number } => x.pct !== null);
    if (parsedCats.length === 0) return null;
    parsedCats.sort((a, b) => b.date.localeCompare(a.date));
    return parsedCats[0]!.pct;
  };

  const inspectList = (list: unknown[]) => {
    for (const item of list) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const label = `${String(rec.categoryName ?? "")} ${String(rec.displayName ?? "")} ${String(rec.name ?? "")}`
        .toLowerCase()
        .trim();
      const pct = pickLatestPercentage(rec);
      if (pct === null) continue;
      if (promoter === null && /promoter/.test(label)) {
        promoter = pct;
      } else if (fii === null && /\b(fii|fpi)\b|foreign\s+instit/.test(label)) {
        fii = pct;
      } else if (dii === null && /\bdii\b|domestic\s+instit|mutual\s+fund/.test(label)) {
        dii = pct;
      }
    }
  };

  if (Array.isArray(raw)) {
    inspectList(raw);
  } else if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    promoter = extractKeyMetricNumber(obj, ["promoters", "promoter", "promoterHolding", "totalPromoterHolding"]);
    fii = extractKeyMetricNumber(obj, ["fii", "foreignInstitutions", "fpi", "foreignInstitutionalInvestors"]);
    dii = extractKeyMetricNumber(obj, ["dii", "domesticInstitutions", "domesticInstitutionalInvestors"]);
    if (Array.isArray(obj.categories)) {
      inspectList(obj.categories);
    }
  }

  return {
    promoter_holding_pct: promoter,
    fii_holding_pct: fii,
    dii_holding_pct: dii,
  };
}

function mapAnalystMeanToLabel(mean: number): string {
  if (mean <= 1.5) return "Strong Buy";
  if (mean <= 2.5) return "Buy / Outperform";
  if (mean <= 3.5) return "Hold";
  if (mean <= 4.5) return "Underperform";
  return "Sell";
}

function extractAnalystConsensusFromIndiaApi(
  analystViewRaw: unknown,
  recosBarRaw: unknown,
): { consensus: string | null; analystCount: number | null } {
  let analystCount: number | null = null;
  let consensus: string | null = null;

  if (Array.isArray(analystViewRaw) && analystViewRaw.length > 0) {
    let total = 0;
    let weightedSum = 0;
    let weightedTotal = 0;
    const parts: string[] = [];
    for (const item of analystViewRaw) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const ratingName = typeof rec.ratingName === "string" ? rec.ratingName.trim() : "";
      if (/^total$/i.test(ratingName)) continue;
      const count = parseNum(
        rec.numberOfAnalystsLatest ?? rec.numberOfAnalysts ?? rec.count ?? rec.analysts,
      );
      const ratingVal = parseNum(rec.ratingValue);
      if (count !== null && count > 0) {
        total += count;
        if (ratingName) {
          parts.push(`${count} ${ratingName}`);
        }
        if (ratingVal !== null && ratingVal >= 1 && ratingVal <= 5) {
          weightedSum += ratingVal * count;
          weightedTotal += count;
        }
      }
    }
    if (total > 0) {
      analystCount = total;
      const label = weightedTotal > 0 ? mapAnalystMeanToLabel(weightedSum / weightedTotal) : "Street Coverage";
      consensus = parts.length > 0 ? `${label} (${total} analysts: ${parts.slice(0, 5).join(", ")})` : `${label} (${total} analysts)`;
    }
  } else if (analystViewRaw && typeof analystViewRaw === "object" && !Array.isArray(analystViewRaw)) {
    const rec = analystViewRaw as Record<string, unknown>;
    const count = parseNum(rec.totalAnalysts ?? rec.analystCount ?? rec.numberOfAnalysts);
    if (count !== null && count > 0) analystCount = count;
    if (typeof rec.consensus === "string" && rec.consensus.trim()) {
      consensus = count ? `${rec.consensus.trim()} (${count} analysts)` : rec.consensus.trim();
    } else if (typeof rec.stockAnalystMean === "string" && rec.stockAnalystMean.trim()) {
      consensus = rec.stockAnalystMean.trim();
    }
  }

  if (!consensus && recosBarRaw && typeof recosBarRaw === "object" && !Array.isArray(recosBarRaw)) {
    const rb = recosBarRaw as Record<string, unknown>;
    const count = parseNum(rb.noOfRecommendations ?? rb.totalCount ?? rb.numberOfAnalysts);
    if (count !== null && count > 0) analystCount = analystCount ?? count;

    const meanNum = parseNum(rb.stockAnalystMean);
    if (meanNum !== null && meanNum >= 1 && meanNum <= 5) {
      const label = mapAnalystMeanToLabel(meanNum);
      consensus = analystCount
        ? `${label} (mean ${meanNum.toFixed(2)}/5 across ${analystCount} analysts)`
        : `${label} (mean ${meanNum.toFixed(2)}/5)`;
    } else if (typeof rb.stockAnalystMean === "string" && rb.stockAnalystMean.trim()) {
      consensus = rb.stockAnalystMean.trim();
    } else if (typeof rb.consensus === "string" && rb.consensus.trim()) {
      consensus = rb.consensus.trim();
    } else {
      const buyPct = parseNum(rb.buyPercentage);
      const holdPct = parseNum(rb.holdPercentage);
      const sellPct = parseNum(rb.sellPercentage);
      if (buyPct !== null || holdPct !== null || sellPct !== null) {
        const dominant =
          (buyPct ?? 0) >= (holdPct ?? 0) && (buyPct ?? 0) >= (sellPct ?? 0)
            ? "Buy"
            : (holdPct ?? 0) >= (sellPct ?? 0)
              ? "Hold"
              : "Sell";
        consensus = `${dominant} (Buy ${buyPct ?? 0}% / Hold ${holdPct ?? 0}% / Sell ${sellPct ?? 0}%${analystCount ? `, ${analystCount} analysts` : ""})`;
      }
    }
  }

  return { consensus, analystCount };
}

function extractCorporateEventsFromIndiaApi(
  stockCorporateActionData: unknown,
  corporateActionsRaw: unknown,
  upcomingEventsRaw: unknown,
): IndiaApiCorporateEvent[] {
  const events: IndiaApiCorporateEvent[] = [];

  const pushList = (list: unknown[], defaultType: string) => {
    for (const item of list) {
      if (events.length >= 10) break;
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const rawDetail = String(
        rec.remarks ??
          rec.purpose ??
          rec.description ??
          rec.title ??
          rec.event ??
          rec.dividendAmount ??
          rec.bonusRatio ??
          rec.splitRatio ??
          "",
      ).trim();
      const detail = rawDetail ? stripHtmlAndDecode(rawDetail) : "";
      if (!detail) continue;
      const dateRaw =
        rec.exDate ??
        rec.exDividendDate ??
        rec.recordDate ??
        rec.boardMeetingDate ??
        rec.date ??
        null;
      events.push({
        event_type: String(rec.type ?? rec.actionType ?? defaultType),
        date: typeof dateRaw === "string" && dateRaw.trim() ? dateRaw.trim() : null,
        detail,
      });
    }
  };

  if (
    stockCorporateActionData &&
    typeof stockCorporateActionData === "object" &&
    !Array.isArray(stockCorporateActionData)
  ) {
    const cad = stockCorporateActionData as Record<string, unknown>;
    const buckets: Array<[string, string]> = [
      ["dividend", "dividend"],
      ["dividends", "dividend"],
      ["bonus", "bonus"],
      ["splits", "split"],
      ["rights", "rights"],
      ["boardMeetings", "board_meeting"],
    ];
    for (const [key, label] of buckets) {
      const bucket = cad[key];
      if (Array.isArray(bucket)) {
        pushList(bucket, label);
      }
    }
  } else if (Array.isArray(stockCorporateActionData)) {
    pushList(stockCorporateActionData, "corporate_action");
  }

  if (Array.isArray(corporateActionsRaw)) {
    pushList(corporateActionsRaw, "corporate_action");
  }
  if (Array.isArray(upcomingEventsRaw)) {
    pushList(upcomingEventsRaw, "upcoming_event");
  }

  return events.slice(0, 8);
}

/**
 * Pure validator & normalizer for IndiaAPI `/stock?name=...` responses covering
 * quotes, statements, ratios, shareholding, peers, corporate events, technicals,
 * risk meter, news & analyst consensus, with full 21-field utilization auditing.
 */
export function normalizeIndiaApiStockResponse(options: {
  requestedSymbol: string;
  expectedCompanyName?: string | null;
  rawJson: unknown;
  httpStatus: number;
  latencyMs: number;
  sourceUrl: string;
  planTier?: IndiaApiPlanTier;
}): IndiaApiEnrichment {
  const {
    requestedSymbol,
    expectedCompanyName,
    rawJson,
    httpStatus,
    latencyMs,
    sourceUrl,
    planTier = getIndiaApiPlanConfig().plan_tier,
  } = options;

  const emptyFailure = (
    status: IndiaApiEnrichment["status"],
    note: string,
    companyName: string | null = null,
    fieldsReceived = 0,
    receivedFieldKeys: string[] = [],
  ): IndiaApiEnrichment => ({
    ok: false,
    provider_priority: "primary_subscribed",
    plan_tier: planTier,
    status,
    http_status: httpStatus,
    latency_ms: latencyMs,
    source_url: sourceUrl,
    cache_hit: false,
    coalesced_hit: false,
    cached_at: null,
    cache_ttl_sec: null,
    freshness_tier: "none",
    credits_consumed: 1,
    ticker_id: null,
    percent_change: null,
    nse_price: null,
    bse_price: null,
    week_52_high: null,
    week_52_low: null,
    company_name: companyName,
    industry: null,
    analyst_consensus: null,
    analyst_count: null,
    recent_news: [],
    peer_names: [],
    corporate_events: [],
    technical_moving_averages: [],
    risk_meter: null,
    financial_snapshot: null,
    fields_received_count: fieldsReceived,
    fields_utilized_count: 0,
    fields_rejected_count: fieldsReceived,
    received_field_keys: receivedFieldKeys,
    utilized_field_keys: [],
    unutilized_field_keys: [],
    note,
  });

  if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
    return emptyFailure("unavailable", "IndiaAPI returned an empty or non-object JSON payload.");
  }

  const obj = rawJson as Record<string, unknown>;
  const receivedFieldKeys = Object.keys(obj);
  const receivedCount = receivedFieldKeys.length;
  if (typeof obj.error === "string" || typeof obj.message === "string") {
    const errText = String(obj.error ?? obj.message);
    if (/quota|limit|exceeded|credit|exhausted/i.test(errText) && !obj.companyName && !obj.currentPrice) {
      return emptyFailure(
        "quota_exhausted",
        `IndiaAPI reported quota/rate limit: ${errText.slice(0, 120)}`,
        null,
        receivedCount,
        receivedFieldKeys,
      );
    }
    if (/invalid|missing|not found|limit|key|unauthorized/i.test(errText) && !obj.companyName && !obj.currentPrice) {
      return emptyFailure(
        "unavailable",
        `IndiaAPI returned error payload: ${errText.slice(0, 120)}`,
        null,
        receivedCount,
        receivedFieldKeys,
      );
    }
  }

  const tickerId = typeof obj.tickerId === "string" && obj.tickerId.trim() ? obj.tickerId.trim() : null;
  const companyName = typeof obj.companyName === "string" ? obj.companyName.trim() : null;
  const profile = (obj.companyProfile ?? {}) as Record<string, unknown>;
  const reusable = (obj.stockDetailsReusableData ?? {}) as Record<string, unknown>;
  const nseCode = typeof profile.exchangeCodeNse === "string" ? profile.exchangeCodeNse.trim().toUpperCase() : null;
  const bseCode = typeof profile.exchangeCodeBse === "string" ? profile.exchangeCodeBse.trim().toUpperCase() : null;

  const reqNorm = requestedSymbol.trim().toUpperCase();
  const symMatch = nseCode === reqNorm || bseCode === reqNorm || (tickerId !== null && tickerId.toUpperCase() === reqNorm);
  const nameTokens = (expectedCompanyName ?? requestedSymbol)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !["ltd", "limited", "india", "corp"].includes(t));
  const returnedNameLower = (companyName ?? "").toLowerCase();
  const nameMatch =
    nameTokens.length > 0 &&
    returnedNameLower.length > 0 &&
    nameTokens.some((tok) => returnedNameLower.includes(tok));

  if (!symMatch && !nameMatch && (nseCode || companyName)) {
    return emptyFailure(
      "identity_mismatch",
      `IndiaAPI identity verification rejected payload for ${requestedSymbol} (returned NSE=${nseCode ?? "N/A"}, name=${companyName ?? "N/A"}).`,
      companyName,
      receivedCount,
      receivedFieldKeys,
    );
  }

  const priceBlock = (obj.currentPrice ?? {}) as Record<string, unknown>;
  const nsePrice = parseNum(priceBlock.NSE ?? priceBlock.nse ?? obj.price ?? reusable.price);
  const bsePrice = parseNum(priceBlock.BSE ?? priceBlock.bse);
  const week52High = parseNum(obj.yearHigh ?? reusable.yhigh ?? reusable.high);
  const week52Low = parseNum(obj.yearLow ?? reusable.ylow ?? reusable.low);
  const percentChange = parseNum(obj.percentChange ?? reusable.percentChange);
  const industry = typeof obj.industry === "string" ? obj.industry.trim() : null;

  const { consensus: analystConsensus, analystCount } = extractAnalystConsensusFromIndiaApi(
    obj.analystView,
    obj.recosBar,
  );

  const rawNews = Array.isArray(obj.recentNews) ? obj.recentNews : [];
  const recentNews = rawNews
    .slice(0, 6)
    .map((item) => {
      const r = (item ?? {}) as Record<string, unknown>;
      const headline = typeof r.headline === "string" ? stripHtmlAndDecode(r.headline) : "";
      if (!headline) return null;
      return {
        headline,
        date: typeof r.date === "string" ? r.date : null,
        source: typeof r.source === "string" ? r.source : null,
      };
    })
    .filter((x): x is { headline: string; date: string | null; source: string | null } => x !== null);

  const peerList = Array.isArray(profile.peerCompanyList)
    ? profile.peerCompanyList
    : Array.isArray(reusable.peerCompanyList)
      ? reusable.peerCompanyList
      : [];
  const peerNames = peerList
    .slice(0, 10)
    .map((p) => {
      const rec = (p ?? {}) as Record<string, unknown>;
      return typeof rec.companyName === "string" ? rec.companyName.trim() : "";
    })
    .filter(Boolean);

  const rawFinancials = Array.isArray(obj.financials) ? obj.financials : [];
  const annualCount = rawFinancials.filter((f) => {
    const rec = (f ?? {}) as Record<string, unknown>;
    return String(rec.Type ?? rec.type ?? "").toLowerCase().includes("annual");
  }).length;
  const quarterlyCount = rawFinancials.filter((f) => {
    const rec = (f ?? {}) as Record<string, unknown>;
    return (
      String(rec.Type ?? rec.type ?? "").toLowerCase().includes("interim") ||
      String(rec.Type ?? rec.type ?? "").toLowerCase().includes("quarter")
    );
  }).length;
  const hasBalanceSheet = rawFinancials.some((f) => {
    const sf = ((f ?? {}) as Record<string, unknown>).stockFinancialMap as Record<string, unknown> | undefined;
    return Boolean(sf && (sf.BAL || sf.balanceSheet));
  });
  const hasCashFlow = rawFinancials.some((f) => {
    const sf = ((f ?? {}) as Record<string, unknown>).stockFinancialMap as Record<string, unknown> | undefined;
    return Boolean(sf && (sf.CAS || sf.cashFlow));
  });

  const flatMetrics = buildFlatMetricsMap(obj.keyMetrics, obj.stockDetailsReusableData);
  const shareholdingExtracted = extractShareholdingFromIndiaApi(
    obj.shareholding ?? obj.shareholdingPattern,
  );

  const snapshot: IndiaApiFinancialSnapshot = {
    annual_periods_count: annualCount,
    quarterly_periods_count: quarterlyCount,
    has_balance_sheet: hasBalanceSheet,
    has_cash_flow: hasCashFlow,
    pe_ratio: extractKeyMetricNumber(flatMetrics, [
      "pPerEBasicExcludingExtraordinaryItemsTTM",
      "pperebasicexcludingextraordinaryitemsttm",
      "peRatio",
      "peratio",
      "pe",
      "priceToEarnings",
      "pricetoearnings",
      "pE",
    ]),
    pb_ratio: extractKeyMetricNumber(flatMetrics, [
      "priceToBook",
      "pricetobook",
      "priceToBookMostRecentQuarter",
      "pricetobookmostrecentquarter",
      "pb",
      "pB",
      "pbRatio",
      "pbratio",
    ]),
    roe_pct: extractKeyMetricNumber(flatMetrics, [
      "returnOnAverageEquityTrailing12Month",
      "returnonaverageequitytrailing12month",
      "returnOnEquity",
      "returnonequity",
      "returnonaverageequity5yearaverage",
      "roe",
      "roePct",
    ]),
    roce_pct: extractKeyMetricNumber(flatMetrics, [
      "returnOnCapitalEmployed",
      "returnoncapitalemployed",
      "returnOnInvestmentTrailing12Month",
      "returnoninvestmenttrailing12month",
      "roce",
      "rocePct",
    ]),
    dividend_yield_pct: extractKeyMetricNumber(flatMetrics, [
      "dividendYieldIndicatedAnnualDividend",
      "dividendyieldindicatedannualdividend",
      "currentDividendYieldCommonStockPrimaryIssueLTM",
      "currentdividendyieldcommonstockprimaryissueltm",
      "dividendYield",
      "dividendyield",
    ]),
    market_cap_cr: extractKeyMetricNumber(flatMetrics, [
      "marketCap",
      "marketcap",
      "marketCapitalization",
      "marketcapitalization",
    ]),
    promoter_holding_pct: shareholdingExtracted.promoter_holding_pct,
    fii_holding_pct: shareholdingExtracted.fii_holding_pct,
    dii_holding_pct: shareholdingExtracted.dii_holding_pct,
  };

  const corporateEvents = extractCorporateEventsFromIndiaApi(
    obj.stockCorporateActionData,
    obj.corporateActions,
    obj.upcomingEvents,
  );

  const rawTech = Array.isArray(obj.stockTechnicalData) ? obj.stockTechnicalData : [];
  const technicalMovingAverages = rawTech
    .slice(0, 8)
    .map((t) => {
      const rec = (t ?? {}) as Record<string, unknown>;
      const days = parseNum(rec.days);
      if (days === null || days <= 0) return null;
      return {
        days,
        bse_price: parseNum(rec.bsePrice),
        nse_price: parseNum(rec.nsePrice),
      };
    })
    .filter(
      (x): x is { days: number; bse_price: number | null; nse_price: number | null } => x !== null,
    );

  const rawRisk =
    obj.riskMeter && typeof obj.riskMeter === "object" && !Array.isArray(obj.riskMeter)
      ? (obj.riskMeter as Record<string, unknown>)
      : null;
  const riskMeter =
    rawRisk && (typeof rawRisk.categoryName === "string" || parseNum(rawRisk.stdDev) !== null)
      ? {
          category: typeof rawRisk.categoryName === "string" ? rawRisk.categoryName.trim() : null,
          std_dev: parseNum(rawRisk.stdDev),
        }
      : null;

  const keyUtilizationStatus: Record<string, { utilized: boolean; reason: string }> = {
    tickerId: { utilized: tickerId !== null, reason: "Identity verification & ticker reference" },
    companyName: { utilized: companyName !== null, reason: "Canonical company name & identity match" },
    industry: { utilized: industry !== null, reason: "Sector/industry classification" },
    companyProfile: { utilized: Boolean(nseCode || bseCode || peerNames.length > 0), reason: "NSE/BSE exchange codes & peer universe" },
    currentPrice: { utilized: nsePrice !== null || bsePrice !== null, reason: "Live NSE/BSE market quotations" },
    stockTechnicalData: { utilized: technicalMovingAverages.length > 0, reason: "NSE/BSE moving-average technical levels" },
    percentChange: { utilized: percentChange !== null, reason: "Daily session price change %" },
    yearHigh: { utilized: week52High !== null, reason: "52-week high reference" },
    yearLow: { utilized: week52Low !== null, reason: "52-week low reference" },
    financials: { utilized: annualCount > 0 || quarterlyCount > 0 || hasBalanceSheet || hasCashFlow, reason: "Annual/quarterly P&L, balance sheet & cash flow periods" },
    keyMetrics: {
      utilized:
        snapshot.pe_ratio !== null ||
        snapshot.pb_ratio !== null ||
        snapshot.roe_pct !== null ||
        snapshot.roce_pct !== null ||
        snapshot.dividend_yield_pct !== null ||
        snapshot.market_cap_cr !== null,
      reason: "Extracted valuation & profitability ratios (P/E, P/B, ROE, ROCE, yield, market cap)",
    },
    stockDetailsReusableData: {
      utilized:
        snapshot.pe_ratio !== null ||
        snapshot.market_cap_cr !== null ||
        nsePrice !== null ||
        peerNames.length > 0,
      reason: "Merged into flat ratio & quote snapshot",
    },
    analystView: { utilized: analystConsensus !== null, reason: "Street analyst rating distribution & consensus" },
    recosBar: { utilized: analystConsensus !== null, reason: "Analyst recommendation mean & coverage count" },
    riskMeter: { utilized: riskMeter !== null, reason: "Volatility / risk-meter classification" },
    shareholding: {
      utilized:
        snapshot.promoter_holding_pct !== null ||
        snapshot.fii_holding_pct !== null ||
        snapshot.dii_holding_pct !== null,
      reason: "Promoter / FII / DII ownership pattern",
    },
    stockCorporateActionData: {
      utilized: corporateEvents.length > 0,
      reason: "Dividends, bonuses, splits, rights & board meetings",
    },
    recentNews: { utilized: recentNews.length > 0, reason: "HTML-sanitized real-time issuer news headlines" },
    futureExpiryDates: { utilized: false, reason: "Derivatives F&O expiry dates — intentionally excluded from fundamental equity scoring" },
    futureOverviewData: { utilized: false, reason: "Derivatives futures snapshot — intentionally excluded from fundamental equity valuation" },
    initialStockFinancialData: { utilized: false, reason: "Abbreviated financial preview — superseded by full audited financials & Screener schedules" },
    stockFinancialData: { utilized: false, reason: "Duplicate summary financial block — superseded by full multi-period financials & Screener audited statements" },
  };

  const utilizedFieldKeys: string[] = [];
  const unutilizedFieldKeys: Array<{ key: string; reason: string }> = [];
  for (const key of receivedFieldKeys) {
    const info = keyUtilizationStatus[key];
    if (info?.utilized) {
      utilizedFieldKeys.push(key);
    } else {
      unutilizedFieldKeys.push({
        key,
        reason: info?.reason ?? "Auxiliary/unmapped upstream field not required by deterministic financial scoring",
      });
    }
  }

  const utilizedFields = utilizedFieldKeys.length;
  const ok = nsePrice !== null || bsePrice !== null || recentNews.length > 0 || annualCount > 0;

  return {
    ok,
    provider_priority: "primary_subscribed",
    plan_tier: planTier,
    status: ok ? "enriched" : "unavailable",
    http_status: httpStatus,
    latency_ms: latencyMs,
    source_url: sourceUrl,
    cache_hit: false,
    coalesced_hit: false,
    cached_at: new Date().toISOString(),
    cache_ttl_sec: getIndiaApiPlanConfig().fundamentals_ttl_sec,
    freshness_tier: ok ? "live" : "none",
    credits_consumed: 1,
    ticker_id: tickerId,
    percent_change: percentChange,
    nse_price: nsePrice,
    bse_price: bsePrice,
    week_52_high: week52High,
    week_52_low: week52Low,
    company_name: companyName,
    industry,
    analyst_consensus: analystConsensus,
    analyst_count: analystCount,
    recent_news: recentNews,
    peer_names: peerNames,
    corporate_events: corporateEvents,
    technical_moving_averages: technicalMovingAverages,
    risk_meter: riskMeter,
    financial_snapshot: snapshot,
    fields_received_count: receivedCount,
    fields_utilized_count: utilizedFields,
    fields_rejected_count: 0,
    received_field_keys: receivedFieldKeys,
    utilized_field_keys: utilizedFieldKeys,
    unutilized_field_keys: unutilizedFieldKeys,
    note: `IndiaAPI (${planTier} plan) primary retrieval succeeded (NSE=${nsePrice ?? "N/A"}, BSE=${bsePrice ?? "N/A"}, ${utilizedFields}/${receivedCount} top-level fields utilized, ${recentNews.length} news, ${corporateEvents.length} corporate events, ${latencyMs}ms).`,
  };
}

function makeInactiveEnrichment(options: {
  status: IndiaApiEnrichment["status"];
  planTier: IndiaApiPlanTier;
  httpStatus: number | null;
  latencyMs: number;
  sourceUrl: string | null;
  note: string;
  creditsConsumed?: number;
}): IndiaApiEnrichment {
  return {
    ok: false,
    provider_priority: "primary_subscribed",
    plan_tier: options.planTier,
    status: options.status,
    http_status: options.httpStatus,
    latency_ms: options.latencyMs,
    source_url: options.sourceUrl,
    cache_hit: false,
    coalesced_hit: false,
    cached_at: null,
    cache_ttl_sec: null,
    freshness_tier: "none",
    credits_consumed: options.creditsConsumed ?? 0,
    ticker_id: null,
    percent_change: null,
    nse_price: null,
    bse_price: null,
    week_52_high: null,
    week_52_low: null,
    company_name: null,
    industry: null,
    analyst_consensus: null,
    analyst_count: null,
    recent_news: [],
    peer_names: [],
    corporate_events: [],
    technical_moving_averages: [],
    risk_meter: null,
    financial_snapshot: null,
    fields_received_count: 0,
    fields_utilized_count: 0,
    fields_rejected_count: 0,
    received_field_keys: [],
    utilized_field_keys: [],
    unutilized_field_keys: [],
    note: options.note,
  };
}

/**
 * Fetches live IndiaAPI primary stock data when `INDIANAPI_API_KEY` (or `DSP_FINANCIAL_STATEMENT_API_KEY`)
 * is configured on the server.
 *
 * Free-Plan Optimizations:
 * 1. Freshness-tiered caching (quote TTL vs fundamentals TTL; conserves quote refreshes on Free Plan).
 * 2. In-flight request coalescing (concurrent callers for the same ticker share 1 HTTP request).
 * 3. Pre-flight daily/monthly credit budget & quota guard with automatic fallback activation.
 * 4. Upstream rate-limit header capture and zero auto-upgrade guarantees.
 */
export async function fetchIndiaApiEnrichment(
  symbol: string,
  expectedCompanyName?: string | null,
  options?: { bypassCache?: boolean },
): Promise<IndiaApiEnrichment> {
  const config = getIndiaApiPlanConfig();
  const apiKey = getConfiguredApiKey();
  const cleanSymbol = symbol.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, "");
  const sourceUrl = `${config.base_url}/stock?name=${encodeURIComponent(cleanSymbol)}`;
  const bypassCache = Boolean(options?.bypassCache);

  if (!config.enabled || !config.access_authorized) {
    fallbackActivations += 1;
    return makeInactiveEnrichment({
      status: "not_configured",
      planTier: config.plan_tier,
      httpStatus: null,
      latencyMs: 0,
      sourceUrl: null,
      note: !config.enabled
        ? "IndiaAPI disabled by DSP_INDIANAPI_ENABLED=false; fallback providers active."
        : "IndiaAPI access not authorized (DSP_INDIANAPI_ACCESS_AUTHORIZED=false); fallback providers active.",
    });
  }

  if (!apiKey) {
    fallbackActivations += 1;
    return makeInactiveEnrichment({
      status: "not_configured",
      planTier: config.plan_tier,
      httpStatus: null,
      latencyMs: 0,
      sourceUrl: null,
      note: `IndiaAPI (${config.plan_tier} plan, ${config.base_url}) awaiting server-side DSP_INDIANAPI_API_KEY / INDIANAPI_API_KEY activation; falling back transparently to Screener.in, Yahoo Finance v8 & authorized sources.`,
    });
  }

  const now = Date.now();
  // Step 1: Freshness-tiered cache check (unless explicit uncached verification requested)
  if (!bypassCache) {
    const cached = enrichmentCache.get(cleanSymbol);
    if (cached) {
      const withinQuoteFreshness = cached.quoteExpiresAt > now;
      const withinFundamentalsFreshness = cached.fundamentalsExpiresAt > now;
      if (withinQuoteFreshness || (config.conserve_quote_refreshes && withinFundamentalsFreshness)) {
        cacheHits += 1;
        return {
          ...cached.data,
          cache_hit: true,
          coalesced_hit: false,
          latency_ms: 0,
          credits_consumed: 0,
          freshness_tier: withinQuoteFreshness ? "quote_fresh" : "fundamentals_cached",
          note: `IndiaAPI (${config.plan_tier} plan) served from ${withinQuoteFreshness ? "quote-fresh" : "fundamentals-cached"} cache (0 credits consumed; ${cached.data.fields_utilized_count ?? 0} fields reused across all 68 agents).`,
        };
      }
    }

    // Step 2: In-flight request coalescing — never issue duplicate concurrent requests for the same ticker
    const inflight = inFlightStockRequests.get(cleanSymbol);
    if (inflight) {
      coalescedDuplicatesAvoided += 1;
      const shared = await inflight;
      return {
        ...shared,
        coalesced_hit: true,
        credits_consumed: 0,
        note: `${shared.note} [Coalesced in-flight request — 0 extra credits consumed]`,
      };
    }
  }

  // Step 3: Cooldown & local/upstream credit budget guard
  if (cooldownUntil > now) {
    fallbackActivations += 1;
    return makeInactiveEnrichment({
      status: quotaExhausted ? "quota_exhausted" : "cooldown",
      planTier: config.plan_tier,
      httpStatus: lastHttpStatus,
      latencyMs: 0,
      sourceUrl,
      note: `IndiaAPI ${quotaExhausted ? "quota exhausted" : "cooldown active"} (${cooldownReason ?? "rate/auth limit"}); alternative sources active without auto-upgrade.`,
    });
  }

  const budgetCheck = checkLocalBudgetAvailable(config);
  if (!budgetCheck.allowed) {
    quotaExhausted = true;
    fallbackActivations += 1;
    lastError = budgetCheck.reason;
    return makeInactiveEnrichment({
      status: "quota_exhausted",
      planTier: config.plan_tier,
      httpStatus: lastHttpStatus,
      latencyMs: 0,
      sourceUrl,
      note: budgetCheck.reason ?? "IndiaAPI credit quota exhausted; fallback providers active.",
    });
  }

  const executeFetch = async (): Promise<IndiaApiEnrichment> => {
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    try {
      rolloverUsageCountersIfNeeded();
      requestsMadeTotal += 1;
      requestsMadeToday += 1;
      requestsMadeMonth += 1;
      endpointUsageCounts["/stock"] = (endpointUsageCounts["/stock"] ?? 0) + 1;

      const res = await fetch(sourceUrl, {
        headers: {
          "X-Api-Key": apiKey,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: controller.signal,
      });
      const latencyMs = Date.now() - t0;
      lastHttpStatus = res.status;
      lastCheckedAt = new Date().toISOString();
      extractRateLimitHeaders(res.headers);
      externalQuotaLedgerAdapter?.recordCreditUsage({
        endpoint: "/stock",
        symbol: cleanSymbol,
        credits: 1,
        day_key: usageDayKey,
        month_key: usageMonthKey,
        upstream_remaining: upstreamRateLimitRemaining,
        upstream_limit: upstreamRateLimitLimit,
        recorded_at: lastCheckedAt,
      });

      if (res.status === 401 || res.status === 403) {
        authFailed = true;
        cooldownUntil = Date.now() + config.cooldown_auth_sec * 1000;
        cooldownReason = `HTTP ${res.status} authentication rejected`;
        lastError = cooldownReason;
        fallbackActivations += 1;
        return makeInactiveEnrichment({
          status: "cooldown",
          planTier: config.plan_tier,
          httpStatus: res.status,
          latencyMs,
          sourceUrl,
          creditsConsumed: 1,
          note: `IndiaAPI authentication failed with HTTP ${res.status}; ${Math.round(config.cooldown_auth_sec / 60)}-minute cooldown activated and fallback providers active.`,
        });
      }

      if (res.status === 402 || res.status === 429) {
        quotaExhausted = true;
        cooldownUntil = Date.now() + config.cooldown_quota_sec * 1000;
        cooldownReason = `HTTP ${res.status} quota/rate limit reached`;
        lastError = cooldownReason;
        fallbackActivations += 1;
        return makeInactiveEnrichment({
          status: "quota_exhausted",
          planTier: config.plan_tier,
          httpStatus: res.status,
          latencyMs,
          sourceUrl,
          creditsConsumed: 1,
          note: `IndiaAPI ${config.plan_tier} plan quota/rate limit reached (HTTP ${res.status}); automatic fallback to Screener.in & Yahoo Finance v8 engaged (auto-upgrade disabled).`,
        });
      }

      if (res.status !== 200) {
        lastError = `HTTP ${res.status}`;
        fallbackActivations += 1;
        return makeInactiveEnrichment({
          status: "unavailable",
          planTier: config.plan_tier,
          httpStatus: res.status,
          latencyMs,
          sourceUrl,
          creditsConsumed: 1,
          note: `IndiaAPI returned HTTP ${res.status} for ${cleanSymbol}; fallback providers active.`,
        });
      }

      const rawJson = JSON.parse(await res.text());
      const normalized = normalizeIndiaApiStockResponse({
        requestedSymbol: cleanSymbol,
        expectedCompanyName,
        rawJson,
        httpStatus: res.status,
        latencyMs,
        sourceUrl,
        planTier: config.plan_tier,
      });

      if (normalized.status === "quota_exhausted") {
        quotaExhausted = true;
        cooldownUntil = Date.now() + config.cooldown_quota_sec * 1000;
        cooldownReason = normalized.note;
        lastError = normalized.note;
        fallbackActivations += 1;
        return normalized;
      }

      if (normalized.ok) {
        authFailed = false;
        quotaExhausted = false;
        lastError = null;
        everLiveVerified = true;
        lastVerifiedAt = new Date().toISOString();
        const nowMs = Date.now();
        if (enrichmentCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = enrichmentCache.keys().next().value;
          if (oldestKey) enrichmentCache.delete(oldestKey);
        }
        enrichmentCache.set(cleanSymbol, {
          fetchedAtMs: nowMs,
          quoteExpiresAt: nowMs + config.quote_ttl_sec * 1000,
          fundamentalsExpiresAt: nowMs + config.fundamentals_ttl_sec * 1000,
          data: normalized,
        });
      } else {
        lastError = normalized.note;
        fallbackActivations += 1;
      }
      return normalized;
    } catch (err) {
      const msg = err instanceof Error ? `IndiaAPI request failed: ${err.message}` : "IndiaAPI unreachable.";
      lastError = msg;
      lastCheckedAt = new Date().toISOString();
      fallbackActivations += 1;
      return makeInactiveEnrichment({
        status: "unavailable",
        planTier: config.plan_tier,
        httpStatus: null,
        latencyMs: Date.now() - t0,
        sourceUrl,
        note: `${msg} Falling back transparently to Screener.in & authorized sources.`,
      });
    } finally {
      clearTimeout(timer);
      inFlightStockRequests.delete(cleanSymbol);
    }
  };

  const task = executeFetch();
  if (!bypassCache) {
    inFlightStockRequests.set(cleanSymbol, task);
  }
  return task;
}

/**
 * Fetches historical daily price series from IndiaAPI `/historical_data` ONLY when:
 * - `INDIANAPI_API_KEY` is configured, AND
 * - `enable_historical_endpoint` is enabled for the active plan tier (false by default on Free Plan
 *   to conserve limited free credits while Yahoo Finance v8 serves adjusted daily bars for free).
 * Upgrading `INDIANAPI_PLAN_TIER` to `starter`/`pro`/`enterprise` or setting
 * `INDIANAPI_ENABLE_HISTORICAL_ENDPOINT=true` activates this automatically with zero code changes.
 */
export async function fetchIndiaApiHistoricalPrices(
  symbol: string,
  period: "1yr" | "3yr" | "5yr" = "3yr",
  options?: { bypassCache?: boolean },
): Promise<IndiaApiHistoricalPriceResult> {
  const config = getIndiaApiPlanConfig();
  const apiKey = getConfiguredApiKey();
  const cleanSymbol = symbol.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, "");
  const sourceUrl = `${config.base_url}/historical_data?stock_name=${encodeURIComponent(cleanSymbol)}&period=${period}&filter=price`;
  const bypassCache = Boolean(options?.bypassCache);

  if (!apiKey) {
    return {
      ok: false,
      status: "not_configured",
      http_status: null,
      latency_ms: 0,
      source_url: null,
      cache_hit: false,
      credits_consumed: 0,
      points: [],
      note: "INDIANAPI_API_KEY not configured; IndiaAPI historical price endpoint inactive.",
    };
  }

  // Free-Plan Credit Conservation: skip /historical_data unless enabled via plan config/env override
  if (!config.enable_historical_endpoint) {
    conservedEndpointSkips += 1;
    return {
      ok: false,
      status: "conserved_free_plan",
      http_status: null,
      latency_ms: 0,
      source_url: null,
      cache_hit: false,
      credits_consumed: 0,
      points: [],
      note: `IndiaAPI /historical_data conserved on ${config.plan_tier} plan (0 credits spent); Yahoo Finance v8 adjusted daily series used.`,
    };
  }

  const now = Date.now();
  const cacheKey = `${cleanSymbol}:${period}`;
  if (!bypassCache) {
    const cached = historyCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      cacheHits += 1;
      return { ...cached.data, cache_hit: true, latency_ms: 0, credits_consumed: 0 };
    }
    const inflight = inFlightHistoryRequests.get(cacheKey);
    if (inflight) {
      coalescedDuplicatesAvoided += 1;
      const shared = await inflight;
      return { ...shared, credits_consumed: 0 };
    }
  }

  if (cooldownUntil > now) {
    fallbackActivations += 1;
    return {
      ok: false,
      status: quotaExhausted ? "quota_exhausted" : "cooldown",
      http_status: lastHttpStatus,
      latency_ms: 0,
      source_url: sourceUrl,
      cache_hit: false,
      credits_consumed: 0,
      points: [],
      note: `IndiaAPI ${quotaExhausted ? "quota exhausted" : "cooldown active"} (${cooldownReason ?? "rate/auth limit"}).`,
    };
  }

  const budgetCheck = checkLocalBudgetAvailable(config);
  if (!budgetCheck.allowed) {
    quotaExhausted = true;
    fallbackActivations += 1;
    return {
      ok: false,
      status: "quota_exhausted",
      http_status: lastHttpStatus,
      latency_ms: 0,
      source_url: sourceUrl,
      cache_hit: false,
      credits_consumed: 0,
      points: [],
      note: budgetCheck.reason ?? "IndiaAPI credit quota exhausted; Yahoo Finance v8 fallback active.",
    };
  }

  const executeHistoryFetch = async (): Promise<IndiaApiHistoricalPriceResult> => {
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6_000);
    try {
      rolloverUsageCountersIfNeeded();
      requestsMadeTotal += 1;
      requestsMadeToday += 1;
      requestsMadeMonth += 1;
      endpointUsageCounts["/historical_data"] = (endpointUsageCounts["/historical_data"] ?? 0) + 1;

      const res = await fetch(sourceUrl, {
        headers: { "X-Api-Key": apiKey, Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      const latencyMs = Date.now() - t0;
      lastHttpStatus = res.status;
      lastCheckedAt = new Date().toISOString();
      extractRateLimitHeaders(res.headers);

      if (res.status === 401 || res.status === 403) {
        authFailed = true;
        cooldownUntil = Date.now() + config.cooldown_auth_sec * 1000;
        cooldownReason = `HTTP ${res.status} authentication rejected`;
        lastError = cooldownReason;
        fallbackActivations += 1;
        return {
          ok: false,
          status: "cooldown",
          http_status: res.status,
          latency_ms: latencyMs,
          source_url: sourceUrl,
          cache_hit: false,
          credits_consumed: 1,
          points: [],
          note: `IndiaAPI historical_data returned HTTP ${res.status}; cooldown activated.`,
        };
      }

      if (res.status === 402 || res.status === 429) {
        quotaExhausted = true;
        cooldownUntil = Date.now() + config.cooldown_quota_sec * 1000;
        cooldownReason = `HTTP ${res.status} quota/rate limit reached`;
        lastError = cooldownReason;
        fallbackActivations += 1;
        return {
          ok: false,
          status: "quota_exhausted",
          http_status: res.status,
          latency_ms: latencyMs,
          source_url: sourceUrl,
          cache_hit: false,
          credits_consumed: 1,
          points: [],
          note: `IndiaAPI historical_data hit quota limit (HTTP ${res.status}); Yahoo Finance v8 fallback active.`,
        };
      }

      if (res.status !== 200) {
        fallbackActivations += 1;
        return {
          ok: false,
          status: "unavailable",
          http_status: res.status,
          latency_ms: latencyMs,
          source_url: sourceUrl,
          cache_hit: false,
          credits_consumed: 1,
          points: [],
          note: `IndiaAPI historical_data returned HTTP ${res.status}.`,
        };
      }

      const raw = JSON.parse(await res.text()) as {
        datasets?: Array<{ metric?: string; values?: Array<[string, string | number]> }>;
      };
      const priceDataset =
        raw?.datasets?.find((d) => /price|close/i.test(String(d.metric ?? ""))) ?? raw?.datasets?.[0];
      const points: DatedPricePoint[] = [];
      for (const pair of priceDataset?.values ?? []) {
        const dateStr = typeof pair?.[0] === "string" ? pair[0].slice(0, 10) : "";
        const close = parseNum(pair?.[1]);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) && close !== null && close > 0) {
          points.push({ date: dateStr, close });
        }
      }

      const result: IndiaApiHistoricalPriceResult = {
        ok: points.length >= 20,
        status: points.length >= 20 ? "fetched" : "unavailable",
        http_status: res.status,
        latency_ms: latencyMs,
        source_url: sourceUrl,
        cache_hit: false,
        credits_consumed: 1,
        points,
        note:
          points.length >= 20
            ? `IndiaAPI /historical_data returned ${points.length} daily closes in ${latencyMs}ms.`
            : `IndiaAPI /historical_data returned insufficient points (${points.length}).`,
      };
      if (result.ok) {
        everLiveVerified = true;
        lastVerifiedAt = new Date().toISOString();
        if (historyCache.size >= MAX_CACHE_ENTRIES) {
          const oldest = historyCache.keys().next().value;
          if (oldest) historyCache.delete(oldest);
        }
        historyCache.set(cacheKey, {
          fetchedAtMs: Date.now(),
          expiresAt: Date.now() + config.historical_ttl_sec * 1000,
          data: result,
        });
      }
      return result;
    } catch (err) {
      fallbackActivations += 1;
      return {
        ok: false,
        status: "unavailable",
        http_status: null,
        latency_ms: Date.now() - t0,
        source_url: sourceUrl,
        cache_hit: false,
        credits_consumed: 0,
        points: [],
        note: err instanceof Error ? `IndiaAPI historical fetch error: ${err.message}` : "IndiaAPI historical fetch failed.",
      };
    } finally {
      clearTimeout(timer);
      inFlightHistoryRequests.delete(cacheKey);
    }
  };

  const task = executeHistoryFetch();
  if (!bypassCache) {
    inFlightHistoryRequests.set(cacheKey, task);
  }
  return task;
}

/**
 * Pure field-level multi-provider routing & reconciliation matrix across all 12
 * institutional Indian financial data domains.
 */
export function buildFieldLevelProviderRouting(options: {
  exchange: string;
  assetClass: string;
  indiaApi: IndiaApiEnrichment | null;
  hasScreenerStatements: boolean;
  hasScreenerQuarters: boolean;
  hasScreenerShareholding: boolean;
  hasScreenerPeers: boolean;
  hasExchangeAnnouncements: boolean;
  hasHistoricalPrices: boolean;
  historicalSource: string | null;
  hasSecEdgar: boolean;
  hasMfapi: boolean;
}): FieldLevelProviderRoutingReport {
  const isUs = /^(NASDAQ|NYSE|AMEX|US)$/i.test(options.exchange);
  const isMf = options.assetClass === "mutual_fund";
  const ia = options.indiaApi;
  const iaOk = Boolean(ia?.ok);
  const iaSnap = ia?.financial_snapshot ?? null;

  const makeRoute = (
    domain: IndiaApiDataDomain,
    configuredPrimary: string,
    iaHasField: boolean,
    fallbackSource: string | null,
    reconciliationNote: string,
  ): FieldProviderRouteRecord => {
    if (configuredPrimary === "indianapi_in" && iaOk && iaHasField) {
      return {
        domain,
        configured_primary: configuredPrimary,
        actual_source: "indianapi_in",
        fallback_used: false,
        status: "live_primary",
        reconciliation_note: reconciliationNote,
      };
    }
    if (fallbackSource) {
      const isDirectPrimary = configuredPrimary === fallbackSource;
      return {
        domain,
        configured_primary: configuredPrimary,
        actual_source: fallbackSource,
        fallback_used: !isDirectPrimary,
        status: isDirectPrimary ? "live_primary" : "live_fallback",
        reconciliation_note: reconciliationNote,
      };
    }
    return {
      domain,
      configured_primary: configuredPrimary,
      actual_source: "unavailable",
      fallback_used: true,
      status: "unavailable",
      reconciliation_note: reconciliationNote,
    };
  };

  const indianPrimary = isMf ? "mfapi_amfi" : isUs ? "sec_edgar" : "indianapi_in";
  const routes: FieldProviderRouteRecord[] = [
    makeRoute(
      "market_quotes",
      indianPrimary,
      Boolean(ia?.nse_price || ia?.bse_price),
      isMf
        ? options.hasMfapi ? "mfapi_amfi" : null
        : isUs
          ? options.historicalSource ?? (options.hasSecEdgar ? "sec_edgar" : null)
          : options.hasScreenerStatements
            ? "screener_in"
            : options.historicalSource,
      iaOk && (ia?.nse_price || ia?.bse_price)
        ? `Live NSE/BSE quote from IndiaAPI (${ia?.cache_hit ? "freshness-cached" : "live single-call"}) reconciled with exchange reference.`
        : isMf
          ? "AMFI daily NAV served directly from mfapi.in."
          : isUs
            ? "US market quote served via Yahoo Finance / SEC EDGAR."
            : ia?.status === "quota_exhausted"
              ? "IndiaAPI quota exhausted; routed automatically to Screener.in / Yahoo Finance live quote fallback."
              : "INDIANAPI_API_KEY inactive; routed to Screener.in / Yahoo Finance live quote fallback.",
    ),
    makeRoute(
      "historical_prices",
      isMf ? "mfapi_amfi" : isUs ? "yahoo_finance_v8" : "indianapi_in",
      options.historicalSource === "indianapi_in",
      options.hasHistoricalPrices ? (options.historicalSource ?? "yahoo_finance_v8") : isMf && options.hasMfapi ? "mfapi_amfi" : null,
      options.hasHistoricalPrices
        ? `Corporate-action-adjusted daily price history sourced via ${options.historicalSource ?? "yahoo_finance_v8"} (Free Plan conserves IndiaAPI /historical_data credits).`
        : isMf
          ? "Historical daily NAV history sourced via AMFI MFAPI."
          : "Historical daily price feed unavailable for this symbol.",
    ),
    makeRoute(
      "annual_statements",
      indianPrimary,
      Boolean(iaSnap && iaSnap.annual_periods_count > 0),
      isUs ? (options.hasSecEdgar ? "sec_edgar" : null) : options.hasScreenerStatements ? "screener_in" : null,
      iaSnap && iaSnap.annual_periods_count > 0
        ? "Annual P&L statements received from IndiaAPI and cross-checked with audited Screener filings."
        : isUs
          ? "US GAAP 10-K annual statements from SEC EDGAR XBRL."
          : options.hasScreenerStatements
            ? "Fallback to Screener.in audited multi-year consolidated statements."
            : "Annual statements not applicable or unavailable.",
    ),
    makeRoute(
      "quarterly_statements",
      indianPrimary,
      Boolean(iaSnap && iaSnap.quarterly_periods_count > 0),
      options.hasScreenerQuarters ? "screener_in" : isUs && options.hasSecEdgar ? "sec_edgar" : null,
      iaSnap && iaSnap.quarterly_periods_count > 0
        ? "Quarterly statements received from IndiaAPI."
        : options.hasScreenerQuarters
          ? "Fallback to Screener.in trailing 8-quarter results."
          : "Quarterly statements unavailable for this instrument.",
    ),
    makeRoute(
      "balance_sheet",
      indianPrimary,
      Boolean(iaSnap?.has_balance_sheet),
      isUs ? (options.hasSecEdgar ? "sec_edgar" : null) : options.hasScreenerStatements ? "screener_in" : null,
      iaSnap?.has_balance_sheet
        ? "Balance sheet schedules from IndiaAPI."
        : isUs
          ? "SEC EDGAR XBRL balance sheet facts."
          : options.hasScreenerStatements
            ? "Fallback to Screener.in audited balance sheet + borrowing/cash schedules."
            : "Balance sheet unavailable for this instrument.",
    ),
    makeRoute(
      "cash_flow",
      indianPrimary,
      Boolean(iaSnap?.has_cash_flow),
      isUs ? (options.hasSecEdgar ? "sec_edgar" : null) : options.hasScreenerStatements ? "screener_in" : null,
      iaSnap?.has_cash_flow
        ? "Cash-flow statement from IndiaAPI."
        : isUs
          ? "SEC EDGAR XBRL cash-flow facts."
          : options.hasScreenerStatements
            ? "Fallback to Screener.in OCF/CFI/CFF cash-flow schedules."
            : "Cash-flow statement unavailable for this instrument.",
    ),
    makeRoute(
      "financial_ratios",
      indianPrimary,
      Boolean(iaSnap && (iaSnap.pe_ratio !== null || iaSnap.roe_pct !== null)),
      isUs ? (options.hasSecEdgar ? "deterministic_engine" : null) : options.hasScreenerStatements ? "screener_in+deterministic_engine" : null,
      "Deterministic ratio engine computes and reconciles P/E, P/B, ROE, ROCE, FCF yield & leverage from audited statements.",
    ),
    makeRoute(
      "shareholding",
      indianPrimary,
      Boolean(iaSnap && iaSnap.promoter_holding_pct !== null),
      options.hasScreenerShareholding ? "screener_in" : null,
      iaSnap && iaSnap.promoter_holding_pct !== null
        ? "Shareholding pattern from IndiaAPI."
        : options.hasScreenerShareholding
          ? "Fallback to Screener.in quarterly promoter/FII/DII shareholding table."
          : "Shareholding pattern unavailable for this instrument.",
    ),
    makeRoute(
      "peer_comparison",
      indianPrimary,
      Boolean(ia && ia.peer_names.length > 0),
      options.hasScreenerPeers ? "screener_in" : null,
      ia && ia.peer_names.length > 0
        ? "Peer universe enriched from IndiaAPI + Screener peer table."
        : options.hasScreenerPeers
          ? "Fallback to Screener.in sector peer comparison matrix."
          : "Peer comparison unavailable for this instrument.",
    ),
    makeRoute(
      "corporate_events",
      indianPrimary,
      Boolean(ia?.corporate_events && ia.corporate_events.length > 0),
      options.hasExchangeAnnouncements ? "bse_exchange_announcements" : null,
      ia?.corporate_events && ia.corporate_events.length > 0
        ? "Corporate actions sourced from IndiaAPI single-call /stock payload."
        : options.hasExchangeAnnouncements
          ? "Fallback to BSE corporate announcements indexed via Screener."
          : "Corporate events unavailable.",
    ),
    makeRoute(
      "financial_news",
      indianPrimary,
      Boolean(ia && ia.recent_news.length > 0),
      options.hasExchangeAnnouncements ? "bse_exchange_announcements" : null,
      ia && ia.recent_news.length > 0
        ? "Real-time issuer news sourced from IndiaAPI (HTML-sanitized headlines)."
        : options.hasExchangeAnnouncements
          ? iaOk
            ? "IndiaAPI returned no recent news articles; showing BSE exchange announcements."
            : "Real-time news unavailable or IndiaAPI inactive; showing BSE exchange announcements."
          : iaOk
            ? "IndiaAPI returned no recent news articles for this security."
            : "Real-time news unavailable (INDIANAPI_API_KEY not configured).",
    ),
    makeRoute(
      "analyst_consensus",
      indianPrimary,
      Boolean(ia?.analyst_consensus),
      null,
      ia?.analyst_consensus
        ? `Street analyst consensus sourced from IndiaAPI: ${ia.analyst_consensus}.`
        : ia?.status === "quota_exhausted"
          ? "Analyst consensus paused while IndiaAPI quota is exhausted."
          : iaOk
            ? "IndiaAPI active, but no analyst consensus ratings were returned for this security."
            : "Analyst consensus requires active INDIANAPI_API_KEY.",
    ),
  ];

  return {
    configured_indian_primary: "indianapi_in",
    india_api_active: iaOk,
    domains_served_by_india_api: routes.filter((r) => r.actual_source === "indianapi_in").length,
    domains_served_by_fallback: routes.filter((r) => r.status === "live_fallback").length,
    domains_unavailable: routes.filter((r) => r.status === "unavailable").length,
    routes,
  };
}

export type IndiaApiFieldMatrixStatus =
  | "received_and_utilized"
  | "received_but_unused"
  | "received_but_rejected"
  | "missing"
  | "unsupported"
  | "duplicate"
  | "conflicting"
  | "unverified";

export type IndiaApiFieldUtilizationMatrixRow = {
  field_name: string;
  domain: string;
  status: IndiaApiFieldMatrixStatus;
  reason: string;
};

export type IndiaApiFieldUtilizationMatrix = {
  provider: "indianapi_in";
  symbol: string;
  total_received_fields: number;
  utilized_count: number;
  unused_count: number;
  rejected_count: number;
  missing_or_unsupported_count: number;
  rows: IndiaApiFieldUtilizationMatrixRow[];
};

const EXPECTED_CORE_FIELDS: ReadonlyArray<{ key: string; domain: string }> = [
  { key: "companyName", domain: "identity" },
  { key: "industry", domain: "identity" },
  { key: "companyProfile", domain: "identity_and_peers" },
  { key: "currentPrice", domain: "market_quotes" },
  { key: "percentChange", domain: "market_quotes" },
  { key: "yearHigh", domain: "market_quotes" },
  { key: "yearLow", domain: "market_quotes" },
  { key: "stockDetailsReusableData", domain: "market_quotes_and_ratios" },
  { key: "keyMetrics", domain: "financial_ratios" },
  { key: "financials", domain: "financial_statements" },
  { key: "shareholding", domain: "shareholding" },
  { key: "analystView", domain: "analyst_consensus" },
  { key: "recosBar", domain: "analyst_consensus" },
  { key: "recentNews", domain: "financial_news" },
  { key: "stockCorporateActionData", domain: "corporate_events" },
  { key: "stockTechnicalData", domain: "technical_signals" },
  { key: "riskMeter", domain: "risk_profile" },
];

/**
 * Builds the Phase 4 Field Utilization Matrix classifying every received, unused,
 * rejected, missing, or unsupported field from an IndiaAPI `/stock` response.
 */
export function buildIndiaApiFieldUtilizationMatrix(
  symbol: string,
  enrichment: IndiaApiEnrichment | null,
): IndiaApiFieldUtilizationMatrix {
  if (!enrichment || !enrichment.ok) {
    const missingRows: IndiaApiFieldUtilizationMatrixRow[] = EXPECTED_CORE_FIELDS.map((f) => ({
      field_name: f.key,
      domain: f.domain,
      status: enrichment?.status === "identity_mismatch" ? "received_but_rejected" : "missing",
      reason:
        enrichment?.status === "identity_mismatch"
          ? "Rejected by security identity verification gate (symbol/company mismatch)."
          : enrichment?.note ?? "IndiaAPI payload unavailable for this security.",
    }));
    missingRows.push({
      field_name: "historical_data",
      domain: "historical_prices",
      status: "unsupported",
      reason: "Conserved on Free Plan (0 credits); adjusted daily history delegated to Yahoo Finance v8.",
    });
    return {
      provider: "indianapi_in",
      symbol,
      total_received_fields: 0,
      utilized_count: 0,
      unused_count: 0,
      rejected_count: enrichment?.status === "identity_mismatch" ? EXPECTED_CORE_FIELDS.length : 0,
      missing_or_unsupported_count: missingRows.length,
      rows: missingRows,
    };
  }

  const received = new Set(enrichment.received_field_keys ?? []);
  const utilized = new Set(enrichment.utilized_field_keys ?? []);
  const unusedReasons = new Map(
    (enrichment.unutilized_field_keys ?? []).map((u) => [u.key, u.reason]),
  );
  const rows: IndiaApiFieldUtilizationMatrixRow[] = [];

  for (const key of enrichment.received_field_keys ?? []) {
    const coreMeta = EXPECTED_CORE_FIELDS.find((f) => f.key === key);
    const domain = coreMeta?.domain ?? "auxiliary";
    if (utilized.has(key)) {
      rows.push({
        field_name: key,
        domain,
        status: "received_and_utilized",
        reason: "Parsed, validated against security identity, and populated into shared evidence store.",
      });
    } else if (/initialStockFinancialData|stockFinancialData/i.test(key)) {
      rows.push({
        field_name: key,
        domain: "financial_statements",
        status: "duplicate",
        reason:
          unusedReasons.get(key) ??
          "Duplicate/summary financial structure superseded by canonical `financials` array (INC/BAL/CAS).",
      });
    } else {
      rows.push({
        field_name: key,
        domain,
        status: "received_but_unused",
        reason:
          unusedReasons.get(key) ??
          "Derivatives/auxiliary field outside fundamental long-term equity research scope.",
      });
    }
  }

  for (const expected of EXPECTED_CORE_FIELDS) {
    if (!received.has(expected.key)) {
      rows.push({
        field_name: expected.key,
        domain: expected.domain,
        status: "missing",
        reason: `Field '${expected.key}' was absent in IndiaAPI /stock response for ${symbol}.`,
      });
    }
  }

  const cfg = getIndiaApiPlanConfig();
  if (!cfg.enable_historical_endpoint) {
    rows.push({
      field_name: "historical_data",
      domain: "historical_prices",
      status: "unsupported",
      reason: "Endpoint conserved on Free Plan (`INDIANAPI_ENABLE_HISTORICAL_ENDPOINT=false`); delegated to Yahoo Finance v8.",
    });
  }

  return {
    provider: "indianapi_in",
    symbol,
    total_received_fields: received.size,
    utilized_count: rows.filter((r) => r.status === "received_and_utilized").length,
    unused_count: rows.filter((r) => r.status === "received_but_unused" || r.status === "duplicate").length,
    rejected_count: rows.filter((r) => r.status === "received_but_rejected").length,
    missing_or_unsupported_count: rows.filter((r) => r.status === "missing" || r.status === "unsupported").length,
    rows,
  };
}

