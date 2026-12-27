import { describe, expect, it } from "vitest";

import { buildSeventeenSections } from "@/lib/analysis/detailedReportHelpers";
import { marketQuoteFromAuthenticated } from "@/lib/market/quoteService";
import { mapResearchView } from "@/lib/research/mapResearchView";
import {
  authorizeFinancialEvidence,
  buildLiveAnalyseResponse,
  buildLiveFinancialStatementsPayload,
  buildLiveMarketQuotePayload,
  computeAssetClassValuation,
  computeDeterministicMetrics,
  computeScoringAudit,
  extractSectorSpecificMetrics,
} from "./financialPipeline";
import {
  extractStructuredDocumentFindings,
  isAllowedFinancialDocumentUrl,
} from "./documentAnalyzer";
import { normalizeIndiaApiStockResponse } from "./indiaApiAdapter";
import {
  computeMutualFundMetrics,
  extractSecAnnualFacts,
  parseScreenerEfficiencyRatios,
  parseScreenerHtml,
  parseScreenerPeersAndSectorKpis,
  parseScreenerScheduleSeries,
  type LiveFinancialBundle,
} from "./liveFinancialData";
import { resolveConfiguredPythonBackendOrigin } from "./pythonBackendBridge";

const SAMPLE_TCS_HTML = `
<html>
<body>
  <h1>Tata Consultancy Services Ltd</h1>
  <div class="sub show-more-box about">Flagship IT services company of the Tata Group.</div>
  <ul>
    <li class="flex flex-space-between"><span class="name">Market Cap</span><span class="nowrap value">₹ <span class="number">8,95,440</span> Cr.</span></li>
    <li class="flex flex-space-between"><span class="name">Current Price</span><span class="nowrap value">₹ <span class="number">2,475</span></span></li>
    <li class="flex flex-space-between"><span class="name">High / Low</span><span class="nowrap value">₹ <span class="number">3,350</span> / <span class="number">1,976</span></span></li>
    <li class="flex flex-space-between"><span class="name">Stock P/E</span><span class="nowrap value"><span class="number">16.4</span></span></li>
    <li class="flex flex-space-between"><span class="name">Book Value</span><span class="nowrap value">₹ <span class="number">329</span></span></li>
    <li class="flex flex-space-between"><span class="name">Dividend Yield</span><span class="nowrap value"><span class="number">2.59</span> %</span></li>
    <li class="flex flex-space-between"><span class="name">ROCE</span><span class="nowrap value"><span class="number">63.0</span> %</span></li>
    <li class="flex flex-space-between"><span class="name">ROE</span><span class="nowrap value"><span class="number">51.8</span> %</span></li>
  </ul>
  <section id="peers"><a href="/market/IN07/">IT - Software</a><a href="/market/IN07/IT/">Computers - Software &amp; Consulting</a></section>
  <section id="profit-loss">
    <table class="data-table">
      <thead><tr><th></th><th>Mar 2023</th><th>Mar 2024</th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>
      <tbody>
        <tr><td>Sales +</td><td>225,458</td><td>240,893</td><td>255,324</td><td>267,021</td></tr>
        <tr><td>Expenses +</td><td>166,199</td><td>176,597</td><td>187,917</td><td>194,623</td></tr>
        <tr><td>Operating Profit</td><td>59,259</td><td>64,296</td><td>67,407</td><td>72,398</td></tr>
        <tr><td>OPM %</td><td>26%</td><td>27%</td><td>26%</td><td>27%</td></tr>
        <tr><td>Interest</td><td>779</td><td>778</td><td>796</td><td>810</td></tr>
        <tr><td>Depreciation</td><td>5,022</td><td>4,985</td><td>5,242</td><td>5,400</td></tr>
        <tr><td>Net Profit +</td><td>42,303</td><td>46,099</td><td>48,797</td><td>49,454</td></tr>
        <tr><td>EPS in Rs</td><td>115.19</td><td>126.88</td><td>134.20</td><td>136.01</td></tr>
      </tbody>
    </table>
  </section>
  <section id="balance-sheet">
    <table class="data-table">
      <thead><tr><th></th><th>Mar 2023</th><th>Mar 2024</th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>
      <tbody>
        <tr><td>Equity Capital</td><td>366</td><td>362</td><td>362</td><td>362</td></tr>
        <tr><td>Reserves</td><td>90,058</td><td>90,127</td><td>94,394</td><td>118,624</td></tr>
        <tr><td>Borrowings</td><td>7,688</td><td>8,021</td><td>9,392</td><td>11,808</td></tr>
        <tr><td>Total Assets</td><td>143,651</td><td>146,449</td><td>159,629</td><td>190,782</td></tr>
      </tbody>
    </table>
  </section>
  <section id="cash-flow">
    <table class="data-table">
      <thead><tr><th></th><th>Mar 2023</th><th>Mar 2024</th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>
      <tbody>
        <tr><td>Cash from Operating Activity</td><td>41,965</td><td>44,338</td><td>48,908</td><td>52,094</td></tr>
        <tr><td>Free Cash Flow</td><td>38,800</td><td>41,100</td><td>44,900</td><td>48,013</td></tr>
      </tbody>
    </table>
  </section>
  <section id="shareholding">
    <table class="data-table">
      <thead><tr><th></th><th>Jun 2026</th><th>Sep 2026</th></tr></thead>
      <tbody>
        <tr><td>Promoters</td><td>71.77%</td><td>71.77%</td></tr>
        <tr><td>FIIs</td><td>9.50%</td><td>9.01%</td></tr>
        <tr><td>DIIs</td><td>13.10%</td><td>13.57%</td></tr>
        <tr><td>Public</td><td>5.63%</td><td>5.66%</td></tr>
      </tbody>
    </table>
  </section>
</body>
</html>
`;

