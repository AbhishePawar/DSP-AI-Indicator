/**
 * DSP Multi-Agent Foundation Architecture (Phase 12C — Full 54-Responsibility Mapping).
 *
 * Implements the 9 lightweight shared foundation components:
 * 1. AgentRegistry (all 54 institutional responsibilities A01–A54 mapped cleanly)
 * 2. StandardAgent Contract (in ./contracts.ts)
 * 3. SharedFinancialEvidenceStore (in ./evidenceStore.ts)
 * 4. ProviderRouter (transparent multi-provider routing + fallback attribution)
 * 5. TaskDependencyManager (Kahn DAG validator & parallel wave scheduler)
 * 6. ExecutionBudgetController (configurable budgets per research mode + partial completion)
 * 7. IndependentVerificationLayer (cross-checks outputs vs locked deterministic evidence)
 * 8. AgentMonitoringService (bounded telemetry & live execution history)
 * 9. MasterResearchOrchestrator (wave-based execution over registered agents)
 *
 * Zero duplicate financial engines. Zero 54-LLM fanout. Zero unnecessary microservices.
 */

import type {
  AgentActivityClass,
  AgentAssetClassScope,
  AgentDescriptor,
  AgentDomain,
  AgentExecutionContext,
  AgentTaskResult,
  ResearchBudgetMode,
  StandardAgent,
} from "./contracts";
import { SharedFinancialEvidenceStore } from "./evidenceStore";

// ---------------------------------------------------------------------------
// 1. 54-Responsibility Institutional Catalogue (A01–A54)
// ---------------------------------------------------------------------------

