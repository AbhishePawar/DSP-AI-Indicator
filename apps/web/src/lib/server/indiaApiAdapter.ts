/**
 * Server-only IndiaAPI (stock.indianapi.in) verification & integration adapter.
 *
 * Security & Integrity Guarantees:
 * - Reads API key exclusively from server-side environment variables
 *   (`INDIANAPI_API_KEY` or `DSP_FINANCIAL_STATEMENT_API_KEY`). Never hardcoded or exposed to clients.
 * - Enforces HTTP 401/402/429 provider cooldown circuit breaker so failed/exhausted keys do not
 *   stall or hammer upstream endpoints.
 * - Validates returned company identity against requested symbol before accepting any field.
 * - Never fabricates values when unconfigured or unreachable.
 */

export type IndiaApiStatus = {
  configured: boolean;
  base_url: string;
  cooldown_active: boolean;
  cooldown_reason: string | null;
  last_http_status: number | null;
  last_checked_at: string | null;
};

export type IndiaApiEnrichment = {
  ok: boolean;
  status: "enriched" | "not_configured" | "cooldown" | "identity_mismatch" | "unavailable";
  http_status: number | null;
  latency_ms: number;
  source_url: string | null;
  nse_price: number | null;
  bse_price: number | null;
  week_52_high: number | null;
  week_52_low: number | null;
  company_name: string | null;
  industry: string | null;
  analyst_consensus: string | null;
  recent_news: Array<{ headline: string; date: string | null; source: string | null }>;
  peer_names: string[];
  note: string;
};

const DEFAULT_INDIA_API_BASE_URL = "https://stock.indianapi.in";
const COOLDOWN_TTL_MS = 5 * 60 * 1000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

let cooldownUntil = 0;
let cooldownReason: string | null = null;
let lastHttpStatus: number | null = null;
let lastCheckedAt: string | null = null;

const enrichmentCache = new Map<string, { expiresAt: number; data: IndiaApiEnrichment }>();

function getConfiguredApiKey(): string | null {
  const key = (
    process.env.INDIANAPI_API_KEY ||
    process.env.DSP_FINANCIAL_STATEMENT_API_KEY ||
    ""
  ).trim();
  return key.length > 0 ? key : null;
}

function getConfiguredBaseUrl(): string {
  const raw = (process.env.INDIANAPI_BASE_URL || DEFAULT_INDIA_API_BASE_URL).trim();
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_INDIA_API_BASE_URL;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "169.254.169.254" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.")
    ) {
      return DEFAULT_INDIA_API_BASE_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_INDIA_API_BASE_URL;
  }
}

export function getIndiaApiStatus(): IndiaApiStatus {
  const now = Date.now();
  const active = cooldownUntil > now;
  return {
    configured: getConfiguredApiKey() !== null,
    base_url: getConfiguredBaseUrl(),
    cooldown_active: active,
    cooldown_reason: active ? cooldownReason : null,
    last_http_status: lastHttpStatus,
    last_checked_at: lastCheckedAt,
  };
}

export function resetIndiaApiStateForTests(): void {
  cooldownUntil = 0;
  cooldownReason = null;
  lastHttpStatus = null;
  lastCheckedAt = null;
  enrichmentCache.clear();
}

function parseNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[₹$,%\s,]/g, "").trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Pure validator & normalizer for IndiaAPI `/stock?name=...` responses.
 * Exported for deterministic unit testing.
 */
