import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildFieldLevelProviderRouting,
  fetchIndiaApiEnrichment,
  fetchIndiaApiHistoricalPrices,
  getIndiaApiPlanConfig,
  getIndiaApiStatus,
  getIndiaApiUsageTelemetry,
  isIndiaApiEligibleSecurity,
  resetIndiaApiStateForTests,
} from "./indiaApiAdapter";

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = globalThis.fetch;

const SAMPLE_TCS_PAYLOAD = {
  companyName: "Tata Consultancy Services Limited",
  industry: "IT Services & Consulting",
  currentPrice: { NSE: "3895.50", BSE: "3894.10" },
  yearHigh: "4592.25",
  yearLow: "3311.00",
  companyProfile: {
    exchangeCodeNse: "TCS",
    exchangeCodeBse: "532540",
    peerCompanyList: [
      { companyName: "Infosys Limited" },
      { companyName: "HCL Technologies Limited" },
      { companyName: "Wipro Limited" },
    ],
  },
  recosBar: { stockAnalystMean: "Outperform (42 analysts)" },
  recentNews: [
    { headline: "TCS wins multi-year European cloud transformation mandate", date: "2026-12-20", source: "Mint" },
  ],
  corporateActions: [
    { type: "Dividend", exDate: "2026-10-18", purpose: "Interim Dividend Rs 11 per share" },
  ],
  keyMetrics: {
    pe: 28.4,
    priceToBook: 14.2,
    returnOnEquity: 51.4,
    returnOnCapitalEmployed: 64.2,
    dividendYield: 1.8,
    marketCap: 1410000,
  },
  shareholding: {
    promoters: 71.77,
    fii: 12.68,
    dii: 10.95,
  },
  financials: [
    { Type: "Annual", stockFinancialMap: { BAL: { equity: 1 }, CAS: { ocf: 1 } } },
    { Type: "Interim", stockFinancialMap: { INC: { rev: 1 } } },
  ],
};

function restoreEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("INDIANAPI_") || key === "DSP_FINANCIAL_STATEMENT_API_KEY") {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

describe("IndiaAPI Free Plan Optimization & Config-Driven Upgrade Governance", () => {
  beforeEach(() => {
    restoreEnv();
    delete process.env.INDIANAPI_API_KEY;
    delete process.env.DSP_FINANCIAL_STATEMENT_API_KEY;
    delete process.env.INDIANAPI_PLAN_TIER;
    delete process.env.INDIANAPI_DAILY_CREDIT_LIMIT;
    delete process.env.INDIANAPI_MONTHLY_CREDIT_LIMIT;
    delete process.env.INDIANAPI_ENABLE_HISTORICAL_ENDPOINT;
    resetIndiaApiStateForTests();
  });

  afterEach(() => {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
    resetIndiaApiStateForTests();
  });

  it("defaults to Free Plan with conservative credit caps, endpoint conservation, and auto-upgrade permanently disabled", () => {
    const cfg = getIndiaApiPlanConfig();
    expect(cfg.plan_tier).toBe("free");
    expect(cfg.base_url).toBe("https://stock.indianapi.in");
    expect(cfg.auto_upgrade_allowed).toBe(false);
    expect(cfg.daily_credit_limit).toBe(50);
    expect(cfg.monthly_credit_limit).toBe(500);
    expect(cfg.enable_historical_endpoint).toBe(false);
    expect(cfg.enable_corporate_actions_endpoint).toBe(false);
    expect(cfg.conserve_quote_refreshes).toBe(true);
    expect(cfg.quote_ttl_sec).toBe(300);
    expect(cfg.fundamentals_ttl_sec).toBe(21_600);
  });

  it("supports future plan upgrades purely through environment configuration without source-code edits", () => {
    process.env.INDIANAPI_PLAN_TIER = "pro";
    process.env.INDIANAPI_MONTHLY_CREDIT_LIMIT = "45000";
    process.env.INDIANAPI_BASE_URL = "https://stock.indianapi.in";

    const cfg = getIndiaApiPlanConfig();
    expect(cfg.plan_tier).toBe("pro");
    expect(cfg.auto_upgrade_allowed).toBe(false);
    expect(cfg.monthly_credit_limit).toBe(45_000);
    expect(cfg.enable_historical_endpoint).toBe(true);
    expect(cfg.enable_corporate_actions_endpoint).toBe(true);
    expect(cfg.conserve_quote_refreshes).toBe(false);
    expect(cfg.quote_ttl_sec).toBe(60);
  });

  it("never fabricates success when INDIANAPI_API_KEY is absent and activates fallback honestly", async () => {
    const res = await fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services", { bypassCache: true });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("not_configured");
    expect(res.credits_consumed).toBe(0);

    const status = getIndiaApiStatus();
    expect(status.configured).toBe(false);
    expect(status.live_verified).toBe(false);
    expect(status.auth_status).toBe("not_configured");
    expect(status.usage.fallback_activations).toBe(1);
    expect(status.usage.requests_made_total).toBe(0);
  });

  it("coalesces concurrent duplicate requests, caches verified TCS data, parses upstream rate-limit headers, and conserves /historical_data on Free Plan", async () => {
    process.env.INDIANAPI_API_KEY = "test-free-plan-key";
    process.env.INDIANAPI_BASE_URL = "https://stock.indianapi.in";
    process.env.INDIANAPI_PLAN_TIER = "free";

    const mockFetch = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 25));
      return new Response(JSON.stringify(SAMPLE_TCS_PAYLOAD), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-ratelimit-limit": "500",
          "x-ratelimit-remaining": "499",
        },
      });
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    // Fire 2 simultaneous requests for TCS -> must coalesce into 1 HTTP call
    const [r1, r2] = await Promise.all([
      fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services"),
      fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services"),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r1.ok).toBe(true);
    expect(r1.nse_price).toBe(3895.5);
    expect(r1.analyst_consensus).toBe("Outperform (42 analysts)");
    expect(r1.corporate_events?.length).toBe(1);
    expect(r1.financial_snapshot?.roe_pct).toBe(51.4);
    expect(r2.ok).toBe(true);
    expect(r2.coalesced_hit).toBe(true);
    expect(r2.credits_consumed).toBe(0);

    // Subsequent request for TCS -> served from freshness-tiered cache (0 extra HTTP calls)
    const r3 = await fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(r3.ok).toBe(true);
    expect(r3.cache_hit).toBe(true);
    expect(r3.credits_consumed).toBe(0);

    // Free Plan conserves /historical_data (0 extra HTTP calls; Yahoo Finance v8 serves daily bars)
    const hist = await fetchIndiaApiHistoricalPrices("TCS", "3yr");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(hist.ok).toBe(false);
    expect(hist.status).toBe("conserved_free_plan");
    expect(hist.credits_consumed).toBe(0);

    const telemetry = getIndiaApiUsageTelemetry();
    expect(telemetry.live_verified).toBe(true);
    expect(telemetry.auth_status).toBe("live_verified");
    expect(telemetry.requests_made_total).toBe(1);
    expect(telemetry.requests_made_today).toBe(1);
    expect(telemetry.upstream_ratelimit_limit).toBe(500);
    expect(telemetry.upstream_ratelimit_remaining).toBe(499);
    expect(telemetry.cache_hits).toBe(1);
    expect(telemetry.coalesced_duplicates_avoided).toBe(1);
    expect(telemetry.conserved_endpoint_skips).toBe(1);
    expect(telemetry.credits_saved_estimate).toBe(3);
    expect(telemetry.auto_upgrade_allowed).toBe(false);
  });

  it("activates automatic quota-exhaustion fallback on HTTP 429 or local daily cap without auto-upgrading", async () => {
    process.env.INDIANAPI_API_KEY = "test-free-plan-key";
    process.env.INDIANAPI_PLAN_TIER = "free";
    process.env.INDIANAPI_DAILY_CREDIT_LIMIT = "1";

    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ message: "Rate limit exceeded" }), {
        status: 429,
        headers: { "x-ratelimit-remaining": "0", "retry-after": "600" },
      }),
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const first = await fetchIndiaApiEnrichment("INFY", "Infosys", { bypassCache: true });
    expect(first.ok).toBe(false);
    expect(first.status).toBe("quota_exhausted");
    expect(first.http_status).toBe(429);

    // Second call must short-circuit locally without calling upstream again
    const second = await fetchIndiaApiEnrichment("HDFCBANK", "HDFC Bank");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(second.ok).toBe(false);
    expect(second.status).toBe("quota_exhausted");
    expect(second.credits_consumed).toBe(0);

    const telemetry = getIndiaApiUsageTelemetry();
    expect(telemetry.quota_exhausted).toBe(true);
    expect(telemetry.auth_status).toBe("quota_exhausted");
    expect(telemetry.fallback_activations).toBeGreaterThanOrEqual(2);
    expect(telemetry.auto_upgrade_allowed).toBe(false);
  });

  it("restricts IndiaAPI spending strictly to eligible Indian equities, banks/NBFCs, and REITs", () => {
    expect(isIndiaApiEligibleSecurity({ exchange: "NSE", assetClass: "equity", currency: "INR" })).toBe(true);
    expect(isIndiaApiEligibleSecurity({ exchange: "BSE", assetClass: "bank_nbfc", currency: "INR" })).toBe(true);
    expect(isIndiaApiEligibleSecurity({ exchange: "NSE", assetClass: "reit_invit", currency: "INR" })).toBe(true);
    expect(isIndiaApiEligibleSecurity({ exchange: "NASDAQ", assetClass: "equity", currency: "USD" })).toBe(false);
    expect(isIndiaApiEligibleSecurity({ exchange: "AMFI", assetClass: "mutual_fund", currency: "INR" })).toBe(false);
    expect(isIndiaApiEligibleSecurity({ exchange: "NSE", assetClass: "etf", currency: "INR" })).toBe(false);
  });

  it("extracts live nested stock.indianapi.in fields, guards against analyst Total double-counting, and routes 11/12 domains", async () => {
    process.env.INDIANAPI_API_KEY = "test-free-plan-key";
    process.env.INDIANAPI_PLAN_TIER = "free";

    const LIVE_21_FIELD_PAYLOAD = {
      companyName: "Tata Consultancy Services",
      industry: "IT Services & Consulting",
      currentPrice: { BSE: "2475.15", NSE: "2475.80" },
      percentChange: "1.14",
      yearHigh: "3710.00",
      yearLow: "2340.00",
      companyProfile: {
        exchangeCodeNse: "TCS",
        exchangeCodeBse: "532540",
        isInId: "INE467B01029",
        peerCompanyList: [{ companyName: "Infosys" }, { companyName: "Wipro" }],
      },
      stockDetailsReusableData: {
        close: "2447.80",
        price: "2475.80",
        marketCap: "895430",
        pPerEBasicExcludingExtraordinaryItemsTTM: "18.17",
        currentDividendYieldCommonStockPrimaryIssueLTM: "2.41",
        totalDebtPerTotalEquityMostRecentQuarter: "9.85",
      },
      keyMetrics: {
        priceandVolume: [{ key: "marketCap", value: "895430" }],
        valuation: [{ key: "priceToBook", value: "9.12" }],
        mgmtEffectiveness: [{ key: "returnOnAverageEquity5YearAverage", value: "48.6" }],
      },
      analystView: [
        { ratingName: "Strong Buy", numberOfAnalystsLatest: "9" },
        { ratingName: "Buy", numberOfAnalystsLatest: "12" },
        { ratingName: "Hold", numberOfAnalystsLatest: "13" },
        { ratingName: "Sell", numberOfAnalystsLatest: "4" },
        { ratingName: "Strong Sell", numberOfAnalystsLatest: "2" },
        { ratingName: "Total", numberOfAnalystsLatest: "40" },
      ],
      recosBar: {
        stockAnalystMean: 2.38,
        noOfRecommendations: 40,
      },
      shareholding: [
        { categoryName: "Promoter", categories: [{ holdingDate: "2026-09-30", percentage: "71.77" }] },
        { categoryName: "FII", categories: [{ holdingDate: "2026-09-30", percentage: "12.45" }] },
        { categoryName: "DII", categories: [{ holdingDate: "2026-09-30", percentage: "10.82" }] },
      ],
      stockCorporateActionData: {
        dividend: [{ exDate: "2026-10-15", remarks: "Interim Dividend Rs 11" }],
        bonus: [],
      },
      stockTechnicalData: [{ days: 50, nsePrice: "2520.00" }],
      riskMeter: { categoryName: "Low Risk", stdDev: 18.2 },
      recentNews: [
        {
          headline: "TCS &amp; <b>AI Cloud</b> deal signed",
          date: "2026-12-20",
          intro: "Major <i>European</i> engagement",
        },
      ],
      financials: [
        {
          Type: "Annual",
          EndDate: "2026-03-31",
          stockFinancialMap: {
            INC: [{ key: "TotalRevenue", value: "255324" }],
            BAL: [{ key: "TotalAssets", value: "152400" }],
            CAS: [{ key: "CashfromOperatingActivities", value: "51200" }],
          },
        },
        {
          Type: "Interim",
          EndDate: "2026-09-30",
          stockFinancialMap: {
            INC: [{ key: "TotalRevenue", value: "65200" }],
            BAL: [],
            CAS: [],
          },
        },
      ],
      futureExpiryDates: ["2026-12-31"],
      futureOverviewData: { openInterest: 1000 },
      initialStockFinancialData: [],
      stockFinancialData: [],
    };

    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify(LIVE_21_FIELD_PAYLOAD), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ) as unknown as typeof fetch;

    const enrichment = await fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services", {
      bypassCache: true,
    });

    expect(enrichment.ok).toBe(true);
    expect(enrichment.analyst_count).toBe(40);
    expect(enrichment.analyst_consensus).toMatch(/Outperform|Buy/i);
    expect(enrichment.recent_news[0]?.headline).toBe("TCS & AI Cloud deal signed");
    expect(enrichment.financial_snapshot?.promoter_holding_pct).toBeCloseTo(71.77, 2);
    expect((enrichment.corporate_events ?? []).length).toBeGreaterThanOrEqual(1);
    expect(enrichment.received_field_keys).toHaveLength(21);
    expect((enrichment.utilized_field_keys ?? []).length).toBeGreaterThanOrEqual(17);
    expect((enrichment.unutilized_field_keys ?? []).some((e) => e.key === "stockFinancialData")).toBe(
      true,
    );

    const routing = buildFieldLevelProviderRouting({
      exchange: "NSE",
      assetClass: "equity",
      indiaApi: enrichment,
      hasScreenerStatements: true,
      hasScreenerQuarters: true,
      hasScreenerShareholding: true,
      hasScreenerPeers: true,
      hasExchangeAnnouncements: true,
      hasHistoricalPrices: true,
      historicalSource: "yahoo_finance_v8",
      hasSecEdgar: false,
      hasMfapi: false,
    });

    expect(routing.domains_served_by_india_api).toBe(11);
    expect(routing.domains_unavailable).toBe(0);
    expect(routing.routes.find((d) => d.domain === "historical_prices")?.actual_source).toBe(
      "yahoo_finance_v8",
    );
  });
});