export const FIFTY_FOUR_AGENT_CATALOGUE: ReadonlyArray<AgentDescriptor> = [
  // Domain 1: Data Acquisition & Market Feeds (A01–A07)
  {
    code: "A01",
    id: "symbol_identity_resolver",
    name: "Security Identification & Asset-Class Resolver",
    responsibility: "Security identification, exchange resolution, and asset-class classification",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    backing_module: "liveFinancialData.ts",
    executable_function: "fetchLiveFinancialBundle / sanitizeSymbolInput",
    actual_data_provider: "Screener.in / SEC EDGAR / AMFI MFAPI",
    permitted_tools: ["live_provider_fetch", "symbol_sanitizer"],
    depends_on: [],
    required_evidence_keys: [],
    produced_evidence_keys: ["identity"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A02",
    id: "indian_filings_adapter",
    name: "Indian Audited Filings Collector (Screener)",
    responsibility: "Multi-source financial research: Indian annual/quarterly statements, ratios & schedules",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    backing_module: "liveFinancialData.ts",
    executable_function: "fetchLiveFinancialBundle (Screener adapter)",
    actual_data_provider: "Screener.in (BSE/NSE audited filings)",
    permitted_tools: ["https_fetch_allowlisted", "html_table_parser"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["raw_statements_in"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A03",
    id: "indiaapi_enrichment_adapter",
    name: "Primary Indian Financial Data Collector (IndiaAPI)",
    responsibility: "Primary Indian financial provider: market quotes, historical prices, statements, balance sheet, cash flow, ratios, shareholding, peers, corporate events & news",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    activity_class: "external_collector",
    backing_module: "indiaApiAdapter.ts",
    executable_function: "fetchIndiaApiEnrichment / fetchIndiaApiHistoricalPrices / buildFieldLevelProviderRouting",
    actual_data_provider: "stock.indianapi.in (Primary Indian provider; requires INDIANAPI_API_KEY)",
    permitted_tools: ["https_fetch_indiaapi", "cooldown_circuit_breaker", "field_provider_router"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["indiaapi_enrichment"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit", "etf"],
    uses_llm: false,
  },
  {
    code: "A04",
    id: "sec_edgar_xbrl_adapter",
    name: "US SEC EDGAR XBRL CompanyFacts Collector",
    responsibility: "Multi-source financial research: US GAAP XBRL 10-K/10-Q financial facts",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    activity_class: "external_collector",
    backing_module: "liveFinancialData.ts",
    executable_function: "fetchLiveFinancialBundle (SEC EDGAR adapter)",
    actual_data_provider: "data.sec.gov (SEC EDGAR XBRL)",
    permitted_tools: ["https_fetch_sec_edgar", "xbrl_normalizer"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["raw_statements_us"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A05",
    id: "amfi_mfapi_nav_adapter",
    name: "AMFI / MFAPI Mutual Fund NAV Collector",
    responsibility: "Multi-source financial research: AMFI daily NAV series & scheme metadata",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    activity_class: "external_collector",
    backing_module: "liveFinancialData.ts",
    executable_function: "fetchLiveFinancialBundle (MFAPI adapter)",
    actual_data_provider: "api.mfapi.in (AMFI NAV)",
    permitted_tools: ["https_fetch_mfapi"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["mf_nav_series"],
    asset_classes: ["mutual_fund", "fixed_income"],
    uses_llm: false,
  },
  {
    code: "A06",
    id: "historical_price_benchmark_adapter",
    name: "Historical Market Data & Statistical Risk Collector",
    responsibility: "Corporate-action-adjusted daily equity/ETF & benchmark (^NSEI/^GSPC) price series for OLS beta, volatility, drawdown & Sharpe",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    activity_class: "external_collector",
    backing_module: "historicalMarketData.ts",
    executable_function: "fetchHistoricalMarketRiskBundle / computeHistoricalRiskAnalytics",
    actual_data_provider: "IndiaAPI /historical_data (primary when configured) + Yahoo Finance v8 adjusted chart API (live fallback)",
    permitted_tools: ["https_fetch_indiaapi", "https_fetch_yahoo_v8", "historical_series_aligner", "ols_beta_engine"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["historical_returns"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit", "etf"],
    uses_llm: false,
  },
  {
    code: "A07",
    id: "news_corporate_events_researcher",
    name: "News & Corporate Events Researcher",
    responsibility: "News research & corporate announcement tracking from live feeds",
    domain: "data_acquisition",
    execution_mode: "provider_adapter",
    implementation_status: "active_adapter",
    backing_module: "agents/specialists.ts",
    executable_function: "executeNewsCorporateEventsAgent",
    actual_data_provider: "IndiaAPI recent_news + BSE/Screener corporate announcements",
    permitted_tools: ["indiaapi_news_reader", "filing_announcement_parser"],
    depends_on: ["symbol_identity_resolver", "indiaapi_enrichment_adapter"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["news_events"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },

  // Domain 2: Primary Document Retrieval & Extraction (A08–A13)
  {
    code: "A08",
    id: "crisil_rationale_parser",
    name: "CRISIL HTML Credit Rationale Extractor",
    responsibility: "Document retrieval & extraction of CRISIL credit rating rationales",
    domain: "document_intelligence",
    execution_mode: "document_parser",
    implementation_status: "active_adapter",
    backing_module: "documentAnalyzer.ts",
    executable_function: "retrieveAndAnalyzePrimaryDocuments (CRISIL HTML)",
    actual_data_provider: "www.crisil.com (allowlisted HTTPS)",
    permitted_tools: ["https_fetch_allowlisted", "html_rationale_extractor"],
    depends_on: ["indian_filings_adapter"],
    required_evidence_keys: ["raw_statements_in"],
    produced_evidence_keys: ["doc_crisil"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A09",
    id: "care_pdf_rationale_parser",
    name: "CARE Ratings Bounded PDF Extractor",
    responsibility: "Document retrieval & page-referenced bounded PDF extraction of CARE rating reports",
    domain: "document_intelligence",
    execution_mode: "document_parser",
    implementation_status: "active_adapter",
    backing_module: "pdfTextExtractor.ts",
    executable_function: "extractPdfTextBounded + retrieveAndAnalyzePrimaryDocuments",
    actual_data_provider: "www.careratings.com (allowlisted HTTPS PDF)",
    permitted_tools: ["https_fetch_allowlisted", "bounded_pdf_extractor"],
    depends_on: ["indian_filings_adapter"],
    required_evidence_keys: ["raw_statements_in"],
    produced_evidence_keys: ["doc_care_pdf"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A10",
    id: "icra_rationale_parser",
    name: "ICRA Rating Report & Embedded PDF Extractor",
    responsibility: "Document retrieval & extraction of ICRA rating rationales & embedded PDFs",
    domain: "document_intelligence",
    execution_mode: "document_parser",
    implementation_status: "active_adapter",
    backing_module: "documentAnalyzer.ts",
    executable_function: "retrieveAndAnalyzePrimaryDocuments (ICRA resolver)",
    actual_data_provider: "www.icra.in (allowlisted HTTPS)",
    permitted_tools: ["https_fetch_allowlisted", "bounded_pdf_extractor", "html_rationale_extractor"],
    depends_on: ["indian_filings_adapter"],
    required_evidence_keys: ["raw_statements_in"],
    produced_evidence_keys: ["doc_icra"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A11",
    id: "annual_quarterly_filing_extractor",
    name: "Annual Report & Quarterly Results PDF Extractor",
    responsibility: "Document retrieval & bounded PDF extraction of BSE/NSE annual reports & quarterly filings",
    domain: "document_intelligence",
    execution_mode: "document_parser",
    implementation_status: "active_adapter",
    backing_module: "pdfTextExtractor.ts",
    executable_function: "extractPdfTextBounded + classifyDocumentType",
    actual_data_provider: "www.bseindia.com / archives.nseindia.com (allowlisted HTTPS)",
    permitted_tools: ["https_fetch_allowlisted", "bounded_pdf_extractor"],
    depends_on: ["indian_filings_adapter"],
    required_evidence_keys: ["raw_statements_in"],
    produced_evidence_keys: ["doc_exchange_filings"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A12",
    id: "investor_presentation_extractor",
    name: "Investor Presentation Deck Extractor",
    responsibility: "Document retrieval & bounded PDF extraction of investor presentation decks",
    domain: "document_intelligence",
    execution_mode: "document_parser",
    implementation_status: "active_adapter",
    backing_module: "pdfTextExtractor.ts",
    executable_function: "extractPdfTextBounded (investor_presentation)",
    actual_data_provider: "BSE/NSE filing links (when published for security)",
    permitted_tools: ["https_fetch_allowlisted", "bounded_pdf_extractor"],
    depends_on: ["indian_filings_adapter"],
    required_evidence_keys: ["raw_statements_in"],
    produced_evidence_keys: ["doc_presentation"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A13",
    id: "earnings_transcript_extractor",
    name: "Earnings Call Transcript & Concall Researcher",
    responsibility: "Earnings call research & bounded PDF extraction of management concall transcripts",
    domain: "document_intelligence",
    execution_mode: "document_parser",
    implementation_status: "active_adapter",
    backing_module: "pdfTextExtractor.ts",
    executable_function: "extractPdfTextBounded (earnings_transcript)",
    actual_data_provider: "BSE/NSE concall transcript links (when published for security)",
    permitted_tools: ["https_fetch_allowlisted", "bounded_pdf_extractor"],
    depends_on: ["indian_filings_adapter"],
    required_evidence_keys: ["raw_statements_in"],
    produced_evidence_keys: ["doc_transcript"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },

  // Domain 3: Financial Statement Extraction, Normalization & Forensic Reconciliation (A14–A20)
  {
    code: "A14",
    id: "statement_normalizer",
    name: "Multi-Period Financial Statement Extractor & Normalizer",
    responsibility: "Financial statement extraction & multi-year P&L, Balance Sheet and Cash Flow normalization",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "computeDeterministicMetrics",
    actual_data_provider: "Normalized provider bundle (Screener/SEC/MFAPI)",
    permitted_tools: ["deterministic_accounting_engine"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["normalized_statements"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A15",
    id: "evidence_reconciliation_auditor",
    name: "Evidence Reconciliation, Cash & Lease Auditor",
    responsibility: "Evidence reconciliation: strict cash vs investments, Ind-AS 116 lease separation, evidence authorization gate",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "computeDeterministicMetrics + evidenceAudit gate",
    actual_data_provider: "Normalized balance-sheet schedules",
    permitted_tools: ["deterministic_accounting_engine", "evidence_authorization_gate"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["evidence_reconciliation"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A16",
    id: "fcf_capex_reconciler",
    name: "OCF, Gross/Net CapEx & Basic FCF Reconciler",
    responsibility: "Financial statement analysis: operating cash flow, gross/net CapEx & basic FCF schedule",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "computeDeterministicMetrics (FCF schedule)",
    actual_data_provider: "Audited cash-flow statements",
    permitted_tools: ["deterministic_accounting_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["fcf_schedule"],
    asset_classes: ["equity", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A17",
    id: "fcff_fcfe_accounting_reconciler",
    name: "Ind-AS / US-GAAP Strict FCFF & FCFE Reconciler",
    responsibility: "Evidence reconciliation: accounting-standard-aware Unlevered FCFF & FCFE reconciliation",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "valuationReconciliation.ts",
    executable_function: "computeFcffFcfeReconciliation",
    actual_data_provider: "Audited cash-flow & interest schedules",
    permitted_tools: ["fcff_fcfe_reconciler"],
    depends_on: ["fcf_capex_reconciler"],
    required_evidence_keys: ["fcf_schedule"],
    produced_evidence_keys: ["fcff_fcfe_reconciliation"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A18",
    id: "working_capital_efficiency",
    name: "Working Capital & Cash Conversion Cycle Analyst",
    responsibility: "Financial statement analysis: debtor days, inventory days, payable days & CCC trends",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "executeWorkingCapitalAgent",
    actual_data_provider: "Screener efficiency_ratios / audited working capital",
    permitted_tools: ["deterministic_accounting_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["working_capital"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A19",
    id: "quarterly_momentum_tracker",
    name: "Trailing 8-Quarter YoY Financial Statement Analyst",
    responsibility: "Financial statement analysis: quarterly revenue, margin & PAT YoY momentum",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "executeQuarterlyMomentumAgent",
    actual_data_provider: "Quarterly financial filings",
    permitted_tools: ["deterministic_accounting_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["quarterly_trends"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A20",
    id: "forensic_accounting_screener",
    name: "Forensic Accounting & Accruals Screener",
    responsibility: "Forensic accounting: OCF/PAT cash conversion, accrual divergence, tax rate & working-capital red flags",
    domain: "financial_accounting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeForensicAccountingAgent",
    actual_data_provider: "Audited multi-year P&L, Balance Sheet & Cash Flow",
    permitted_tools: ["forensic_accrual_screener"],
    depends_on: ["fcf_capex_reconciler", "working_capital_efficiency"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["forensic_flags"],
    asset_classes: ["equity"],
    uses_llm: false,
  },

  // Domain 4: Sector, Industry, Competitor & Asset-Specific Specialists (A21–A28)
  {
    code: "A21",
    id: "banking_asset_quality_specialist",
    name: "Banking GNPA / NNPA / PCR & Asset Quality Specialist",
    responsibility: "Asset-specific analysis: Bank GNPA, NNPA, PCR, slippage & credit-cost diagnostics",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "extractSectorSpecificMetrics (Bank asset quality)",
    actual_data_provider: "Screener filings + CRISIL/CARE/ICRA rating rationales",
    permitted_tools: ["sector_metrics_engine", "document_metric_extractor"],
    depends_on: ["statement_normalizer", "crisil_rationale_parser"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["bank_asset_quality"],
    asset_classes: ["bank_nbfc"],
    uses_llm: false,
  },
  {
    code: "A22",
    id: "banking_liability_nim_specialist",
    name: "Banking CASA, CD Ratio, NIM & CRAR Specialist",
    responsibility: "Asset-specific analysis: Bank deposit franchise, CASA, NIM, ROA & Basel III CRAR",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "extractSectorSpecificMetrics (Bank liability/NIM)",
    actual_data_provider: "Screener filings + rating rationales",
    permitted_tools: ["sector_metrics_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["bank_liability_metrics"],
    asset_classes: ["bank_nbfc"],
    uses_llm: false,
  },
  {
    code: "A23",
    id: "nbfc_aum_cof_specialist",
    name: "NBFC AUM, Cost of Funds & Spread Specialist",
    responsibility: "Asset-specific analysis: NBFC AUM growth, borrowing mix, cost of funds & leverage",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "extractSectorSpecificMetrics (NBFC)",
    actual_data_provider: "Screener filings + rating rationales",
    permitted_tools: ["sector_metrics_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["nbfc_metrics"],
    asset_classes: ["bank_nbfc"],
    uses_llm: false,
  },
  {
    code: "A24",
    id: "reit_invit_operating_specialist",
    name: "REIT / InvIT Occupancy, WALE, LTV & NDCF Specialist",
    responsibility: "Asset-specific analysis: REIT/InvIT occupancy, WALE, LTV, distribution yield & NDCF",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "extractSectorSpecificMetrics (REIT/InvIT)",
    actual_data_provider: "Screener filings + CRISIL/CARE PDF rationales",
    permitted_tools: ["sector_metrics_engine", "document_metric_extractor"],
    depends_on: ["statement_normalizer", "care_pdf_rationale_parser"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["reit_invit_operating_kpis"],
    asset_classes: ["reit_invit"],
    uses_llm: false,
  },
  {
    code: "A25",
    id: "mutual_fund_nav_risk_specialist",
    name: "Mutual Fund Rolling CAGR, Drawdown & Sharpe Specialist",
    responsibility: "Asset-specific analysis: Mutual fund trailing returns, volatility, max drawdown & Sharpe ratio",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "liveFinancialData.ts",
    executable_function: "computeMutualFundMetrics",
    actual_data_provider: "api.mfapi.in (AMFI NAV)",
    permitted_tools: ["mf_nav_analytics_engine"],
    depends_on: ["amfi_mfapi_nav_adapter"],
    required_evidence_keys: ["mf_nav_series"],
    produced_evidence_keys: ["mf_risk_metrics"],
    asset_classes: ["mutual_fund"],
    uses_llm: false,
  },
  {
    code: "A26",
    id: "industry_structure_researcher",
    name: "Industry Structure & Sector Dynamics Analyst",
    responsibility: "Industry research: sector classification, margin dispersion & industry capital intensity",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeIndustryStructureAgent",
    actual_data_provider: "Screener sector taxonomy + peer comparison + rating rationales",
    permitted_tools: ["sector_metrics_engine", "peer_distribution_analyzer"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["industry_structure"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A27",
    id: "competitor_benchmarking_analyst",
    name: "Competitor Analysis & Peer Positioning Specialist",
    responsibility: "Competitor analysis: head-to-head ROCE, growth, market cap & valuation rank vs sector peers",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeCompetitorBenchmarkingAgent",
    actual_data_provider: "Screener peer_comparison table + IndiaAPI peer list",
    permitted_tools: ["peer_distribution_analyzer"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["competitor_benchmark"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A28",
    id: "macroeconomic_regulatory_researcher",
    name: "Macroeconomic, Rate & Regulatory Sensitivity Analyst",
    responsibility: "Macroeconomic research: sovereign Rf, currency/export exposure, rate sensitivity & regulatory drivers",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeMacroeconomicResearchAgent",
    actual_data_provider: "Sovereign yield benchmarks + sector profile + credit rationale risk factors",
    permitted_tools: ["macro_sensitivity_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["macro_regulatory_profile"],
    asset_classes: ["all"],
    uses_llm: false,
  },

  // Domain 5: Valuation Modeling Suite (A29–A35)
  {
    code: "A29",
    id: "statistical_beta_wacc_calibrator",
    name: "Statistical Beta & Company-Calibrated CAPM / WACC Engine",
    responsibility: "DCF valuation input calibration: OLS statistical beta (when available), CAPM Ke, after-tax Kd & WACC",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "valuationReconciliation.ts",
    executable_function: "computeStatisticalOlsBeta + computeAssetClassValuation (WACC)",
    actual_data_provider: "Audited debt/tax structure + sovereign Rf/ERP (+ OLS returns when available)",
    permitted_tools: ["ols_beta_engine", "wacc_capm_engine"],
    depends_on: ["statement_normalizer", "historical_price_benchmark_adapter"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["wacc_calibration"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A30",
    id: "two_stage_dcf_modeler",
    name: "2-Stage Equity DCF & Net-Cash Bridge Valuation Engine",
    responsibility: "DCF valuation: 2-stage discounted cash flow intrinsic value & net-cash/debt bridge",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "computeAssetClassValuation (2-Stage Equity DCF)",
    actual_data_provider: "Audited FCF schedule + WACC calibration + balance-sheet bridge",
    permitted_tools: ["dcf_valuation_engine"],
    depends_on: ["fcf_capex_reconciler", "statistical_beta_wacc_calibrator"],
    required_evidence_keys: ["fcf_schedule", "wacc_calibration"],
    produced_evidence_keys: ["dcf_valuation"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A31",
    id: "reverse_dcf_expectations_modeler",
    name: "Reverse DCF Market-Implied Growth Expectations Engine",
    responsibility: "Reverse DCF: bisects 5Y FCF CAGR implied by current market price vs historical compounding",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "computeReverseDcfExpectations",
    actual_data_provider: "Live CMP + audited FCF base + calibrated WACC & terminal growth",
    permitted_tools: ["reverse_dcf_bisection_solver"],
    depends_on: ["two_stage_dcf_modeler"],
    required_evidence_keys: ["dcf_valuation"],
    produced_evidence_keys: ["reverse_dcf"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A32",
    id: "relative_peer_multiples_modeler",
    name: "Relative Peer Multiples Valuation Engine",
    responsibility: "Relative valuation: P/E, P/B & EV/EBITDA spread vs live sector peer medians",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeRelativeValuationAgent",
    actual_data_provider: "Live CMP + Screener peer_comparison multiples",
    permitted_tools: ["relative_multiples_engine"],
    depends_on: ["competitor_benchmarking_analyst"],
    required_evidence_keys: ["competitor_benchmark"],
    produced_evidence_keys: ["relative_valuation"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A33",
    id: "asset_class_valuation_modeler",
    name: "Bank/NBFC Justified P/B & REIT/InvIT Yield-NAV Modeler",
    responsibility: "Asset-specific valuation: Justified P/B for Banks/NBFCs and Distribution Yield/NAV for REITs/InvITs",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "computeAssetClassValuation (Bank P/B & REIT Yield-NAV)",
    actual_data_provider: "Audited BVPS, ROE, DPU, NAV & market price",
    permitted_tools: ["bank_pb_engine", "reit_yield_nav_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["asset_class_valuation"],
    asset_classes: ["bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A34",
    id: "buffett_owner_earnings_analyst",
    name: "Buffett-Style Owner Earnings & Capital Allocation Analyst",
    responsibility: "Buffett-style analysis: Owner Earnings, Owner Earnings Yield, 10Y ROE/ROCE durability & debt payoff years",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "computeBuffettOwnerEarningsAnalysis",
    actual_data_provider: "Multi-year audited PAT, depreciation, CapEx, ROE/ROCE & net debt",
    permitted_tools: ["buffett_owner_earnings_engine"],
    depends_on: ["fcf_capex_reconciler", "economic_moat_evaluator"],
    required_evidence_keys: ["normalized_statements", "fcf_schedule"],
    produced_evidence_keys: ["buffett_analysis"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A35",
    id: "scenario_sensitivity_analyst",
    name: "Bull / Base / Bear Scenario Matrix & Assumption Ledger",
    responsibility: "Scenario analysis: WACC/growth sensitivity grid, Bull/Base/Bear intrinsic values & assumption provenance ledger",
    domain: "valuation_modeling",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "valuationReconciliation.ts",
    executable_function: "buildValuationAssumptionLedger + executeScenarioAnalysisAgent",
    actual_data_provider: "DCF / Asset-Class valuation sensitivity matrix",
    permitted_tools: ["scenario_sensitivity_engine", "assumption_ledger_builder"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["scenario_analysis"],
    asset_classes: ["all"],
    uses_llm: false,
  },

  // Domain 6: Quality, Moat, Management & Governance (A36–A41)
  {
    code: "A36",
    id: "financial_health_scorer",
    name: "Financial Health & Balance-Sheet Solvency Scorer",
    responsibility: "Financial health: 0–100 solvency, interest coverage, liquidity & leverage durability score",
    domain: "quality_governance",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "buildLiveAnalyseResponse (Financial Health scoring engine)",
    actual_data_provider: "Audited balance-sheet & cash-flow metrics",
    permitted_tools: ["deterministic_scoring_engine"],
    depends_on: ["evidence_reconciliation_auditor"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["financial_health_score"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A37",
    id: "business_quality_scorer",
    name: "Business Quality & Capital Efficiency Scorer",
    responsibility: "Business quality: 0–100 operating consistency, capital efficiency & reinvestment quality score",
    domain: "quality_governance",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "buildLiveAnalyseResponse (Business Quality scoring engine)",
    actual_data_provider: "Multi-year profitability, ROCE/ROE & cash conversion metrics",
    permitted_tools: ["deterministic_scoring_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["business_quality_score"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A38",
    id: "economic_moat_evaluator",
    name: "Economic Moat & ROCE Durability Analyst",
    responsibility: "Economic moat: sustained ROCE spread over WACC, pricing power & margin stability",
    domain: "quality_governance",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeEconomicMoatAgent",
    actual_data_provider: "Multi-year ROCE/OPM series + peer comparison",
    permitted_tools: ["moat_durability_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["moat_assessment"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A39",
    id: "management_capital_allocation_assessor",
    name: "Management Quality & Capital Allocation Assessor",
    responsibility: "Management assessment: reinvestment return on incremental capital, dividend/buyback discipline & execution",
    domain: "quality_governance",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeManagementAssessmentAgent",
    actual_data_provider: "Audited dividend payout, CapEx reinvestment & ROCE track record",
    permitted_tools: ["capital_allocation_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["management_assessment"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A40",
    id: "corporate_governance_assessor",
    name: "Corporate Governance & Shareholding Integrity Analyst",
    responsibility: "Corporate governance: promoter holding trend, institutional FII/DII ownership & governance flags",
    domain: "quality_governance",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeCorporateGovernanceAgent",
    actual_data_provider: "Screener quarterly shareholding pattern + qualitative governance signals",
    permitted_tools: ["governance_shareholding_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["governance_assessment"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A41",
    id: "growth_durability_evaluator",
    name: "Compounding & Reinvestment Runway Analyst",
    responsibility: "Growth durability: 3Y/5Y/10Y revenue & PAT CAGR durability and quarterly trajectory",
    domain: "quality_governance",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeGrowthDurabilityAgent",
    actual_data_provider: "Multi-year & quarterly income statements",
    permitted_tools: ["growth_compounding_engine"],
    depends_on: ["quarterly_momentum_tracker"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["growth_assessment"],
    asset_classes: ["all"],
    uses_llm: false,
  },

  // Domain 7: Risk, Credit & Contrarian Red-Team (A42–A45)
  {
    code: "A42",
    id: "credit_rating_liquidity_assessor",
    name: "External Credit Rating & Liquidity Cushion Analyst",
    responsibility: "Risk analysis: consolidated CRISIL/CARE/ICRA rating, outlook & liquidity cushion from primary documents",
    domain: "risk_forensics",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "documentAnalyzer.ts",
    executable_function: "executeCreditRatingLiquidityAgent",
    actual_data_provider: "Analyzed CRISIL HTML, CARE PDF & ICRA rating documents",
    permitted_tools: ["document_evidence_aggregator"],
    depends_on: ["crisil_rationale_parser", "care_pdf_rationale_parser", "icra_rationale_parser"],
    required_evidence_keys: [],
    produced_evidence_keys: ["credit_liquidity_assessment"],
    asset_classes: ["equity", "bank_nbfc", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A43",
    id: "leverage_refinancing_risk_assessor",
    name: "Leverage, Debt Maturity & Refinancing Risk Analyst",
    responsibility: "Risk analysis: net debt/equity, interest coverage & FCFF leverage distortion warning",
    domain: "risk_forensics",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "valuationReconciliation.ts",
    executable_function: "executeLeverageRiskAgent",
    actual_data_provider: "Audited balance sheet + FCFF/FCFE leverage reconciliation",
    permitted_tools: ["leverage_risk_engine"],
    depends_on: ["evidence_reconciliation_auditor"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["leverage_risk"],
    asset_classes: ["equity", "reit_invit"],
    uses_llm: false,
  },
  {
    code: "A44",
    id: "comprehensive_risk_profiler",
    name: "Multi-Factor Investment Risk & Downside Profiler",
    responsibility: "Risk analysis: structured financial, business, valuation, credit & governance risk matrix",
    domain: "risk_forensics",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "executeComprehensiveRiskAgent",
    actual_data_provider: "Combined financial, credit, forensic & valuation evidence",
    permitted_tools: ["risk_matrix_engine"],
    depends_on: ["financial_health_scorer", "corporate_governance_assessor"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["risk_profile"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A45",
    id: "contrarian_red_team_analyst",
    name: "Independent Contrarian & Disconfirming-Evidence Analyst",
    responsibility: "Contrarian research: systematic bear-case red-team thesis testing every bull assumption against audited data",
    domain: "risk_forensics",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "computeContrarianRedTeamAnalysis",
    actual_data_provider: "Audited financial ratios, reverse DCF implied expectations, forensic flags & document risks",
    permitted_tools: ["contrarian_red_team_engine"],
    depends_on: ["comprehensive_risk_profiler", "economic_moat_evaluator"],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["contrarian_red_team"],
    asset_classes: ["all"],
    uses_llm: false,
  },

  // Domain 8: Investment Committee & 17-Section Reporting (A46–A49)
  {
    code: "A46",
    id: "investment_committee_aggregator",
    name: "Investment Committee Multi-Pillar Consensus Engine",
    responsibility: "Investment committee: synthesizes valuation, quality, health, risk & contrarian signals into deterministic decision",
    domain: "synthesis_reporting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "executeInvestmentCommitteeAgent",
    actual_data_provider: "All upstream locked deterministic pillars",
    permitted_tools: ["committee_consensus_engine"],
    depends_on: [
      "financial_health_scorer",
      "business_quality_scorer",
      "economic_moat_evaluator",
      "management_capital_allocation_assessor",
      "corporate_governance_assessor",
      "contrarian_red_team_analyst",
    ],
    required_evidence_keys: ["normalized_statements"],
    produced_evidence_keys: ["committee_verdict"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A47",
    id: "batched_narrative_synthesizer",
    name: "Single-Call Batched Gemini Narrative Synthesizer",
    responsibility: "Research report generation: single batched LLM synthesis over locked verified evidence (zero numeric invention)",
    domain: "synthesis_reporting",
    execution_mode: "batched_llm_synthesis",
    implementation_status: "active_adapter",
    backing_module: "financialPipeline.ts",
    executable_function: "buildLiveAnalyseResponse (Gemini batched narrative)",
    actual_data_provider: "Gemini API (GEMINI_API_KEY) grounded exclusively on locked evidence",
    permitted_tools: ["gemini_batched_synthesizer"],
    depends_on: ["investment_committee_aggregator"],
    required_evidence_keys: ["committee_verdict"],
    produced_evidence_keys: ["narrative_sections"],
    asset_classes: ["all"],
    uses_llm: true,
  },
  {
    code: "A48",
    id: "seventeen_section_report_assembler",
    name: "17-Section Institutional Research Report Generator",
    responsibility: "Research report generation: maps structured evidence & narratives across all 17 institutional report sections",
    domain: "synthesis_reporting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeSeventeenSectionAssemblerAgent",
    actual_data_provider: "Locked financial metrics, valuation, risk, committee verdict & narratives",
    permitted_tools: ["report_section_mapper"],
    depends_on: ["investment_committee_aggregator", "batched_narrative_synthesizer"],
    required_evidence_keys: ["committee_verdict"],
    produced_evidence_keys: ["report_sections_17"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A49",
    id: "evidence_matrix_citation_builder",
    name: "Section 17 Document & Source Evidence Matrix Builder",
    responsibility: "Research report generation: builds Section 17 source URLs, document IDs, publication dates & page citations",
    domain: "synthesis_reporting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeEvidenceMatrixCitationAgent",
    actual_data_provider: "Analyzed document evidence_references + provider source URLs",
    permitted_tools: ["citation_matrix_builder"],
    depends_on: ["seventeen_section_report_assembler"],
    required_evidence_keys: ["report_sections_17"],
    produced_evidence_keys: ["section_17_matrix"],
    asset_classes: ["all"],
    uses_llm: false,
  },

  // Domain 9: Independent Audit, Fact Checking, QA & Website Monitoring (A50–A54)
  {
    code: "A50",
    id: "independent_financial_auditor",
    name: "Independent Financial Audit & Numeric Immutability Verifier",
    responsibility: "Independent financial audit: verifies locked deterministic metrics, cash/debt bridge consistency & zero overwrite conflicts",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeIndependentFinancialAuditAgent",
    actual_data_provider: "SharedFinancialEvidenceStore locked snapshot + accounting checks",
    permitted_tools: ["numeric_immutability_auditor"],
    depends_on: ["seventeen_section_report_assembler"],
    required_evidence_keys: ["report_sections_17"],
    produced_evidence_keys: ["independent_financial_audit"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A51",
    id: "fact_checking_citation_verifier",
    name: "Cross-Source Fact Checking & Claim-to-Evidence Verifier",
    responsibility: "Fact checking: verifies every headline KPI, rating & valuation claim traces back to a verified source/document",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeFactCheckingAgent",
    actual_data_provider: "Section 17 citations + evidence store provenance records",
    permitted_tools: ["citation_fact_checker"],
    depends_on: ["evidence_matrix_citation_builder"],
    required_evidence_keys: ["section_17_matrix"],
    produced_evidence_keys: ["fact_check_report"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A52",
    id: "mandatory_coverage_gate_verifier",
    name: "Asset-Class Mandatory Coverage & Confidence-Cap Gate",
    responsibility: "Final quality assurance: enforces asset-class mandatory evidence coverage & provisional confidence caps",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    backing_module: "financialPipeline.ts",
    executable_function: "executeMandatoryCoverageGateAgent",
    actual_data_provider: "Scoring audit coverage matrix",
    permitted_tools: ["coverage_gate_verifier"],
    depends_on: ["investment_committee_aggregator"],
    required_evidence_keys: ["committee_verdict"],
    produced_evidence_keys: ["verification_coverage"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A53",
    id: "final_report_quality_assurance",
    name: "Final 17-Section QA, SEBI Non-Advice & Fallback Auditor",
    responsibility: "Final quality assurance: verifies 17-section completeness, fallback transparency & SEBI research non-advice compliance",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeFinalQualityAssuranceAgent",
    actual_data_provider: "Report sections, independent audit, fact check & provider diagnostics",
    permitted_tools: ["final_qa_verifier", "sebi_disclosure_checker"],
    depends_on: [
      "independent_financial_auditor",
      "fact_checking_citation_verifier",
      "mandatory_coverage_gate_verifier",
    ],
    required_evidence_keys: ["independent_financial_audit", "fact_check_report"],
    produced_evidence_keys: ["final_qa_attestation"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A54",
    id: "website_platform_monitor",
    name: "Website Endpoint Health, Latency & Provider Telemetry Monitor",
    responsibility: "Website monitoring: records request latency, provider health, cache hit ratio & orchestrator SLA telemetry",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    backing_module: "agents/specialists.ts",
    executable_function: "executeWebsiteMonitorAgent",
    actual_data_provider: "Runtime diagnostics, provider latency & AgentMonitoringService",
    permitted_tools: ["platform_telemetry_recorder"],
    depends_on: ["final_report_quality_assurance"],
    required_evidence_keys: ["final_qa_attestation"],
    produced_evidence_keys: ["website_monitoring_snapshot"],
    asset_classes: ["all"],
    uses_llm: false,
  },
];

// ---------------------------------------------------------------------------
// 1B. Extended Specialist & Control-Plane Coverage (A55–A68, Phase 12D.6)
// Zero extra LLM calls — lightweight deterministic, verifier & monitoring agents.
// ---------------------------------------------------------------------------

export const EXTENDED_SPECIALIST_CATALOGUE: ReadonlyArray<AgentDescriptor> = [
  {
    code: "A55",
    id: "etf_tracking_analyst",
    name: "ETF Structure & Benchmark Tracking Difference Analyst",
    responsibility: "ETF analysis: annualized return vs benchmark, tracking difference, tracking error, liquidity range & Sharpe",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "original_analysis",
    backing_module: "agents/specialists.ts",
    executable_function: "executeEtfTrackingAgent",
    actual_data_provider: "Yahoo Finance v8 / IndiaAPI adjusted ETF & benchmark closes",
    permitted_tools: ["historical_series_aligner", "tracking_error_engine"],
    depends_on: ["historical_price_benchmark_adapter"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["etf_tracking_analysis"],
    asset_classes: ["etf"],
    uses_llm: false,
  },
  {
    code: "A56",
    id: "fixed_income_bond_analyst",
    name: "Fixed-Income & Corporate Bond Credit Yield Analyst",
    responsibility: "Fixed-income & corporate bond analysis: credit rating quality, duration/yield proxy, debt service coverage & refinancing risk",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "original_analysis",
    backing_module: "agents/specialists.ts",
    executable_function: "executeFixedIncomeBondAgent",
    actual_data_provider: "AMFI debt/gilt NAV + CRISIL/CARE/ICRA rating documents + issuer debt profile",
    permitted_tools: ["credit_spread_analyzer", "debt_coverage_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["fixed_income_analysis"],
    asset_classes: ["fixed_income", "mutual_fund", "reit_invit", "bank_nbfc"],
    uses_llm: false,
  },
  {
    code: "A57",
    id: "gsec_yield_curve_analyst",
    name: "Government Securities & Sovereign Yield Curve Analyst",
    responsibility: "Government securities analysis: sovereign 10Y G-Sec / US Treasury benchmark, real yield & duration sensitivity",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "original_analysis",
    backing_module: "agents/specialists.ts",
    executable_function: "executeGsecYieldCurveAgent",
    actual_data_provider: "Sovereign yield benchmarks + AMFI Gilt NAV series",
    permitted_tools: ["sovereign_yield_engine"],
    depends_on: ["macroeconomic_regulatory_researcher"],
    required_evidence_keys: ["macro_regulatory_profile"],
    produced_evidence_keys: ["gsec_yield_curve"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A58",
    id: "international_equities_analyst",
    name: "International Equities & Cross-Border FX Analyst",
    responsibility: "International equities: US-GAAP accounting normalization, USD currency risk, S&P 500 beta & cross-border comparability",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "original_analysis",
    backing_module: "agents/specialists.ts",
    executable_function: "executeInternationalEquitiesAgent",
    actual_data_provider: "SEC EDGAR XBRL + Yahoo Finance v8 USD market series",
    permitted_tools: ["us_gaap_comparability_engine"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["international_equity_profile"],
    asset_classes: ["equity"],
    uses_llm: false,
  },
  {
    code: "A59",
    id: "mf_portfolio_overlap_analyst",
    name: "Mutual Fund Category Concentration & Overlap Analyst",
    responsibility: "Mutual fund analysis: category benchmark alignment, style concentration, rolling drawdown & overlap risk disclosures",
    domain: "sector_specialists",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "original_analysis",
    backing_module: "agents/specialists.ts",
    executable_function: "executeMfPortfolioOverlapAgent",
    actual_data_provider: "AMFI MFAPI scheme metadata & NAV series",
    permitted_tools: ["mf_overlap_disclosure_engine"],
    depends_on: ["mutual_fund_nav_risk_specialist"],
    required_evidence_keys: ["mf_risk_metrics"],
    produced_evidence_keys: ["mf_overlap_assessment"],
    asset_classes: ["mutual_fund"],
    uses_llm: false,
  },
  {
    code: "A60",
    id: "ai_cost_optimizer",
    name: "AI Token & Cost Optimization Controller",
    responsibility: "AI cost optimization: tracks LLM call discipline (strictly batched), token estimate & INR cost per research report",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "monitoring_control",
    backing_module: "agents/specialists.ts",
    executable_function: "executeAiCostOptimizerAgent",
    actual_data_provider: "Gemini AI context audit & ExecutionBudgetController",
    permitted_tools: ["token_cost_estimator"],
    depends_on: ["batched_narrative_synthesizer"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["ai_cost_report"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A61",
    id: "api_health_monitor",
    name: "External API Availability & Rate-Limit Monitor",
    responsibility: "API monitoring: evaluates live HTTP availability, latency, cooldowns & fallback activation across all external providers",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "monitoring_control",
    backing_module: "agents/specialists.ts",
    executable_function: "executeApiHealthMonitorAgent",
    actual_data_provider: "ProviderDiagnosticsSnapshot & IndiaAPI/Python status probes",
    permitted_tools: ["provider_health_auditor"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["api_health_report"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A62",
    id: "data_freshness_auditor",
    name: "Financial Data Freshness & Staleness Auditor",
    responsibility: "Financial data freshness: verifies quote timestamp, latest fiscal period age, cache status & stale-data warnings",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "independent_verifier",
    backing_module: "agents/specialists.ts",
    executable_function: "executeDataFreshnessAuditorAgent",
    actual_data_provider: "LiveFinancialBundle timestamps & fiscal period dates",
    permitted_tools: ["freshness_staleness_checker"],
    depends_on: ["statement_normalizer"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["data_freshness_audit"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A63",
    id: "app_error_diagnostics_agent",
    name: "Application Error & Pipeline Exception Diagnostician",
    responsibility: "Application error diagnosis: classifies upstream provider failures, missing feeds & partial completion root causes",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "monitoring_control",
    backing_module: "agents/specialists.ts",
    executable_function: "executeAppErrorDiagnosticsAgent",
    actual_data_provider: "Pipeline limitations, provider diagnostics & evidence rejections",
    permitted_tools: ["pipeline_error_classifier"],
    depends_on: ["evidence_reconciliation_auditor"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["error_diagnostics_report"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A64",
    id: "website_qa_monitor",
    name: "Website Quality Assurance & Payload Contract Monitor",
    responsibility: "Website QA: verifies frontend-required payload fields, zero NaN/undefined leaks & non-empty display contracts",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "independent_verifier",
    backing_module: "agents/specialists.ts",
    executable_function: "executeWebsiteQaMonitorAgent",
    actual_data_provider: "17-section report payload & scoring audit",
    permitted_tools: ["payload_contract_verifier"],
    depends_on: ["seventeen_section_report_assembler"],
    required_evidence_keys: ["report_sections_17"],
    produced_evidence_keys: ["website_qa_report"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A65",
    id: "security_privacy_auditor",
    name: "Security, Privacy & Secret-Boundary Compliance Auditor",
    responsibility: "Security & privacy monitoring: verifies zero API key/secret leakage in outputs, SSRF allowlist & fail-closed admin boundaries",
    domain: "verification_compliance",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "independent_verifier",
    mandatory: true,
    backing_module: "agents/specialists.ts",
    executable_function: "executeSecurityPrivacyAuditorAgent",
    actual_data_provider: "Serialized citations, diagnostics & provenance boundaries",
    permitted_tools: ["secret_redaction_scanner", "ssrf_policy_checker"],
    depends_on: ["evidence_matrix_citation_builder"],
    required_evidence_keys: ["section_17_matrix"],
    produced_evidence_keys: ["security_privacy_audit"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A66",
    id: "financial_explanation_agent",
    name: "Plain-Language Financial Explanation Synthesizer",
    responsibility: "Financial explanation: translates deterministic valuation, cash-flow, beta & risk findings into transparent investor takeaways",
    domain: "synthesis_reporting",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "qualitative_synthesizer",
    backing_module: "agents/specialists.ts",
    executable_function: "executeFinancialExplanationAgent",
    actual_data_provider: "Locked valuation, Reverse DCF, Buffett & Contrarian evidence",
    permitted_tools: ["plain_language_explainer"],
    depends_on: ["investment_committee_aggregator"],
    required_evidence_keys: ["committee_verdict"],
    produced_evidence_keys: ["plain_language_explanation"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A67",
    id: "portfolio_level_analyst",
    name: "Portfolio-Level Sizing, Correlation & Concentration Analyst",
    responsibility: "Portfolio-level analysis: single-name position-sizing guidance, beta/volatility risk budget & diversification role",
    domain: "risk_forensics",
    execution_mode: "deterministic_engine",
    implementation_status: "active_engine",
    activity_class: "original_analysis",
    backing_module: "agents/specialists.ts",
    executable_function: "executePortfolioLevelAgent",
    actual_data_provider: "Historical volatility, OLS beta, drawdown & balance-sheet risk tier",
    permitted_tools: ["portfolio_risk_budget_engine"],
    depends_on: ["comprehensive_risk_profiler"],
    required_evidence_keys: ["risk_profile"],
    produced_evidence_keys: ["portfolio_sizing_guidance"],
    asset_classes: ["all"],
    uses_llm: false,
  },
  {
    code: "A68",
    id: "provider_reconciliation_auditor",
    name: "Field-Level Multi-Provider Routing & Reconciliation Auditor",
    responsibility: "Provider reconciliation: audits all 12 financial domains for IndiaAPI primary vs Screener/Yahoo/SEC fallback coverage",
    domain: "data_acquisition",
    execution_mode: "verifier",
    implementation_status: "active_engine",
    activity_class: "independent_verifier",
    backing_module: "indiaApiAdapter.ts",
    executable_function: "buildFieldLevelProviderRouting / executeProviderReconciliationAgent",
    actual_data_provider: "FieldLevelProviderRoutingReport across all active sources",
    permitted_tools: ["field_provider_router"],
    depends_on: ["symbol_identity_resolver"],
    required_evidence_keys: ["identity"],
    produced_evidence_keys: ["field_provider_reconciliation"],
    asset_classes: ["all"],
    uses_llm: false,
  },
];

export const INSTITUTIONAL_AGENT_CATALOGUE: ReadonlyArray<AgentDescriptor> = [
  ...FIFTY_FOUR_AGENT_CATALOGUE,
  ...EXTENDED_SPECIALIST_CATALOGUE,
];

/**
 * Mandatory financial, evidence, audit, and security agents that CANNOT be disabled
 * via the Admin Control Plane (fail-safe governance protection).
 */
export const MANDATORY_AGENT_IDS = new Set<string>([
  "symbol_identity_resolver",
  "statement_normalizer",
  "evidence_reconciliation_auditor",
  "fcf_capex_reconciler",
  "two_stage_dcf_modeler",
  "asset_class_valuation_modeler",
  "investment_committee_aggregator",
  "independent_financial_auditor",
  "fact_checking_citation_verifier",
  "mandatory_coverage_gate_verifier",
  "final_report_quality_assurance",
  "security_privacy_auditor",
]);

export function inferAgentActivityClass(desc: AgentDescriptor): AgentActivityClass {
  if (desc.activity_class) return desc.activity_class;
  if (desc.execution_mode === "provider_adapter") return "external_collector";
  if (desc.execution_mode === "document_parser") return "document_extractor";
  if (desc.execution_mode === "batched_llm_synthesis") return "qualitative_synthesizer";
  if (desc.execution_mode === "verifier") {
    return desc.id.includes("monitor") || desc.id.includes("cost") || desc.id.includes("diagnostics")
      ? "monitoring_control"
      : "independent_verifier";
  }
  if (
    [
      "reverse_dcf_expectations_modeler",
      "buffett_owner_earnings_analyst",
      "contrarian_red_team_analyst",
      "relative_peer_multiples_modeler",
      "forensic_accounting_screener",
      "industry_structure_researcher",
      "competitor_benchmarking_analyst",
      "economic_moat_evaluator",
      "management_capital_allocation_assessor",
      "corporate_governance_assessor",
    ].includes(desc.id)
  ) {
    return "original_analysis";
  }
  return "deterministic_engine";
}

// ---------------------------------------------------------------------------
// 2. Agent Registry
// ---------------------------------------------------------------------------

export class AgentRegistry {
  private readonly descriptors = new Map<string, AgentDescriptor>();
  private readonly implementations = new Map<string, StandardAgent>();

  constructor(initialCatalogue: ReadonlyArray<AgentDescriptor> = INSTITUTIONAL_AGENT_CATALOGUE) {
    for (const d of initialCatalogue) {
      this.descriptors.set(d.id, {
        ...d,
        activity_class: inferAgentActivityClass(d),
        mandatory: d.mandatory ?? MANDATORY_AGENT_IDS.has(d.id),
      });
    }
  }

  registerImplementation(agent: StandardAgent): void {
    this.descriptors.set(agent.descriptor.id, agent.descriptor);
    this.implementations.set(agent.descriptor.id, agent);
  }

  getDescriptor(id: string): AgentDescriptor | undefined {
    return this.descriptors.get(id);
  }

  getImplementation(id: string): StandardAgent | undefined {
    return this.implementations.get(id);
  }

  listDescriptors(filter?: {
    domain?: AgentDomain;
    assetClass?: AgentAssetClassScope;
  }): AgentDescriptor[] {
    let items = Array.from(this.descriptors.values());
    if (filter?.domain) {
      items = items.filter((d) => d.domain === filter.domain);
    }
    if (filter?.assetClass && filter.assetClass !== "all") {
      items = items.filter(
        (d) => d.asset_classes.includes("all") || d.asset_classes.includes(filter.assetClass!),
      );
    }
    return items;
  }

  getSummary(): {
    total_logical_responsibilities: number;
    active_engines: number;
    active_adapters: number;
    ready_slots: number;
    llm_agents_count: number;
    deterministic_agents_count: number;
    registered_executable_agents: number;
    domains: Record<AgentDomain, number>;
  } {
    const all = Array.from(this.descriptors.values());
    const domains: Record<AgentDomain, number> = {
      data_acquisition: 0,
      document_intelligence: 0,
      financial_accounting: 0,
      sector_specialists: 0,
      valuation_modeling: 0,
      quality_governance: 0,
      risk_forensics: 0,
      synthesis_reporting: 0,
      verification_compliance: 0,
    };
    for (const d of all) {
      domains[d.domain] += 1;
    }
    return {
      total_logical_responsibilities: all.length,
      active_engines: all.filter((d) => d.implementation_status === "active_engine").length,
      active_adapters: all.filter((d) => d.implementation_status === "active_adapter").length,
      ready_slots: all.filter((d) => d.implementation_status === "ready_slot").length,
      llm_agents_count: all.filter((d) => d.uses_llm).length,
      deterministic_agents_count: all.filter((d) => !d.uses_llm).length,
      registered_executable_agents: this.implementations.size,
      domains,
    };
  }
}

// ---------------------------------------------------------------------------
// 3. Provider Router
// ---------------------------------------------------------------------------

export type ProviderRouteDecision = {
  asset_class: AgentAssetClassScope;
  primary_backend: "python_fastapi" | "nextjs_live_adapter";
  configured_primary_provider: "indianapi_in" | "sec_edgar" | "mfapi_amfi";
  primary_data_provider: "indianapi_in" | "screener_in" | "sec_edgar" | "mfapi_amfi" | "yahoo_finance_v8";
  secondary_enrichment: "screener_in" | "yahoo_finance_v8" | "indianapi_in" | "none";
  historical_price_provider: "indianapi_in" | "yahoo_finance_v8" | "mfapi_amfi";
  document_extractors: Array<"crisil_html" | "care_pdf" | "icra_pdf_or_html" | "bse_pdf">;
  fallback_activated: boolean;
  fallback_reasons: string[];
};

export class ProviderRouter {
  route(options: {
    assetClass: AgentAssetClassScope;
    exchange?: string | null;
    pythonBackendConnected: boolean;
    indiaApiConfigured: boolean;
  }): ProviderRouteDecision {
    const { assetClass, exchange, pythonBackendConnected, indiaApiConfigured } = options;
    const isUs =
      assetClass === "equity" &&
      typeof exchange === "string" &&
      /^(NASDAQ|NYSE|AMEX|US)$/i.test(exchange.trim());
    const isMfOrDebt = assetClass === "mutual_fund" || assetClass === "fixed_income";

    const fallbackReasons: string[] = [];
    if (!pythonBackendConnected) {
      fallbackReasons.push("Python FastAPI backend disconnected; routing to Next.js live adapter.");
    }

    const configuredPrimary: ProviderRouteDecision["configured_primary_provider"] =
      isMfOrDebt ? "mfapi_amfi" : isUs ? "sec_edgar" : "indianapi_in";

    const wantsIndiaApi = !isUs && !isMfOrDebt;
    if (wantsIndiaApi && !indiaApiConfigured) {
      fallbackReasons.push(
        "IndiaAPI is configured as Primary Indian Financial Provider, but INDIANAPI_API_KEY is not set; falling back transparently to Screener.in & Yahoo Finance v8.",
      );
    }

    const actualPrimary: ProviderRouteDecision["primary_data_provider"] =
      isMfOrDebt
        ? "mfapi_amfi"
        : isUs
          ? "sec_edgar"
          : indiaApiConfigured
            ? "indianapi_in"
            : assetClass === "etf"
              ? "yahoo_finance_v8"
              : "screener_in";

    const secondaryEnrichment: ProviderRouteDecision["secondary_enrichment"] =
      isMfOrDebt
        ? "none"
        : isUs
          ? "yahoo_finance_v8"
          : indiaApiConfigured
            ? "screener_in"
            : "yahoo_finance_v8";

    const historicalProvider: ProviderRouteDecision["historical_price_provider"] =
      isMfOrDebt
        ? "mfapi_amfi"
        : !isUs && indiaApiConfigured
          ? "indianapi_in"
          : "yahoo_finance_v8";

    return {
      asset_class: assetClass,
      primary_backend: pythonBackendConnected ? "python_fastapi" : "nextjs_live_adapter",
      configured_primary_provider: configuredPrimary,
      primary_data_provider: actualPrimary,
      secondary_enrichment: secondaryEnrichment,
      historical_price_provider: historicalProvider,
      document_extractors:
        !isUs && !isMfOrDebt && assetClass !== "etf"
          ? ["crisil_html", "care_pdf", "icra_pdf_or_html", "bse_pdf"]
          : [],
      fallback_activated: fallbackReasons.length > 0,
      fallback_reasons: fallbackReasons,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Task Dependency Manager (Topological Wave Scheduler with Cycle Detection)
// ---------------------------------------------------------------------------

export class TaskDependencyManager {
  buildExecutionWaves(descriptors: AgentDescriptor[]): {
    ok: boolean;
    waves: AgentDescriptor[][];
    cycle_nodes: string[];
  } {
    const byId = new Map<string, AgentDescriptor>();
    for (const d of descriptors) byId.set(d.id, d);

    const inDegree = new Map<string, number>();
    const dependents = new Map<string, string[]>();

    for (const d of descriptors) {
      inDegree.set(d.id, 0);
      dependents.set(d.id, []);
    }

    for (const d of descriptors) {
      for (const dep of d.depends_on) {
        if (!byId.has(dep)) continue;
        inDegree.set(d.id, (inDegree.get(d.id) ?? 0) + 1);
        dependents.get(dep)!.push(d.id);
      }
    }

    const waves: AgentDescriptor[][] = [];
    const visited = new Set<string>();

    while (visited.size < descriptors.length) {
      const readyIds: string[] = [];
      for (const [id, deg] of inDegree.entries()) {
        if (!visited.has(id) && deg === 0) {
          readyIds.push(id);
        }
      }
      if (readyIds.length === 0) {
        const cycleNodes = descriptors
          .filter((d) => !visited.has(d.id))
          .map((d) => d.id)
          .sort();
        return { ok: false, waves, cycle_nodes: cycleNodes };
      }
      readyIds.sort();
      const wave = readyIds.map((id) => byId.get(id)!);
      waves.push(wave);

      for (const id of readyIds) {
        visited.add(id);
        for (const next of dependents.get(id) ?? []) {
          inDegree.set(next, (inDegree.get(next) ?? 1) - 1);
        }
      }
    }

    return { ok: true, waves, cycle_nodes: [] };
  }
}

// ---------------------------------------------------------------------------
// 5. Configurable Execution Budget Controller (Per Research Mode)
// ---------------------------------------------------------------------------

export type ExecutionBudgetLimits = {
  mode: ResearchBudgetMode;
  max_wall_clock_ms: number;
  max_llm_calls: number;
  max_http_calls: number;
  max_pdf_bytes: number;
  rationale: string;
};

export const RESEARCH_MODE_BUDGETS: Record<ResearchBudgetMode, ExecutionBudgetLimits> = {
  simple_search: {
    mode: "simple_search",
    max_wall_clock_ms: 10_000,
    max_llm_calls: 0,
    max_http_calls: 6,
    max_pdf_bytes: 0,
    rationale: "Fast deterministic market snapshot & screening without PDF parsing or LLM calls.",
  },
  detailed_dsp_analysis: {
    mode: "detailed_dsp_analysis",
    max_wall_clock_ms: 45_000,
    max_llm_calls: 2, // Strictly batched — NEVER 54 LLM calls
    max_http_calls: 18,
    max_pdf_bytes: 10_000_000,
    rationale:
      "Full 17-section institutional analysis with primary document extraction (CARE/CRISIL/ICRA/BSE) and single batched Gemini narrative call.",
  },
  deep_research: {
    mode: "deep_research",
    max_wall_clock_ms: 90_000,
    max_llm_calls: 3,
    max_http_calls: 28,
    max_pdf_bytes: 18_000_000,
    rationale:
      "Extended multi-document deep dive supporting annual reports, transcripts, presentations & cross-verification.",
  },
  company_comparison: {
    mode: "company_comparison",
    max_wall_clock_ms: 60_000,
    max_llm_calls: 2,
    max_http_calls: 24,
    max_pdf_bytes: 10_000_000,
    rationale:
      "Multi-company side-by-side comparison across 2–4 securities with shared peer normalization.",
  },
  portfolio_analysis: {
    mode: "portfolio_analysis",
    max_wall_clock_ms: 75_000,
    max_llm_calls: 2,
    max_http_calls: 32,
    max_pdf_bytes: 12_000_000,
    rationale:
      "Multi-holding portfolio health, concentration, valuation & risk aggregation.",
  },
};

export const DEFAULT_EXECUTION_BUDGET: ExecutionBudgetLimits =
  RESEARCH_MODE_BUDGETS.detailed_dsp_analysis;

export function resolveExecutionBudget(
  mode?: ResearchBudgetMode | string | null,
): ExecutionBudgetLimits {
  if (mode && mode in RESEARCH_MODE_BUDGETS) {
    return RESEARCH_MODE_BUDGETS[mode as ResearchBudgetMode];
  }
  return DEFAULT_EXECUTION_BUDGET;
}

export class ExecutionBudgetController {
  private readonly startedAt = Date.now();
  private llmCalls = 0;
  private httpCalls = 0;
  private pdfBytes = 0;

  constructor(public readonly limits: ExecutionBudgetLimits = DEFAULT_EXECUTION_BUDGET) {}

  canRun(descriptor: AgentDescriptor): { allowed: boolean; reason?: string } {
    const elapsed = Date.now() - this.startedAt;
    if (elapsed > this.limits.max_wall_clock_ms) {
      return {
        allowed: false,
        reason: `Wall-clock budget exceeded (${elapsed}ms > ${this.limits.max_wall_clock_ms}ms for mode '${this.limits.mode}').`,
      };
    }
    if (descriptor.uses_llm && this.llmCalls >= this.limits.max_llm_calls) {
      return {
        allowed: false,
        reason: `LLM call budget exhausted (${this.llmCalls}/${this.limits.max_llm_calls} for mode '${this.limits.mode}').`,
      };
    }
    if (
      (descriptor.execution_mode === "provider_adapter" ||
        descriptor.execution_mode === "document_parser") &&
      this.httpCalls >= this.limits.max_http_calls
    ) {
      return {
        allowed: false,
        reason: `External HTTP call budget exhausted (${this.httpCalls}/${this.limits.max_http_calls} for mode '${this.limits.mode}').`,
      };
    }
    if (
      descriptor.execution_mode === "document_parser" &&
      this.limits.max_pdf_bytes > 0 &&
      this.pdfBytes >= this.limits.max_pdf_bytes
    ) {
      return {
        allowed: false,
        reason: `PDF byte budget exhausted (${this.pdfBytes}/${this.limits.max_pdf_bytes} bytes).`,
      };
    }
    return { allowed: true };
  }

  recordUsage(usage: { llmCalls?: number; httpCalls?: number; pdfBytes?: number }): void {
    this.llmCalls += Math.max(0, usage.llmCalls ?? 0);
    this.httpCalls += Math.max(0, usage.httpCalls ?? 0);
    this.pdfBytes += Math.max(0, usage.pdfBytes ?? 0);
  }

  getUsage() {
    return {
      mode: this.limits.mode,
      elapsed_ms: Date.now() - this.startedAt,
      llm_calls: this.llmCalls,
      http_calls: this.httpCalls,
      pdf_bytes: this.pdfBytes,
      limits: this.limits,
    };
  }
}

// ---------------------------------------------------------------------------
// 6. Independent Verification Layer
// ---------------------------------------------------------------------------

export type VerificationFinding = {
  check_id: string;
  passed: boolean;
  severity: "info" | "warning" | "error";
  message: string;
};

export type VerificationReport = {
  verified: boolean;
  checks_passed: number;
  checks_failed: number;
  findings: VerificationFinding[];
};

export class IndependentVerificationLayer {
  verify(options: {
    store: SharedFinancialEvidenceStore;
    taskResults: AgentTaskResult[];
    budgetUsage: ReturnType<ExecutionBudgetController["getUsage"]>;
  }): VerificationReport {
    const { store, taskResults, budgetUsage } = options;
    const findings: VerificationFinding[] = [];

    // Check 1: Zero immutability conflicts on locked deterministic evidence
    const conflicts = store.getConflicts();
    findings.push({
      check_id: "numeric_immutability",
      passed: conflicts.length === 0,
      severity: conflicts.length === 0 ? "info" : "error",
      message:
        conflicts.length === 0
          ? "All locked deterministic evidence keys preserved without mutation."
          : `${conflicts.length} immutability conflict(s) detected on locked evidence keys.`,
    });

    // Check 2: LLM call budget strictly respected (never 54 LLM fanout)
    const llmOk = budgetUsage.llm_calls <= budgetUsage.limits.max_llm_calls;
    findings.push({
      check_id: "llm_budget_discipline",
      passed: llmOk,
      severity: llmOk ? "info" : "error",
      message: `LLM calls executed: ${budgetUsage.llm_calls}/${budgetUsage.limits.max_llm_calls} (mode=${budgetUsage.mode}).`,
    });

    // Check 3: Failed agents surfaced honestly
    const failedAgents = taskResults.filter((r) => r.status === "failed");
    findings.push({
      check_id: "agent_failure_transparency",
      passed: failedAgents.length === 0,
      severity: failedAgents.length === 0 ? "info" : "warning",
      message:
        failedAgents.length === 0
          ? `All ${taskResults.length} scheduled agent task(s) completed without unhandled failure.`
          : `${failedAgents.length} agent(s) failed: ${failedAgents.map((a) => a.agent_id).join(", ")}.`,
    });

    // Check 4: Provenance attached to every evidence record
    const snap = store.snapshot();
    const missingProv = Object.values(snap).filter(
      (e) => !e.provenance?.source_agent_id || !e.provenance?.source_system,
    );
    findings.push({
      check_id: "evidence_provenance_completeness",
      passed: missingProv.length === 0,
      severity: missingProv.length === 0 ? "info" : "error",
      message:
        missingProv.length === 0
          ? `${Object.keys(snap).length} evidence record(s) carry full provenance metadata.`
          : `${missingProv.length} evidence record(s) missing provenance metadata.`,
    });

    const checksFailed = findings.filter((f) => !f.passed && f.severity === "error").length;
    const checksPassed = findings.filter((f) => f.passed).length;

    return {
      verified: checksFailed === 0,
      checks_passed: checksPassed,
      checks_failed: checksFailed,
      findings,
    };
  }
}

// ---------------------------------------------------------------------------
// 7. Agent Monitoring Service
// ---------------------------------------------------------------------------

export type OrchestratorRunRecord = {
  run_id: string;
  symbol: string;
  asset_class: AgentAssetClassScope;
  research_mode: ResearchBudgetMode;
  started_at: string;
  elapsed_ms: number;
  waves_executed: number;
  applicable_agents: number;
  agents_succeeded: number;
  agents_failed: number;
  agents_blocked: number;
  agents_skipped: number;
  llm_calls: number;
  http_calls: number;
  is_partial: boolean;
  verified: boolean;
};

const MAX_MONITORING_HISTORY = 50;

export class AgentMonitoringService {
  private readonly runs: OrchestratorRunRecord[] = [];

  recordRun(record: OrchestratorRunRecord): void {
    this.runs.unshift(record);
    if (this.runs.length > MAX_MONITORING_HISTORY) {
      this.runs.length = MAX_MONITORING_HISTORY;
    }
  }

  getRecentRuns(limit = 20): OrchestratorRunRecord[] {
    return this.runs.slice(0, Math.max(1, limit));
  }

  getSummary() {
    const total = this.runs.length;
    const avgMs =
      total > 0
        ? Math.round(this.runs.reduce((acc, r) => acc + r.elapsed_ms, 0) / total)
        : 0;
    const verifiedCount = this.runs.filter((r) => r.verified).length;
    const partialCount = this.runs.filter((r) => r.is_partial).length;
    return {
      total_runs_recorded: total,
      verified_runs: verifiedCount,
      partial_runs: partialCount,
      average_elapsed_ms: avgMs,
      recent_runs: this.getRecentRuns(10),
    };
  }
}

// ---------------------------------------------------------------------------
// 8. Master Research Orchestrator
// ---------------------------------------------------------------------------

export type PartialCompletionReport = {
  is_partial: boolean;
  applicable_count: number;
  executed_count: number;
  completed_count: number;
  failed_count: number;
  blocked_count: number;
  skipped_count: number;
  incomplete_tasks: Array<{
    code: string;
    agent_id: string;
    status: AgentTaskResult["status"];
    reason: string;
  }>;
};

export type OrchestratorExecutionResult = {
  run_id: string;
  symbol: string;
  asset_class: AgentAssetClassScope;
  research_mode: ResearchBudgetMode;
  waves_count: number;
  results: AgentTaskResult[];
  partial_completion: PartialCompletionReport;
  verification: VerificationReport;
  budget_usage: ReturnType<ExecutionBudgetController["getUsage"]>;
  evidence_keys: string[];
  evidence_snapshot: Record<string, unknown>;
};

// ---------------------------------------------------------------------------
// 7B. Agent Control Plane (Admin Governance, Optional Toggles, Cost & Traces)
// ---------------------------------------------------------------------------

export type ModelRoutingConfig = {
  narrative_model: string;
  copilot_model: string;
  thinking_level: "low" | "medium";
  inr_per_usd: number;
};

export type AgentTelemetryStats = {
  agent_id: string;
  code: string;
  total_executions: number;
  succeeded: number;
  blocked: number;
  failed: number;
  skipped: number;
  total_elapsed_ms: number;
  total_upstream_ms: number;
  total_tokens: number;
  total_cost_inr: number;
  total_http_calls: number;
  total_llm_calls: number;
  evidence_keys_produced: number;
  last_status: AgentTaskResult["status"] | "never_run";
  last_provider: string | null;
  last_success_at: string | null;
  last_run_at: string | null;
  last_reason: string | null;
};

export type SanitizedExecutionTrace = {
  trace_id: string;
  run_id: string;
  symbol: string;
  agent_id: string;
  code: string;
  status: AgentTaskResult["status"];
  elapsed_ms: number;
  upstream_stage_ms: number;
  provider_used: string | null;
  produced_keys: string[];
  llm_calls_used: number;
  http_calls_used: number;
  estimated_tokens: number;
  estimated_cost_inr: number;
  reason: string | null;
  recorded_at: string;
};

const ALLOWED_GEMINI_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
  "gemini-3-flash-preview",
  "gemini-3.1-pro-preview",
  "gemini-2.0-flash",
]);

export class AgentControlPlane {
  private readonly disabledOptionalAgents = new Set<string>();
  private readonly stats = new Map<string, AgentTelemetryStats>();
  private readonly traces: SanitizedExecutionTrace[] = [];
  private modelRouting: ModelRoutingConfig = {
    narrative_model: "gemini-2.5-flash",
    copilot_model: "gemini-2.5-flash",
    thinking_level: "low",
    inr_per_usd: 84,
  };
  private readonly budgetOverrides = new Map<ResearchBudgetMode, ExecutionBudgetLimits>();

  isAgentEnabled(agentId: string): boolean {
    if (MANDATORY_AGENT_IDS.has(agentId)) return true;
    return !this.disabledOptionalAgents.has(agentId);
  }

  setAgentEnabled(
    agentId: string,
    enabled: boolean,
    registry: AgentRegistry = defaultAgentRegistry,
  ): { ok: boolean; error?: string; enabled: boolean } {
    const desc = registry.getDescriptor(agentId);
    if (!desc) {
      return { ok: false, error: `Unknown agent_id '${agentId}'.`, enabled: false };
    }
    if (!enabled && (MANDATORY_AGENT_IDS.has(agentId) || desc.mandatory)) {
      return {
        ok: false,
        error: `Mandatory financial/evidence validation agent '${desc.code} (${agentId})' cannot be disabled.`,
        enabled: true,
      };
    }
    if (enabled) {
      this.disabledOptionalAgents.delete(agentId);
    } else {
      this.disabledOptionalAgents.add(agentId);
    }
    return { ok: true, enabled: this.isAgentEnabled(agentId) };
  }

  getModelRouting(): ModelRoutingConfig {
    return { ...this.modelRouting };
  }

  updateModelRouting(patch: Partial<ModelRoutingConfig>): { ok: boolean; config: ModelRoutingConfig; error?: string } {
    if (patch.narrative_model && !ALLOWED_GEMINI_MODELS.has(patch.narrative_model)) {
      return { ok: false, config: this.getModelRouting(), error: `Unsupported narrative model '${patch.narrative_model}'.` };
    }
    if (patch.copilot_model && !ALLOWED_GEMINI_MODELS.has(patch.copilot_model)) {
      return { ok: false, config: this.getModelRouting(), error: `Unsupported copilot model '${patch.copilot_model}'.` };
    }
    if (patch.thinking_level && patch.thinking_level !== "low" && patch.thinking_level !== "medium") {
      return { ok: false, config: this.getModelRouting(), error: "thinking_level must be 'low' or 'medium'." };
    }
    this.modelRouting = {
      ...this.modelRouting,
      ...(patch.narrative_model ? { narrative_model: patch.narrative_model } : {}),
      ...(patch.copilot_model ? { copilot_model: patch.copilot_model } : {}),
      ...(patch.thinking_level ? { thinking_level: patch.thinking_level } : {}),
    };
    return { ok: true, config: this.getModelRouting() };
  }

  resolveBudget(mode?: ResearchBudgetMode | string | null): ExecutionBudgetLimits {
    const base = resolveExecutionBudget(mode);
    return this.budgetOverrides.get(base.mode) ?? base;
  }

  updateBudgetOverride(
    mode: ResearchBudgetMode,
    patch: Partial<Pick<ExecutionBudgetLimits, "max_wall_clock_ms" | "max_llm_calls" | "max_http_calls" | "max_pdf_bytes">>,
  ): { ok: boolean; limits?: ExecutionBudgetLimits; error?: string } {
    if (!(mode in RESEARCH_MODE_BUDGETS)) {
      return { ok: false, error: `Unknown research mode '${mode}'.` };
    }
    const curr = this.resolveBudget(mode);
    const nextLlm = patch.max_llm_calls ?? curr.max_llm_calls;
    if (nextLlm < 0 || nextLlm > 4) {
      return { ok: false, error: "max_llm_calls must be between 0 and 4 (multi-agent fanout strictly forbidden)." };
    }
    const nextWall = Math.min(180_000, Math.max(5_000, patch.max_wall_clock_ms ?? curr.max_wall_clock_ms));
    const nextHttp = Math.min(60, Math.max(2, patch.max_http_calls ?? curr.max_http_calls));
    const nextPdf = Math.min(25_000_000, Math.max(0, patch.max_pdf_bytes ?? curr.max_pdf_bytes));
    const updated: ExecutionBudgetLimits = {
      ...curr,
      max_wall_clock_ms: nextWall,
      max_llm_calls: nextLlm,
      max_http_calls: nextHttp,
      max_pdf_bytes: nextPdf,
    };
    this.budgetOverrides.set(mode, updated);
    return { ok: true, limits: updated };
  }

  getAllBudgets(): Record<ResearchBudgetMode, ExecutionBudgetLimits> {
    return {
      simple_search: this.resolveBudget("simple_search"),
      detailed_dsp_analysis: this.resolveBudget("detailed_dsp_analysis"),
      deep_research: this.resolveBudget("deep_research"),
      company_comparison: this.resolveBudget("company_comparison"),
      portfolio_analysis: this.resolveBudget("portfolio_analysis"),
    };
  }

  recordAgentResult(result: AgentTaskResult, symbol: string, runId: string): void {
    const nowIso = new Date().toISOString();
    const existing: AgentTelemetryStats = this.stats.get(result.agent_id) ?? {
      agent_id: result.agent_id,
      code: result.code,
      total_executions: 0,
      succeeded: 0,
      blocked: 0,
      failed: 0,
      skipped: 0,
      total_elapsed_ms: 0,
      total_upstream_ms: 0,
      total_tokens: 0,
      total_cost_inr: 0,
      total_http_calls: 0,
      total_llm_calls: 0,
      evidence_keys_produced: 0,
      last_status: "never_run",
      last_provider: null,
      last_success_at: null,
      last_run_at: null,
      last_reason: null,
    };

    existing.total_executions += 1;
    if (result.status === "succeeded") {
      existing.succeeded += 1;
      existing.last_success_at = nowIso;
    } else if (result.status === "blocked" || result.status === "budget_blocked") {
      existing.blocked += 1;
    } else if (result.status === "failed") {
      existing.failed += 1;
    } else {
      existing.skipped += 1;
    }

    existing.total_elapsed_ms += Math.max(0, result.elapsed_ms);
    existing.total_upstream_ms += Math.max(0, result.upstream_stage_ms ?? 0);
    existing.total_tokens += Math.max(0, result.estimated_tokens ?? 0);
    existing.total_cost_inr = Math.round((existing.total_cost_inr + Math.max(0, result.estimated_cost_inr ?? 0)) * 10000) / 10000;
    existing.total_http_calls += Math.max(0, result.http_calls_used);
    existing.total_llm_calls += Math.max(0, result.llm_calls_used);
    existing.evidence_keys_produced += result.produced_keys.length;
    existing.last_status = result.status;
    existing.last_provider = result.provider_used ?? existing.last_provider;
    existing.last_run_at = nowIso;
    existing.last_reason = result.reason ?? result.error ?? null;
    this.stats.set(result.agent_id, existing);

    this.traces.unshift({
      trace_id: `${runId}:${result.code}`,
      run_id: runId,
      symbol,
      agent_id: result.agent_id,
      code: result.code,
      status: result.status,
      elapsed_ms: result.elapsed_ms,
      upstream_stage_ms: result.upstream_stage_ms ?? 0,
      provider_used: result.provider_used ?? null,
      produced_keys: result.produced_keys,
      llm_calls_used: result.llm_calls_used,
      http_calls_used: result.http_calls_used,
      estimated_tokens: result.estimated_tokens ?? 0,
      estimated_cost_inr: result.estimated_cost_inr ?? 0,
      reason: result.reason ?? result.error ?? null,
      recorded_at: nowIso,
    });
    if (this.traces.length > 200) {
      this.traces.length = 200;
    }
  }

  getAgentStats(agentId: string): AgentTelemetryStats | null {
    return this.stats.get(agentId) ?? null;
  }

  getRecentTraces(limit = 50): SanitizedExecutionTrace[] {
    return this.traces.slice(0, Math.max(1, Math.min(limit, 200)));
  }

  getDisabledAgents(): string[] {
    return Array.from(this.disabledOptionalAgents);
  }
}

export class MasterResearchOrchestrator {
  private readonly dependencyManager = new TaskDependencyManager();
  private readonly verifier = new IndependentVerificationLayer();

  constructor(
    public readonly registry: AgentRegistry,
    public readonly monitor: AgentMonitoringService = new AgentMonitoringService(),
    public readonly providerRouter: ProviderRouter = new ProviderRouter(),
    public readonly controlPlane: AgentControlPlane = defaultAgentControlPlane,
  ) {}

  async run(options: {
    context: AgentExecutionContext;
    agentIds?: string[];
    budgetLimits?: ExecutionBudgetLimits;
    store?: SharedFinancialEvidenceStore;
  }): Promise<OrchestratorExecutionResult> {
    const startedAtIso = new Date().toISOString();
    const store = options.store ?? new SharedFinancialEvidenceStore();
    const resolvedLimits =
      options.budgetLimits ?? this.controlPlane.resolveBudget(options.context.research_mode);
    const budget = new ExecutionBudgetController(resolvedLimits);

    const descriptors = options.agentIds
      ? options.agentIds
          .map((id) => this.registry.getDescriptor(id))
          .filter((d): d is AgentDescriptor => Boolean(d))
      : this.registry.listDescriptors({ assetClass: options.context.asset_class });

    const plan = this.dependencyManager.buildExecutionWaves(descriptors);
    if (!plan.ok) {
      throw new Error(
        `Agent dependency cycle detected involving: ${plan.cycle_nodes.join(", ")}`,
      );
    }

    const allResults: AgentTaskResult[] = [];

    for (const wave of plan.waves) {
      const waveResults = await Promise.all(
        wave.map(async (desc): Promise<AgentTaskResult> => {
          const t0 = Date.now();
          const activityClass = inferAgentActivityClass(desc);

          if (!this.controlPlane.isAgentEnabled(desc.id)) {
            return {
              agent_id: desc.id,
              code: desc.code,
              name: desc.name,
              activity_class: activityClass,
              status: "skipped",
              elapsed_ms: 0,
              produced_keys: [],
              consumed_keys: [],
              llm_calls_used: 0,
              http_calls_used: 0,
              warnings: [],
              reason: "Disabled by administrator control plane (optional specialist).",
            };
          }

          const impl = this.registry.getImplementation(desc.id);
          if (!impl) {
            return {
              agent_id: desc.id,
              code: desc.code,
              name: desc.name,
              activity_class: activityClass,
              status: "skipped",
              elapsed_ms: 0,
              produced_keys: [],
              consumed_keys: [],
              llm_calls_used: 0,
              http_calls_used: 0,
              warnings: [
                `Logical responsibility ${desc.code} (${desc.id}) has no active runtime handler bound.`,
              ],
              reason: "No runtime handler registered.",
            };
          }

          const gate = budget.canRun(desc);
          if (!gate.allowed) {
            return {
              agent_id: desc.id,
              code: desc.code,
              name: desc.name,
              activity_class: activityClass,
              status: "budget_blocked",
              elapsed_ms: Date.now() - t0,
              produced_keys: [],
              consumed_keys: [],
              llm_calls_used: 0,
              http_calls_used: 0,
              warnings: [gate.reason ?? "Blocked by ExecutionBudgetController."],
              reason: gate.reason ?? "Blocked by ExecutionBudgetController.",
            };
          }

          const missingReq = desc.required_evidence_keys.filter((k) => !store.has(k));
          if (missingReq.length > 0) {
            return {
              agent_id: desc.id,
              code: desc.code,
              name: desc.name,
              activity_class: activityClass,
              status: "skipped",
              elapsed_ms: Date.now() - t0,
              produced_keys: [],
              consumed_keys: [],
              llm_calls_used: 0,
              http_calls_used: 0,
              warnings: [`Missing required upstream evidence: ${missingReq.join(", ")}`],
              reason: `Missing required upstream evidence: ${missingReq.join(", ")}`,
            };
          }

          try {
            const out = await impl.execute(options.context, store);
            budget.recordUsage({
              llmCalls: out.llm_calls_used,
              httpCalls: out.http_calls_used,
            });
            return {
              agent_id: desc.id,
              code: desc.code,
              name: desc.name,
              activity_class: out.activity_class ?? activityClass,
              elapsed_ms: Date.now() - t0,
              consumed_keys: desc.required_evidence_keys,
              ...out,
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Agent execution failed";
            return {
              agent_id: desc.id,
              code: desc.code,
              name: desc.name,
              activity_class: activityClass,
              status: "failed",
              elapsed_ms: Date.now() - t0,
              produced_keys: [],
              consumed_keys: desc.required_evidence_keys,
              llm_calls_used: 0,
              http_calls_used: 0,
              warnings: [],
              reason: msg,
              error: msg,
            };
          }
        }),
      );
      for (const r of waveResults) {
        this.controlPlane.recordAgentResult(r, options.context.symbol, options.context.run_id);
      }
      allResults.push(...waveResults);
    }

    const budgetUsage = budget.getUsage();
    const verification = this.verifier.verify({
      store,
      taskResults: allResults,
      budgetUsage,
    });

    const completedCount = allResults.filter((r) => r.status === "succeeded").length;
    const failedCount = allResults.filter((r) => r.status === "failed").length;
    const blockedCount = allResults.filter(
      (r) => r.status === "blocked" || r.status === "budget_blocked",
    ).length;
    const skippedCount = allResults.filter((r) => r.status === "skipped").length;
    const incompleteTasks = allResults
      .filter((r) => r.status !== "succeeded")
      .map((r) => ({
        code: r.code,
        agent_id: r.agent_id,
        status: r.status,
        reason: r.reason ?? r.error ?? r.warnings[0] ?? "Task did not execute.",
      }));

    const partialCompletion: PartialCompletionReport = {
      is_partial: failedCount > 0 || blockedCount > 0,
      applicable_count: descriptors.length,
      executed_count: completedCount + failedCount + blockedCount,
      completed_count: completedCount,
      failed_count: failedCount,
      blocked_count: blockedCount,
      skipped_count: skippedCount,
      incomplete_tasks: incompleteTasks,
    };

    this.monitor.recordRun({
      run_id: options.context.run_id,
      symbol: options.context.symbol,
      asset_class: options.context.asset_class,
      research_mode: resolvedLimits.mode,
      started_at: startedAtIso,
      elapsed_ms: budgetUsage.elapsed_ms,
      waves_executed: plan.waves.length,
      applicable_agents: descriptors.length,
      agents_succeeded: completedCount,
      agents_failed: failedCount,
      agents_blocked: blockedCount,
      agents_skipped: skippedCount,
      llm_calls: budgetUsage.llm_calls,
      http_calls: budgetUsage.http_calls,
      is_partial: partialCompletion.is_partial,
      verified: verification.verified,
    });

    const rawSnapshot = store.snapshot();
    const evidenceSnapshot: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawSnapshot)) {
      evidenceSnapshot[k] = v.value;
    }

    return {
      run_id: options.context.run_id,
      symbol: options.context.symbol,
      asset_class: options.context.asset_class,
      research_mode: resolvedLimits.mode,
      waves_count: plan.waves.length,
      results: allResults,
      partial_completion: partialCompletion,
      verification,
      budget_usage: budgetUsage,
      evidence_keys: store.keys(),
      evidence_snapshot: evidenceSnapshot,
    };
  }
}

// Shared singleton registry, control plane + monitoring instance for live pipeline & diagnostics routes
export const defaultAgentControlPlane = new AgentControlPlane();
export const defaultAgentRegistry = new AgentRegistry();
export const defaultAgentMonitor = new AgentMonitoringService();
export const defaultProviderRouter = new ProviderRouter();
export const defaultMasterOrchestrator = new MasterResearchOrchestrator(
  defaultAgentRegistry,
  defaultAgentMonitor,
  defaultProviderRouter,
  defaultAgentControlPlane,
);