const SAMPLE_BANK_HTML = `
<html>
<body>
  <h1>HDFC Bank Ltd</h1>
  <ul>
    <li class="flex flex-space-between"><span class="name">Market Cap</span><span class="nowrap value">₹ <span class="number">13,27,214</span> Cr.</span></li>
    <li class="flex flex-space-between"><span class="name">Current Price</span><span class="nowrap value">₹ <span class="number">860</span></span></li>
    <li class="flex flex-space-between"><span class="name">Stock P/E</span><span class="nowrap value"><span class="number">16.6</span></span></li>
    <li class="flex flex-space-between"><span class="name">Book Value</span><span class="nowrap value">₹ <span class="number">391</span></span></li>
    <li class="flex flex-space-between"><span class="name">ROE</span><span class="nowrap value"><span class="number">13.6</span> %</span></li>
  </ul>
  <section id="peers"><a href="/market/IN02/">Banks</a></section>
  <section id="profit-loss">
    <table class="data-table">
      <thead><tr><th></th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>
      <tbody>
        <tr><td>Revenue +</td><td>336,367</td><td>348,615</td></tr>
        <tr><td>Interest</td><td>183,894</td><td>185,491</td></tr>
        <tr><td>Expenses +</td><td>186,974</td><td>203,635</td></tr>
        <tr><td>Financing Profit</td><td>-34,501</td><td>-40,511</td></tr>
        <tr><td>Financing Margin %</td><td>-10%</td><td>-12%</td></tr>
        <tr><td>Other Income +</td><td>134,548</td><td>146,848</td></tr>
        <tr><td>Depreciation</td><td>3,805</td><td>4,195</td></tr>
        <tr><td>Profit before tax</td><td>96,242</td><td>102,141</td></tr>
        <tr><td>Net Profit +</td><td>73,440</td><td>79,219</td></tr>
        <tr><td>EPS in Rs</td><td>46.26</td><td>49.39</td></tr>
      </tbody>
    </table>
  </section>
  <section id="balance-sheet">
    <table class="data-table">
      <thead><tr><th></th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>
      <tbody>
        <tr><td>Equity Capital</td><td>765</td><td>765</td></tr>
        <tr><td>Reserves</td><td>510,000</td><td>602,704</td></tr>
        <tr><td>Deposits</td><td>2,580,000</td><td>2,900,000</td></tr>
        <tr><td>Borrowing</td><td>662,153</td><td>710,450</td></tr>
        <tr><td>Total Assets</td><td>4,700,000</td><td>5,165,842</td></tr>
      </tbody>
    </table>
  </section>
</body>
</html>
`;