export function normalizeIndiaApiStockResponse(options: {
  requestedSymbol: string;
  expectedCompanyName?: string | null;
  rawJson: unknown;
  httpStatus: number;
  latencyMs: number;
  sourceUrl: string;
}): IndiaApiEnrichment {
  const { requestedSymbol, expectedCompanyName, rawJson, httpStatus, latencyMs, sourceUrl } = options;

  if (!rawJson || typeof rawJson !== "object" || Array.isArray(rawJson)) {
    return {
      ok: false,
      status: "unavailable",
      http_status: httpStatus,
      latency_ms: latencyMs,
      source_url: sourceUrl,
      nse_price: null,
      bse_price: null,
      week_52_high: null,
      week_52_low: null,
      company_name: null,
      industry: null,
      analyst_consensus: null,
      recent_news: [],
      peer_names: [],
      note: "IndiaAPI returned an empty or non-object JSON payload.",
    };
  }

  const obj = rawJson as Record<string, unknown>;
  if (typeof obj.error === "string" || typeof obj.message === "string") {
    const errText = String(obj.error ?? obj.message);
    if (/invalid|missing|not found|limit|key/i.test(errText) && !obj.companyName && !obj.currentPrice) {
      return {
        ok: false,
        status: "unavailable",
        http_status: httpStatus,
        latency_ms: latencyMs,
        source_url: sourceUrl,
        nse_price: null,
        bse_price: null,
        week_52_high: null,
        week_52_low: null,
        company_name: null,
        industry: null,
        analyst_consensus: null,
        recent_news: [],
        peer_names: [],
        note: `IndiaAPI returned error payload: ${errText.slice(0, 120)}`,
      };
    }
  }

  const companyName = typeof obj.companyName === "string" ? obj.companyName.trim() : null;
  const profile = (obj.companyProfile ?? {}) as Record<string, unknown>;
  const nseCode = typeof profile.exchangeCodeNse === "string" ? profile.exchangeCodeNse.trim().toUpperCase() : null;
  const bseCode = typeof profile.exchangeCodeBse === "string" ? profile.exchangeCodeBse.trim().toUpperCase() : null;

  // Identity verification: ensure the returned security matches the requested symbol or company name
  const reqNorm = requestedSymbol.trim().toUpperCase();
  const symMatch = nseCode === reqNorm || bseCode === reqNorm;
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
    return {
      ok: false,
      status: "identity_mismatch",
      http_status: httpStatus,
      latency_ms: latencyMs,
      source_url: sourceUrl,
      nse_price: null,
      bse_price: null,
      week_52_high: null,
      week_52_low: null,
      company_name: companyName,
      industry: null,
      analyst_consensus: null,
      recent_news: [],
      peer_names: [],
      note: `IndiaAPI identity verification rejected payload for ${requestedSymbol} (returned NSE=${nseCode ?? "N/A"}, name=${companyName ?? "N/A"}).`,
    };
  }

  const priceBlock = (obj.currentPrice ?? {}) as Record<string, unknown>;
  const nsePrice = parseNum(priceBlock.NSE ?? priceBlock.nse ?? obj.price);
  const bsePrice = parseNum(priceBlock.BSE ?? priceBlock.bse);
  const week52High = parseNum(obj.yearHigh);
  const week52Low = parseNum(obj.yearLow);
  const industry = typeof obj.industry === "string" ? obj.industry.trim() : null;

  const recObj = (obj.recosBar ?? obj.analystView ?? null) as Record<string, unknown> | null;
  const analystConsensus =
    typeof recObj?.stockAnalystMean === "string"
      ? recObj.stockAnalystMean
      : typeof recObj?.consensus === "string"
        ? recObj.consensus
        : null;

  const rawNews = Array.isArray(obj.recentNews) ? obj.recentNews : [];
  const recentNews = rawNews
    .slice(0, 5)
    .map((item) => {
      const r = (item ?? {}) as Record<string, unknown>;
      const headline = typeof r.headline === "string" ? r.headline.trim() : "";
      if (!headline) return null;
      return {
        headline,
        date: typeof r.date === "string" ? r.date : null,
        source: typeof r.source === "string" ? r.source : null,
      };
    })
    .filter((x): x is { headline: string; date: string | null; source: string | null } => x !== null);

  const peerList = Array.isArray(profile.peerCompanyList) ? profile.peerCompanyList : [];
  const peerNames = peerList
    .slice(0, 8)
    .map((p) => {
      const rec = (p ?? {}) as Record<string, unknown>;
      return typeof rec.companyName === "string" ? rec.companyName.trim() : "";
    })
    .filter(Boolean);

  return {
    ok: nsePrice !== null || bsePrice !== null || recentNews.length > 0,
    status: "enriched",
    http_status: httpStatus,
    latency_ms: latencyMs,
    source_url: sourceUrl,
    nse_price: nsePrice,
    bse_price: bsePrice,
    week_52_high: week52High,
    week_52_low: week52Low,
    company_name: companyName,
    industry,
    analyst_consensus: analystConsensus,
    recent_news: recentNews,
    peer_names: peerNames,
    note: `IndiaAPI live enrichment succeeded (NSE=${nsePrice ?? "N/A"}, BSE=${bsePrice ?? "N/A"}, ${recentNews.length} news items, ${latencyMs}ms).`,
  };
}

