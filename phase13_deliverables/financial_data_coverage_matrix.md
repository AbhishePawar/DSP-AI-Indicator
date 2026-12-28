# DSP AI Indicator — Phase 13 Financial Data Coverage Matrix

## 1. 11 Target Securities Coverage & Authority Eligibility

| Symbol | Exchange | ISIN | Asset Class / Subtype | Fiscal Year End | Permitted Sources (Zero NSE/BSE Scraping) | V2 Valuation Adapter Scope |
|---|---|---|---|---|---|---|
| TCS | NSE | INE467B01029 | Equity (Operating IT) | Mar 31 | IndiaAPI + Official IR + Rating | V2 Valuation Adapter Eligible (once DB Release approved) |
| INFY | NSE | INE009A01021 | Equity (Operating IT + ADR) | Mar 31 | IndiaAPI + Official IR + SEC EDGAR + Rating | V2 Valuation Adapter Eligible (once DB Release approved) |
| HDFCBANK | NSE | INE040A01034 | Equity (Bank subtype) | Mar 31 | IndiaAPI + Official IR + SEC + RBI/SEBI | Bank subtype — excluded from generic V2 operating-equity valuation adapter |
| BAJFINANCE | NSE | INE296A01024 | Equity (NBFC subtype) | Mar 31 | IndiaAPI + Official IR + Rating + RBI/SEBI | NBFC subtype — excluded from generic V2 operating-equity valuation adapter |
| ASIANPAINT | NSE | INE021A01026 | Equity (Operating Consumer) | Mar 31 | IndiaAPI + Official IR + Rating | V2 Valuation Adapter Eligible (once DB Release approved) |
| VBL | NSE | INE200M01039 | Equity (Operating Consumer, Dec FY) | Dec 31 | IndiaAPI (requires DSP_INDIANAPI_OTHER_FISCAL_YEARS=true) + Official IR | Non-March 12m FY — requires opt-in flag + DB Release |
| KPIGREEN | NSE | INE542W01025 | Equity (Operating Energy) | Mar 31 | IndiaAPI + Official IR + Rating | V2 Valuation Adapter Eligible (once DB Release approved) |
| PGINVIT | NSE | INE0GGX23010 | InvIT (invit subtype) | Mar 31 | IndiaAPI + Official IR + SEBI/Rating | InvIT subtype — cash distribution / NAV workflow; excluded from V2 operating-equity adapter |
| MINDSPACE | NSE | INE0CCU25019 | REIT (reit subtype) | Mar 31 | IndiaAPI + Official IR + SEBI/Rating | REIT subtype — NDCF / NAV workflow; excluded from V2 operating-equity adapter |
| 120716 | AMFI | INF209K01YM2 | Mutual Fund (UTI Nifty 50 Direct) | Mar 31 | AMFI Official + AMC Factsheet | Instrument accounting basis; excluded from equity V2 valuation adapter |
| AAPL | NASDAQ | US0378331005 | US Equity (Sep FY) | Sep 30 | SEC EDGAR XBRL + Official IR | USD NASDAQ equity; excluded from NSE INR V2 adapter |

## 2. IndiaAPI 21-Field Utilization Audit (Offline TCS Fixture)

- **Extracted Fields**: 0/18
- **Missing Fields**: 0

| Field | Status | Used In Calculations | Target Sections |
|---|---|---|---|
| `companyName` | `missing` | No |  |
| `industry` | `missing` | No |  |
| `companyProfile` | `missing` | No |  |
| `currentPrice` | `missing` | No |  |
| `percentChange` | `missing` | No |  |
| `yearHigh` | `missing` | No |  |
| `yearLow` | `missing` | No |  |
| `stockDetailsReusableData` | `missing` | No |  |
| `keyMetrics` | `missing` | No |  |
| `financials` | `missing` | No |  |
| `shareholding` | `missing` | No |  |
| `analystView` | `missing` | No |  |
| `recosBar` | `missing` | No |  |
| `recentNews` | `missing` | No |  |
| `stockCorporateActionData` | `missing` | No |  |
| `stockTechnicalData` | `missing` | No |  |
| `riskMeter` | `missing` | No |  |
| `historical_data` | `unsupported` | No |  |

## 3. V2 GovernedReviewer 9 CORE Mandatory Metrics Mapping

| Valuation / Adapter Field | Research Evidence Metric (`NAMES`) | Units | Semantic Guardrail |
|---|---|---|---|
| `revenue` | `revenue` | INR | Explicit `vendor_revenue` or `vendor_total_revenue` scope required |
| `net_income` | `net_profit` | INR | Exact match against filing-linked primary record |
| `total_assets` | `total_assets` | INR | Exact scale verification (`1, 1e3, 1e5, 1e6, 1e7, 1e9`) |
| `total_equity` | `equity` | INR | Consolidated/standalone basis separation enforced |
| `total_liabilities` | `total_liabilities` | INR | Balance sheet integrity checks |
| `operating_cash_flow` | `operating_cash_flow` | INR | 12-month duration verified (`350..380` days) |
| `investing_cash_flow` | `investing_cash_flow` | INR | Added via V2 `AnnualRequest.required_metrics()` |
| `capital_expenditures` | `capital_expenditure` | INR | Signed negative in vendor cash flow; fixed-asset purchase proxy REJECTED |
| `shares_outstanding` | `outstanding_shares` | shares | Integer positive count; weighted-average / diluted shares REJECTED |