describe("DSP live financial data parser, evidence gate, and calculation engines", () => {
  it("parses Screener consolidated HTML accurately including 52W High/Low, FCF, and shareholding", () => {
    const bundle = parseScreenerHtml({
      symbol: "TCS",
      html: SAMPLE_TCS_HTML,
      sourceUrl: "https://www.screener.in/company/TCS/consolidated/",
      basis: "consolidated",
      latencyMs: 320,
      httpStatus: 200,
    });

    expect(bundle.ok).toBe(true);
    expect(bundle.identity.company_name).toBe("Tata Consultancy Services Ltd");
    expect(bundle.identity.asset_class).toBe("equity");
    expect(bundle.identity.currency).toBe("INR");
    expect(bundle.market.current_price).toBe(2475);
    expect(bundle.market.week_52_high).toBe(3350);
    expect(bundle.market.week_52_low).toBe(1976);
    expect(bundle.market.market_cap_cr).toBe(895440);
    expect(bundle.periods).toHaveLength(4);
    expect(bundle.periods[0]?.period_label).toBe("Mar 2026");
    expect(bundle.periods[0]?.income_statement.revenue).toBe(267021);
    expect(bundle.periods[0]?.income_statement.net_income).toBe(49454);
    expect(bundle.periods[0]?.balance_sheet.total_equity).toBe(118986);
    expect(bundle.periods[0]?.cash_flow.free_cash_flow).toBe(48013);
    expect(bundle.shareholding[0]?.promoters_pct).toBe(71.77);
  });

  it("enforces evidence authorization and rejects missing provenance/currency cleanly", () => {
    const valid = parseScreenerHtml({
      symbol: "TCS",
      html: SAMPLE_TCS_HTML,
      sourceUrl: "https://www.screener.in/company/TCS/consolidated/",
      basis: "consolidated",
      latencyMs: 250,
      httpStatus: 200,
    });
    const okAudit = authorizeFinancialEvidence(valid);
    expect(okAudit.passed).toBe(true);
    expect(okAudit.retained_count).toBeGreaterThan(25);

    const badBundle: LiveFinancialBundle = {
      ...valid,
      source_url: null,
      identity: { ...valid.identity, currency: "" },
    };
    const badAudit = authorizeFinancialEvidence(badBundle);
    expect(badAudit.passed).toBe(false);
    expect(badAudit.currency_verified).toBe(false);
    expect(badAudit.provenance_verified).toBe(false);
    expect(badAudit.retained_count).toBe(0);
  });

  it("applies Excess-Return P/B valuation (NO industrial DCF), singular Borrowing, Deposits, and Bank PPOP for Banks/NBFCs", () => {
    const bank = parseScreenerHtml({
      symbol: "HDFCBANK",
      html: SAMPLE_BANK_HTML,
      sourceUrl: "https://www.screener.in/company/HDFCBANK/consolidated/",
      basis: "consolidated",
      latencyMs: 280,
      httpStatus: 200,
      schedules: {
        cashEquivalentsByPeriod: parseScreenerScheduleSeries(
          { "Cash Equivalents": { "Mar 2025": "144,390", "Mar 2026": "200,707" } },
          ["Cash Equivalents"],
        ),
      },
    });

    expect(bank.identity.asset_class).toBe("bank_nbfc");
    expect(bank.periods[0]?.balance_sheet.total_debt).toBe(710450);
    expect(bank.periods[0]?.balance_sheet.deposits).toBe(2900000);
    expect(bank.periods[0]?.balance_sheet.cash_and_equivalents).toBe(200707);
    // Bank PPOP = Financing Profit (-40,511) + Other Income (146,848) = +106,337 Cr
    expect(bank.periods[0]?.income_statement.operating_profit).toBe(106337);

    const metrics = computeDeterministicMetrics(bank);
    expect(metrics.interest_coverage).toBeNull();
    expect(metrics.revenue_latest).toBe(348615);
    expect(metrics.total_debt_latest).toBe(710450);
    expect(metrics.deposits_latest).toBe(2900000);
    expect(metrics.cash_and_equivalents_latest).toBe(200707);
    expect(metrics.operating_margin_pct).toBeGreaterThan(20);

    const val = computeAssetClassValuation(bank, metrics);
    expect(val.methodology).toContain("No Industrial DCF");
    expect(val.intrinsic_value_per_share).not.toBeNull();
    expect(val.intrinsic_value_per_share!).toBeGreaterThan(300);
  });

  it("extracts Cash Equivalents and CapEx from Screener schedules without fabricating missing values", () => {
    const cashSeries = parseScreenerScheduleSeries(
      { "Cash Equivalents": { "Mar 2025": "15,463", "Mar 2026": "12,908" } },
      ["Cash Equivalents"],
    );
    const capexSeries = parseScreenerScheduleSeries(
      { "Fixed assets purchased": { "Mar 2025": "-3,937", "Mar 2026": "-4,146" } },
      ["Fixed assets purchased"],
    );
    const bundle = parseScreenerHtml({
      symbol: "TCS",
      html: SAMPLE_TCS_HTML,
      sourceUrl: "https://www.screener.in/company/TCS/consolidated/",
      basis: "consolidated",
      latencyMs: 220,
      httpStatus: 200,
      schedules: { cashEquivalentsByPeriod: cashSeries, capexByPeriod: capexSeries },
    });

    expect(bundle.periods[0]?.balance_sheet.cash_and_equivalents).toBe(12908);
    expect(bundle.periods[0]?.cash_flow.capital_expenditures).toBe(4146);
    expect(bundle.market.outstanding_shares_cr).toBeCloseTo(361.79, 1);
    expect(bundle.market.dividend_per_share).toBeCloseTo(64.1, 1);
  });

  it("computes real multi-year CAGR, volatility, and drawdown from AMFI mutual fund NAV history", () => {
    const navData: Array<{ date: string; nav: string }> = [];
    const start = new Date("2021-01-01T00:00:00Z");
    for (let i = 0; i < 1500; i++) {
      const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
      const dd = String(d.getUTCDate()).padStart(2, "0");
      const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
      const yyyy = d.getUTCFullYear();
      // Deterministic ~12% annualized compound with mild oscillation
      const years = i / 365.25;
      const nav = 100 * Math.pow(1.12, years) * (1 + 0.02 * Math.sin(i / 15));
      navData.push({ date: `${dd}-${mm}-${yyyy}`, nav: nav.toFixed(4) });
    }
    const mf = computeMutualFundMetrics({
      meta: {
        scheme_code: 120716,
        scheme_name: "UTI Nifty 50 Index Fund - Direct Plan - Growth",
        fund_house: "UTI Mutual Fund",
        scheme_category: "Index Funds",
      },
      data: navData,
    });

    expect(mf.nav_observations).toBe(1500);
    expect(mf.cagr_1y_pct).toBeGreaterThan(9);
    expect(mf.cagr_3y_pct).toBeGreaterThan(10);
    expect(mf.annualized_volatility_pct).toBeGreaterThan(0);
    expect(mf.max_drawdown_pct).toBeLessThan(0);
  });

  it("propagates all verified metrics, server valuation, and multi-year tables through mapResearchView -> buildSeventeenSections", async () => {
    const bundle = parseScreenerHtml({
      symbol: "TCS",
      html: SAMPLE_TCS_HTML,
      sourceUrl: "https://www.screener.in/company/TCS/consolidated/",
      basis: "consolidated",
      latencyMs: 300,
      httpStatus: 200,
    });
    const quotePayload = buildLiveMarketQuotePayload(bundle, "corr-test-1");
    const stmtPayload = buildLiveFinancialStatementsPayload(bundle, "corr-test-1", 10);
    const analyseResp = await buildLiveAnalyseResponse(bundle, {
      correlationId: "corr-test-1",
      includeGeminiNarrative: false,
    });

    // Verify quoteService accepts live quote payload without dropping it
    const mappedQuote = marketQuoteFromAuthenticated(quotePayload);
    expect(mappedQuote).not.toBeNull();
    expect(mappedQuote?.currency).toBe("INR");
    expect(mappedQuote?.currentPrice).toBe(2475);

    const view = mapResearchView(
      analyseResp,
      { ticker: "TCS", exchange: "NSE", company: "TCS" },
      "2026-12-26T00:00:00Z",
    );
    expect(view.company).toBe("Tata Consultancy Services Ltd");
    expect(view.valuation.intrinsicValue).toContain("INR");
    expect(view.valuation.currentPrice).toContain("2,475");

    const sections = buildSeventeenSections(view, quotePayload, stmtPayload);
    expect(sections).toHaveLength(17);

    const histSection = sections.find((s) => s.id === "historical-statements");
    expect(histSection?.table).not.toBeNull();
    expect(histSection?.table?.columns).toContain("Mar 2026");
    expect(histSection?.table?.rows[0]?.values[0]).toContain("2,67,021");

    const govSection = sections.find((s) => s.id === "forensic-governance");
    expect(govSection?.table?.rows[0]?.values[0]).toBe("71.8%");

    const valSection = sections.find((s) => s.id === "valuation-dcf");
    expect(valSection?.metrics.some((m) => m.label === "Intrinsic Value" && m.value.includes("INR"))).toBe(true);
  });

  // =========================================================================
  // PHASE 2 REGRESSION: SEC EDGAR Comparative Period Integrity (AAPL FY 2026)
  // =========================================================================
  it("Phase 2: keys SEC EDGAR 10-K comparative facts strictly by reporting period end (never filing fy) and rejects quarterly durations", () => {
    const mockUsGaap = {
      RevenueFromContractWithCustomerExcludingAssessedTax: {
        units: {
          USD: [
            // Exact comparative structure returned by Apple's FY2026 10-K (all share fy: 2026, filed: 2026-11-03)
            {
              start: "2023-10-01",
              end: "2024-09-28",
              val: 391035000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
            {
              start: "2024-09-29",
              end: "2025-09-27",
              val: 416161000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
            {
              start: "2025-09-28",
              end: "2026-09-26",
              val: 478834000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
            // Quarterly 91-day fact that must NEVER pollute annual series
            {
              start: "2026-06-28",
              end: "2026-09-26",
              val: 112000000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
          ],
        },
      },
      StockholdersEquity: {
        units: {
          USD: [
            // Instant Balance Sheet facts (including comparative prior-year row)
            {
              end: "2023-09-30",
              val: 62146000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
            {
              end: "2025-09-27",
              val: 73733000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
            {
              end: "2026-09-26",
              val: 112093000000,
              form: "10-K",
              fy: 2026,
              fp: "FY",
              filed: "2026-11-03",
            },
          ],
        },
      },
    };

    const revFacts = extractSecAnnualFacts(
      mockUsGaap,
      ["RevenueFromContractWithCustomerExcludingAssessedTax"],
      { kind: "duration", unitKey: "USD" },
    );

    expect(revFacts.get(2026)?.val).toBe(478834000000);
    expect(revFacts.get(2026)?.end).toBe("2026-09-26");
    expect(revFacts.get(2025)?.val).toBe(416161000000);
    expect(revFacts.get(2024)?.val).toBe(391035000000);
    // Must NEVER mislabel FY2024 ($391.035B) as FY2026
    expect(revFacts.get(2026)?.val).not.toBe(391035000000);

    const anchorEnds = new Map<number, string>([
      [2026, "2026-09-26"],
      [2025, "2025-09-27"],
    ]);
    const eqFacts = extractSecAnnualFacts(mockUsGaap, ["StockholdersEquity"], {
      kind: "instant",
      unitKey: "USD",
      anchorEndsByYear: anchorEnds,
    });
    expect(eqFacts.get(2026)?.val).toBe(112093000000);
    expect(eqFacts.get(2025)?.val).toBe(73733000000);
    expect(eqFacts.get(2026)?.val).not.toBe(62146000000);
  });

  // =========================================================================
  // PHASE 3 & 4 REGRESSION: TCS Cash Period Separation & Gross/Net CapEx FCF
  // =========================================================================
  it("Phase 3 & 4: separates FY vs Interim Cash & Bank Balances, Liquid Investments, Gross/Net CapEx, and Basic vs Net-CapEx FCF", () => {
    const htmlWithInterimAndInv = SAMPLE_TCS_HTML.replace(
      "<th>Mar 2026</th>",
      "<th>Mar 2026</th><th>TTM</th>",
    )
      .replace("<td>267,021</td>", "<td>267,021</td><td>274,000</td>")
      .replace("<td>194,623</td>", "<td>194,623</td><td>199,000</td>")
      .replace("<td>72,398</td>", "<td>72,398</td><td>75,000</td>")
      .replace("<td>27%</td></tr>", "<td>27%</td><td>27%</td></tr>")
      .replace("<td>810</td>", "<td>810</td><td>820</td>")
      .replace("<td>5,400</td>", "<td>5,400</td><td>5,500</td>")
      .replace("<td>49,454</td>", "<td>49,454</td><td>51,000</td>")
      .replace("<td>136.01</td>", "<td>136.01</td><td>140.00</td>")
      .replace(
        "<thead><tr><th></th><th>Mar 2023</th><th>Mar 2024</th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>\n      <tbody>\n        <tr><td>Equity Capital</td><td>366</td><td>362</td><td>362</td><td>362</td></tr>\n        <tr><td>Reserves</td><td>90,058</td><td>90,127</td><td>94,394</td><td>118,624</td></tr>\n        <tr><td>Borrowings</td><td>7,688</td><td>8,021</td><td>9,392</td><td>11,808</td></tr>\n        <tr><td>Total Assets</td><td>143,651</td><td>146,449</td><td>159,629</td><td>190,782</td></tr>",
        "<thead><tr><th></th><th>Mar 2023</th><th>Mar 2024</th><th>Mar 2025</th><th>Mar 2026</th><th>Sep 2026</th></tr></thead>\n      <tbody>\n        <tr><td>Equity Capital</td><td>366</td><td>362</td><td>362</td><td>362</td><td>362</td></tr>\n        <tr><td>Reserves</td><td>90,058</td><td>90,127</td><td>94,394</td><td>118,624</td><td>122,000</td></tr>\n        <tr><td>Borrowings</td><td>7,688</td><td>8,021</td><td>9,392</td><td>11,808</td><td>12,100</td></tr>\n        <tr><td>Investments</td><td>30,000</td><td>31,000</td><td>32,000</td><td>33,988</td><td>40,840</td></tr>\n        <tr><td>Total Assets</td><td>143,651</td><td>146,449</td><td>159,629</td><td>190,782</td><td>198,000</td></tr>",
      );

    const bundle = parseScreenerHtml({
      symbol: "TCS",
      html: htmlWithInterimAndInv,
      sourceUrl: "https://www.screener.in/company/TCS/consolidated/",
      basis: "consolidated",
      latencyMs: 200,
      httpStatus: 200,
      schedules: {
        cashEquivalentsByPeriod: parseScreenerScheduleSeries(
          { "Cash Equivalents": { "Mar 2025": "15,463", "Mar 2026": "12,908", "Sep 2026": "14,058" } },
          ["Cash Equivalents"],
        ),
        capexByPeriod: parseScreenerScheduleSeries(
          { "Fixed assets purchased": { "Mar 2025": "-3,937", "Mar 2026": "-4,146" } },
          ["Fixed assets purchased"],
        ),
        assetDisposalByPeriod: parseScreenerScheduleSeries(
          { "Fixed assets sold": { "Mar 2025": "42", "Mar 2026": "65" } },
          ["Fixed assets sold"],
        ),
      },
    });

    const metrics = computeDeterministicMetrics(bundle);

    // Phase 3: FY Mar 2026 Cash & Bank Balances (12,908) must NOT be overwritten by Sep 2026 interim (14,058)
    expect(metrics.latest_annual_bs_period).toBe("Mar 2026");
    expect(metrics.latest_interim_bs_period).toBe("Sep 2026");
    expect(metrics.cash_and_bank_balances_latest_fy).toBe(12908);
    expect(metrics.cash_and_bank_balances_latest_interim).toBe(14058);
    expect(metrics.cash_and_cash_equivalents_strict_latest).toBeNull();
    expect(metrics.cash_classification_basis).toBe("cash_and_bank_balances_combined");
    expect(metrics.liquid_investments_latest_fy).toBe(33988);
    // Net Debt = Borrowings (11,808) - FY Cash & Bank Balances (12,908) = -1,100 Cr (Net Cash)
    expect(metrics.net_debt_latest_fy).toBe(-1100);

    // Phase 4: Exact Gross CapEx, Asset Disposals, Net CapEx, Basic FCF, Net-CapEx FCF reconciliation
    expect(metrics.fcf_applicable).toBe(true);
    expect(metrics.gross_capex_latest).toBe(4146);
    expect(metrics.asset_disposal_proceeds_latest).toBe(65);
    expect(metrics.net_capex_latest).toBe(4081);
    expect(metrics.basic_fcf_latest).toBe(47948); // 52,094 - 4,146
    expect(metrics.net_capex_fcf_latest).toBe(48013); // 52,094 - (4,146 - 65) = Screener Reported FCF!
    expect(metrics.reported_provider_fcf_latest).toBe(48013);

    // Phase 6: Valuation breakdown must expose Net Cash bridge + 3x3 sensitivity matrix
    const val = computeAssetClassValuation(bundle, metrics);
    expect(val.breakdown.sensitivity_matrix).toHaveLength(9);
    expect(val.breakdown.net_cash_per_share).not.toBeNull();
    expect(val.breakdown.constant_disclosures.length).toBeGreaterThan(0);
  });

  // =========================================================================
  // PHASE 5 REGRESSION: Zero-Fallback Scoring & Provisional Gating
  // =========================================================================
  it("Phase 5: marks Bank/NBFC and Mutual Fund scores as PROVISIONAL with capped confidence and eliminates hardcoded defaults", async () => {
    const bank = parseScreenerHtml({
      symbol: "HDFCBANK",
      html: SAMPLE_BANK_HTML,
      sourceUrl: "https://www.screener.in/company/HDFCBANK/consolidated/",
      basis: "consolidated",
      latencyMs: 250,
      httpStatus: 200,
    });
    const bankMetrics = computeDeterministicMetrics(bank);
    expect(bankMetrics.fcf_applicable).toBe(false);
    expect(bankMetrics.fcf_latest).toBeNull();

    const bankVal = computeAssetClassValuation(bank, bankMetrics);
    const bankAudit = computeScoringAudit(bank, bankMetrics, bankVal);
    expect(bankAudit.scoringAudit.eligibility_status).toBe("provisional");
    expect(bankAudit.scoringAudit.confidence_cap).toBeLessThanOrEqual(0.62);
    expect(bankAudit.scoringAudit.missing_dimensions.join(" ")).toContain("GNPA");
    expect(bankAudit.scoringAudit.missing_dimensions.join(" ")).toContain("CAR");

    const bankResp = await buildLiveAnalyseResponse(bank, {
      correlationId: "corr-bank-audit",
      includeGeminiNarrative: false,
    });
    expect((bankResp.payload.committee_summary?.confidence as number)).toBeLessThanOrEqual(0.62);

    // Mutual fund must NOT have hardcoded 80/76 moat/management scores
    const mfBundle: LiveFinancialBundle = {
      ok: true,
      provider_id: "mfapi_amfi",
      provider_name: "AMFI / MFAPI India",
      source_url: "https://api.mfapi.in/mf/120716",
      http_status: 200,
      latency_ms: 150,
      retrieved_at: new Date().toISOString(),
      cache_hit: false,
      identity: {
        symbol: "120716",
        canonical_symbol: "120716",
        company_name: "UTI Nifty 50 Index Fund - Direct Plan - Growth",
        exchange: "AMFI",
        currency: "INR",
        unit_scale: "INR_PER_UNIT",
        asset_class: "mutual_fund",
        reporting_basis: "nav_series",
        sector: "Index Funds",
        industry: "UTI Mutual Fund",
        isin: null,
        about: null,
      },
      market: {
        current_price: 182.5,
        week_52_high: 190,
        week_52_low: 155,
        market_cap_cr: null,
        market_cap_canonical: null,
        pe_ratio: null,
        book_value_per_share: null,
        dividend_yield_pct: null,
        dividend_per_share: null,
        outstanding_shares_cr: null,
        diluted_shares: null,
        roce_pct: null,
        roe_pct: null,
        face_value: null,
        as_of: "2026-12-20",
      },
      periods: [],
      quarterly_results: [],
      qualitative_research: {
        pros: [],
        cons: [],
        recent_announcements: [],
        annual_reports: [],
        credit_ratings: [],
        concalls_presentations: [],
      },
      efficiency_ratios: [],
      schedule_breakdown: null,
      peer_comparison: {
        peer_group_name: null,
        kpi_columns: [],
        target_kpis: [],
        peers: [],
      },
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
      mutual_fund: {
        scheme_code: "120716",
        scheme_name: "UTI Nifty 50 Index Fund - Direct Plan - Growth",
        fund_house: "UTI Mutual Fund",
        scheme_category: "Index Funds",
        scheme_type: "Open Ended Schemes",
        isin_growth: null,
        latest_nav: 182.5,
        latest_nav_date: "20-12-2026",
        oldest_nav_date: "01-01-2013",
        nav_observations: 3000,
        cagr_1y_pct: 9.8,
        cagr_3y_pct: 12.6,
        cagr_5y_pct: 13.5,
        cagr_10y_pct: 14.1,
        annualized_volatility_pct: 13.8,
        max_drawdown_pct: -15.4,
        sharpe_proxy: 0.44,
      },
      limitations: [],
      provider_notes: [],
      error: null,
    };

    const mfMetrics = computeDeterministicMetrics(mfBundle);
    const mfVal = computeAssetClassValuation(mfBundle, mfMetrics);
    const mfAudit = computeScoringAudit(mfBundle, mfMetrics, mfVal);
    expect(mfAudit.scoringAudit.eligibility_status).toBe("provisional");
    expect(mfAudit.scoringAudit.confidence_cap).toBeLessThanOrEqual(0.58);
    expect(mfAudit.pillarScores.moat).toBeNull();
    expect(mfAudit.pillarScores.management).toBeNull();
    expect(mfAudit.scoringAudit.missing_dimensions.join(" ")).toContain("TER");
  });

  // =========================================================================
  // P0–P3 REGRESSION TESTS: IndiaAPI, Python Bridge, Document Analyzer,
  // Screener Peers/Ratios, Company-Specific CAPM WACC & Upgraded 17 Sections
  // =========================================================================
  it("P0: validates IndiaAPI response identity matching and rejects mismatched companies", () => {
    const valid = normalizeIndiaApiStockResponse({
      requestedSymbol: "TCS",
      expectedCompanyName: "Tata Consultancy Services Ltd",
      rawJson: {
        companyName: "Tata Consultancy Services Limited",
        industry: "IT Services",
        currentPrice: { NSE: "2475.50", BSE: "2474.90" },
        yearHigh: "3350",
        yearLow: "1976",
        companyProfile: {
          exchangeCodeNse: "TCS",
          peerCompanyList: [{ companyName: "Infosys" }, { companyName: "HCL Technologies" }],
        },
        recentNews: [{ headline: "TCS wins multi-year European cloud deal", date: "2026-12-10" }],
      },
      httpStatus: 200,
      latencyMs: 120,
      sourceUrl: "https://stock.indianapi.in/stock?name=TCS",
    });
    expect(valid.ok).toBe(true);
    expect(valid.status).toBe("enriched");
    expect(valid.nse_price).toBe(2475.5);
    expect(valid.peer_names).toContain("Infosys");

    const mismatch = normalizeIndiaApiStockResponse({
      requestedSymbol: "TCS",
      expectedCompanyName: "Tata Consultancy Services Ltd",
      rawJson: {
        companyName: "Reliance Industries Limited",
        currentPrice: { NSE: "1300" },
      },
      httpStatus: 200,
      latencyMs: 90,
      sourceUrl: "https://stock.indianapi.in/stock?name=TCS",
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.status).toBe("identity_mismatch");
  });

  it("P0: validates Python FastAPI backend URLs and blocks cloud metadata & loopback :8000 collisions", () => {
    const valid = resolveConfiguredPythonBackendOrigin("https://dsp-api.example.com/api/v1/");
    expect(valid.origin).toBe("https://dsp-api.example.com");

    const blockedMeta = resolveConfiguredPythonBackendOrigin("http://169.254.169.254/latest/meta-data");
    expect(blockedMeta.origin).toBeNull();

    const blockedControlPlane = resolveConfiguredPythonBackendOrigin("http://127.0.0.1:8000");
    expect(blockedControlPlane.origin).toBeNull();

    const customPort = resolveConfiguredPythonBackendOrigin("http://127.0.0.1:8085");
    expect(customPort.origin).toBe("http://127.0.0.1:8085");
  });

  it("P1: enforces strict HTTPS host allowlist for primary documents and parses CRISIL rating rationales", () => {
    expect(isAllowedFinancialDocumentUrl("https://www.crisil.com/mnt/winshare/Ratings/RatingList/RatingDocs/HDFCBank_RR.html")).toBe(true);
    expect(isAllowedFinancialDocumentUrl("https://www.icra.in/Rationale/ShowRationaleReport/?Id=12345")).toBe(true);
    expect(isAllowedFinancialDocumentUrl("http://www.crisil.com/insecure.html")).toBe(false);
    expect(isAllowedFinancialDocumentUrl("https://169.254.169.254/secret")).toBe(false);
    expect(isAllowedFinancialDocumentUrl("https://evil.example.com/phish.html")).toBe(false);

    const sampleCrisilText = [
      "CRISIL Rating Rationale — HDFC Bank Limited.",
      "Long-term rating reaffirmed at CRISIL AAA/Stable.",
      "The bank reported gross NPA of 1.15% and net NPA of 0.38% with strong capital adequacy ratio (CAR) of 19.6% and CASA ratio of 34.2%.",
      "Strengths: Established market position across retail and wholesale banking with robust deposit franchise.",
      "Weaknesses: Elevated credit-deposit ratio post-merger remains a key monitorable for net interest margin stability.",
      "Liquidity: Superior. Liquidity coverage ratio stood comfortably above regulatory minimums backed by high-quality liquid assets.",
    ].join(" ");
    const findings = extractStructuredDocumentFindings({
      text: sampleCrisilText,
      companyName: "HDFC Bank Limited",
      agency: "CRISIL",
    });
    expect(findings.credit_rating).toContain("AAA");
    expect(findings.rating_outlook).toBe("Stable");
    expect(findings.metrics.gnpa_pct).toBe(1.15);
    expect(findings.metrics.nnpa_pct).toBe(0.38);
    expect(findings.metrics.car_pct).toBe(19.6);
    expect(findings.metrics.casa_pct).toBe(34.2);
    expect(findings.key_drivers.length).toBeGreaterThan(0);
    expect(findings.key_risks.length).toBeGreaterThan(0);
    expect(findings.liquidity_summary).toBeTruthy();

    // Regression: boilerplate "ICRA An Affiliate of Moody's" must NOT false-match as "ICRA A"
    const icraBoilerplate = extractStructuredDocumentFindings({
      text: "Mindspace Business Parks REIT: Rating reaffirmed - ICRA An Affiliate of Moody's.",
      companyName: "Mindspace REIT",
      agency: "ICRA",
    });
    expect(icraBoilerplate.credit_rating).toBeNull();

    const icraBracketed = extractStructuredDocumentFindings({
      text: "Long-term rating reaffirmed at [ICRA]AAA/Stable for existing NCD limits.",
      companyName: "Mindspace REIT",
      agency: "ICRA",
    });
    expect(icraBracketed.credit_rating).toBe("[ICRA]AAA/Stable");
  });

  it("P1/P2: parses Screener #ratios efficiency table and #peers sector KPIs & peer comparison matrix", () => {
    const ratiosHtml = `
      <section id="ratios">
        <table class="data-table">
          <thead><tr><th></th><th>Mar 2024</th><th>Mar 2025</th><th>Mar 2026</th></tr></thead>
          <tbody>
            <tr><td>Debtor Days</td><td>69</td><td>71</td><td>68</td></tr>
            <tr><td>Inventory Days</td><td>0</td><td>0</td><td>0</td></tr>
            <tr><td>Days Payable</td><td>32</td><td>35</td><td>34</td></tr>
            <tr><td>Cash Conversion Cycle</td><td>37</td><td>36</td><td>34</td></tr>
            <tr><td>Working Capital Days</td><td>45</td><td>44</td><td>41</td></tr>
            <tr><td>ROCE %</td><td>64%</td><td>65%</td><td>63%</td></tr>
          </tbody>
        </table>
      </section>
    `;
    const eff = parseScreenerEfficiencyRatios(ratiosHtml);
    expect(eff).toHaveLength(3);
    expect(eff[0]?.period_label).toBe("Mar 2026");
    expect(eff[0]?.debtor_days).toBe(68);
    expect(eff[0]?.cash_conversion_cycle).toBe(34);
    expect(eff[0]?.working_capital_days).toBe(41);

    // Matches actual Screener.in #peers HTML structure where col 0 is peer group name
    const peersHtml = `
      <section id="peers">
        <table class="data-table">
          <thead>
            <tr>
              <th>Private Sector Bank</th><th>CMP Rs.</th><th>P/E</th><th>Mar Cap Rs.Cr.</th><th>Div Yld %</th>
              <th>NP Qtr Rs.Cr.</th><th>Qtr Profit Var %</th><th>Sales Qtr Rs.Cr.</th><th>Qtr Sales Var %</th><th>ROCE %</th>
              <th data-column-group="key-insights">GNPA<span class="tooltip">Gross NPA (%)</span></th>
              <th data-column-group="key-insights">CASA<span class="tooltip">CASA Ratio (%)</span></th>
            </tr>
          </thead>
          <tbody>
            <tr data-row-company-id="1285">
              <td><a href="/company/HDFCBANK/consolidated/">HDFC Bank</a></td>
              <td>860.00</td><td>16.60</td><td>1327214</td><td>1.15</td><td>18000</td><td>8.5</td><td>89000</td><td>6.2</td><td>7.8</td>
              <td data-column-group="key-insights"><a href="https://www.bseindia.com/filing.pdf">1.15%</a></td>
              <td data-column-group="key-insights"><a href="https://www.bseindia.com/filing.pdf">34%</a></td>
            </tr>
            <tr data-row-company-id="1290">
              <td><a href="/company/ICICIBANK/consolidated/">ICICI Bank</a></td>
              <td>1280.00</td><td>18.20</td><td>905000</td><td>0.85</td><td>12000</td><td>14.1</td><td>52000</td><td>11.4</td><td>8.2</td>
              <td data-column-group="key-insights">1.95%</td>
              <td data-column-group="key-insights">40%</td>
            </tr>
          </tbody>
        </table>
      </section>
    `;
    const peerPkg = parseScreenerPeersAndSectorKpis(peersHtml, "1285", "HDFC Bank Ltd");
    expect(peerPkg.peer_group_name).toBe("Private Sector Bank");
    expect(peerPkg.peers).toHaveLength(2);
    expect(peerPkg.peers[0]?.is_target).toBe(true);
    expect(peerPkg.target_kpis.some((k) => /GNPA/i.test(k.short_label) && k.numeric_value === 1.15)).toBe(true);
    expect(peerPkg.target_kpis.some((k) => /CASA/i.test(k.short_label) && k.numeric_value === 34)).toBe(true);
  });

  it("P1/P2: differentiates company-specific CAPM WACC across size/leverage tiers and populates upgraded 17-section tables", async () => {
    const tcsBundle = parseScreenerHtml({
      symbol: "TCS",
      html: SAMPLE_TCS_HTML,
      sourceUrl: "https://www.screener.in/company/TCS/consolidated/",
      basis: "consolidated",
      latencyMs: 200,
      httpStatus: 200,
      schedules: {
        cashEquivalentsByPeriod: parseScreenerScheduleSeries({ "Cash Equivalents": { "Mar 2026": "12,908" } }, ["Cash Equivalents"]),
        capexByPeriod: parseScreenerScheduleSeries({ "Fixed assets purchased": { "Mar 2026": "-4,146" } }, ["Fixed assets purchased"]),
        materialCostPctByPeriod: { "Mar 2026": 0 },
        employeeCostPctByPeriod: { "Mar 2026": 56.8 },
        otherExpensesPctByPeriod: { "Mar 2026": 16.1 },
        longTermBorrowingsByPeriod: { "Mar 2026": 0 },
        shortTermBorrowingsByPeriod: { "Mar 2026": 0 },
        leaseLiabilitiesByPeriod: { "Mar 2026": 11808 },
      },
    });
    tcsBundle.efficiency_ratios = [
      { period_label: "Mar 2026", debtor_days: 68, inventory_days: 0, days_payable: 34, cash_conversion_cycle: 34, working_capital_days: 41, roce_pct: 63 },
    ];
    tcsBundle.peer_comparison = {
      peer_group_name: "IT - Software",
      kpi_columns: ["Deal TCV"],
      target_kpis: [
        { short_label: "Deal TCV", full_label: "Order Book / Deal TCV", value_text: "$39.4B", numeric_value: 39.4, period_label: "FY26", source_url: "https://www.bseindia.com/tcs.pdf" },
      ],
      peers: [
        { company_name: "TCS", is_target: true, positioning_tag: "Largest IT services firm", positioning_note: null, cmp: 2475, pe: 16.4, market_cap_cr: 895440, div_yield_pct: 2.59, np_qtr_cr: 12500, qtr_profit_var_pct: 4.5, sales_qtr_cr: 67000, qtr_sales_var_pct: 5.1, roce_pct: 63, sector_kpis: { "Deal TCV": "$39.4B" } },
        { company_name: "Infosys", is_target: false, positioning_tag: "Global IT leader", positioning_note: null, cmp: 1550, pe: 22.1, market_cap_cr: 642000, div_yield_pct: 2.4, np_qtr_cr: 6800, qtr_profit_var_pct: 6.2, sales_qtr_cr: 41000, qtr_sales_var_pct: 5.8, roce_pct: 38.5, sector_kpis: { "Deal TCV": "$17.7B" } },
      ],
    };
    tcsBundle.document_analysis = {
      documents_analyzed: 1,
      pdf_documents_analyzed: 0,
      html_documents_analyzed: 1,
      metadata_only_count: 0,
      primary_credit_rating: "CRISIL AAA",
      primary_rating_agency: "CRISIL",
      evidence_references: [
        {
          document_id: "doc_crisil_tcs_test",
          page_number: 1,
          section_hint: "Rating Action",
          snippet: "CRISIL AAA / Stable reaffirmed.",
          source_url: "https://www.crisil.com/tcs.html",
          publication_date: "2026-12-20",
        },
      ],
      consolidated_metrics: {
        credit_rating: "CRISIL AAA",
        rating_outlook: "Stable",
        gnpa_pct: null,
        nnpa_pct: null,
        car_pct: null,
        tier1_pct: null,
        nim_pct: null,
        casa_pct: null,
        pcr_pct: null,
        ltv_pct: null,
        occupancy_pct: null,
        wale_years: null,
      },
      key_drivers: ["Market leadership in global IT services with industry-leading margins."],
      key_risks: ["Client discretionary spend slowdown in BFSI North America."],
      liquidity_summary: "Superior liquidity backed by net cash balance sheet.",
      documents: [
        {
          document_id: "doc_crisil_tcs_test",
          document_type: "crisil_rating",
          title: "CRISIL Rating Rationale — TCS",
          agency_or_source: "CRISIL",
          url: "https://www.crisil.com/tcs.html",
          publication_date: "2026-12-20",
          content_type: "text/html",
          http_status: 200,
          fetched_bytes: 28000,
          page_count: 1,
          pages_extracted: 1,
          extraction_method: "html_text",
          status: "analyzed",
          credit_rating: "CRISIL AAA",
          rating_outlook: "Stable",
          liquidity_summary: "Superior liquidity.",
          key_drivers: ["Market leadership in global IT services."],
          key_risks: ["BFSI discretionary spend moderation."],
          evidence_references: [
            {
              document_id: "doc_crisil_tcs_test",
              page_number: 1,
              section_hint: "Rating Action",
              snippet: "CRISIL AAA / Stable reaffirmed.",
              source_url: "https://www.crisil.com/tcs.html",
              publication_date: "2026-12-20",
            },
          ],
          extracted_metrics: {
            credit_rating: "CRISIL AAA",
            rating_outlook: "Stable",
            gnpa_pct: null,
            nnpa_pct: null,
            car_pct: null,
            tier1_pct: null,
            nim_pct: null,
            casa_pct: null,
            pcr_pct: null,
            ltv_pct: null,
            occupancy_pct: null,
            wale_years: null,
          },
          retrieved_at: "2026-12-26T00:00:00Z",
        },
      ],
    };

    const tcsMetrics = computeDeterministicMetrics(tcsBundle);
    const tcsSector = extractSectorSpecificMetrics(tcsBundle, tcsMetrics);
    expect(tcsSector.lease_liabilities).toBe(11808);
    expect(tcsSector.financial_debt_ex_leases).toBe(0);
    expect(tcsSector.credit_rating).toBe("CRISIL AAA");

    const tcsVal = computeAssetClassValuation(tcsBundle, tcsMetrics);
    expect(tcsVal.breakdown.company_beta).toBeLessThan(0.85);
    expect(tcsVal.breakdown.wacc_pct).toBeLessThan(12.0);

    // Mid-cap leveraged peer should get higher beta & higher WACC than mega-cap TCS
    const leveragedPeer: LiveFinancialBundle = {
      ...tcsBundle,
      market: { ...tcsBundle.market, market_cap_cr: 8000, current_price: 400 },
      periods: tcsBundle.periods.map((p) => ({
        ...p,
        balance_sheet: { ...p.balance_sheet, total_debt: 100000, total_equity: 80000 },
      })),
      schedule_breakdown: null,
    };
    const levMetrics = computeDeterministicMetrics(leveragedPeer);
    const levVal = computeAssetClassValuation(leveragedPeer, levMetrics);
    expect(levVal.breakdown.company_beta!).toBeGreaterThan(tcsVal.breakdown.company_beta!);

    // Verify upgraded 17-section tables render Peer Matrix (Sec 13), Working Capital (Sec 08), and Primary Docs (Sec 17)
    const resp = await buildLiveAnalyseResponse(tcsBundle, {
      correlationId: "corr-p2-test",
      includeGeminiNarrative: false,
    });
    const view = mapResearchView(resp, { ticker: "TCS", exchange: "NSE", company: "TCS" }, "2026-12-26T00:00:00Z");
    const sections = buildSeventeenSections(view);
    expect(sections).toHaveLength(17);

    const sec08 = sections.find((s) => s.id === "balance-sheet-solvency");
    expect(sec08?.table?.rows.some((r) => r.label === "Debtor Days")).toBe(true);

    const sec13 = sections.find((s) => s.id === "peer-benchmarking");
    expect(sec13?.table?.rows.some((r) => r.label.includes("Infosys"))).toBe(true);

    const sec17 = sections.find((s) => s.id === "provenance-disclosures");
    expect(sec17?.table?.rows.some((r) => r.label.includes("CRISIL Rating Rationale"))).toBe(true);

    // 11C: Fallback transparency diagnostics (fresh vs cached)
    const freshDiag = (resp.payload as { provider_diagnostics?: Record<string, unknown> })
      .provider_diagnostics;
    expect(freshDiag?.requested_backend).toBe("python_fastapi");
    expect(freshDiag?.actual_backend).toBe("nextjs_live_adapter");
    expect(freshDiag?.fallback_activated).toBe(true);
    expect(freshDiag?.cache_status).toBe("LIVE PRIMARY");
    expect(Array.isArray(freshDiag?.source_statuses)).toBe(true);

    const cachedResp = await buildLiveAnalyseResponse(
      { ...tcsBundle, cache_hit: true },
      { correlationId: "corr-p2-cached", includeGeminiNarrative: false },
    );
    const cachedDiag = (cachedResp.payload as { provider_diagnostics?: Record<string, unknown> })
      .provider_diagnostics;
    expect(cachedDiag?.cache_status).toBe("CACHED");
  });
});