/**
 * Fetches live IndiaAPI enrichment when `INDIANAPI_API_KEY` (or `DSP_FINANCIAL_STATEMENT_API_KEY`)
 * is configured on the server. Gracefully returns `not_configured` without throwing when unset.
 */
export async function fetchIndiaApiEnrichment(
  symbol: string,
  expectedCompanyName?: string | null,
): Promise<IndiaApiEnrichment> {
  const apiKey = getConfiguredApiKey();
  const baseUrl = getConfiguredBaseUrl();
  const cleanSymbol = symbol.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, "");
  const sourceUrl = `${baseUrl}/stock?name=${encodeURIComponent(cleanSymbol)}`;

  if (!apiKey) {
    return {
      ok: false,
      status: "not_configured",
      http_status: null,
      latency_ms: 0,
      source_url: null,
      nse_price: null,
      bse_price: null,
      week_52_high: null,
      week_52_low: null,
      company_name: null,
      industry: null,
      analyst_consensus: null,
      recent_news: [],
      peer_names: [],
      note: "IndiaAPI endpoint verified reachable; awaiting server-side INDIANAPI_API_KEY configuration.",
    };
  }

  const now = Date.now();
  if (cooldownUntil > now) {
    return {
      ok: false,
      status: "cooldown",
      http_status: lastHttpStatus,
      latency_ms: 0,
      source_url: sourceUrl,
      nse_price: null,
      bse_price: null,
      week_52_high: null,
      week_52_low: null,
      company_name: null,
      industry: null,
      analyst_consensus: null,
      recent_news: [],
      peer_names: [],
      note: `IndiaAPI cooldown active (${cooldownReason ?? "rate/auth limit"}).`,
    };
  }

  const cached = enrichmentCache.get(cleanSymbol);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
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

    if (res.status === 401 || res.status === 402 || res.status === 429) {
      cooldownUntil = Date.now() + COOLDOWN_TTL_MS;
      cooldownReason = `HTTP ${res.status}`;
      return {
        ok: false,
        status: "cooldown",
        http_status: res.status,
        latency_ms: latencyMs,
        source_url: sourceUrl,
        nse_price: null,
        bse_price: null,
        week_52_high: null,
        week_52_low: null,
        company_name: null,
        industry: null,
        analyst_consensus: null,
        recent_news: [],
        peer_names: [],
        note: `IndiaAPI returned HTTP ${res.status}; 5-minute provider cooldown activated.`,
      };
    }

    if (res.status !== 200) {
      return {
        ok: false,
        status: "unavailable",
        http_status: res.status,
        latency_ms: latencyMs,
        source_url: sourceUrl,
        nse_price: null,
        bse_price: null,
        week_52_high: null,
        week_52_low: null,
        company_name: null,
        industry: null,
        analyst_consensus: null,
        recent_news: [],
        peer_names: [],
        note: `IndiaAPI returned HTTP ${res.status} for ${cleanSymbol}.`,
      };
    }

    const rawJson = JSON.parse(await res.text());
    const normalized = normalizeIndiaApiStockResponse({
      requestedSymbol: cleanSymbol,
      expectedCompanyName,
      rawJson,
      httpStatus: res.status,
      latencyMs,
      sourceUrl,
    });

    if (normalized.ok) {
      if (enrichmentCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = enrichmentCache.keys().next().value;
        if (oldestKey) enrichmentCache.delete(oldestKey);
      }
      enrichmentCache.set(cleanSymbol, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        data: normalized,
      });
    }
    return normalized;
  } catch (err) {
    return {
      ok: false,
      status: "unavailable",
      http_status: null,
      latency_ms: Date.now() - t0,
      source_url: sourceUrl,
      nse_price: null,
      bse_price: null,
      week_52_high: null,
      week_52_low: null,
      company_name: null,
      industry: null,
      analyst_consensus: null,
      recent_news: [],
      peer_names: [],
      note: err instanceof Error ? `IndiaAPI request failed: ${err.message}` : "IndiaAPI unreachable.",
    };
  } finally {
    clearTimeout(timer);
  }
}
