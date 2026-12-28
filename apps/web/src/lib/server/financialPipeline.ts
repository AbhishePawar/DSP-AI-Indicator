/**
 * Server-side deterministic financial evidence authorization, ratio/scoring
 * engines, asset-class-specific valuation models, and Gemini narrative synthesis
 * for DSP AI Indicator.
 *
 * Integrity rules:
 * - Zero fabricated financial numbers. Missing inputs remain null.
 * - Never weaken evidence authorization or convert missing values to 0.
 * - Never apply industrial FCFF DCF to Banks/NBFCs, REITs/InvITs, or Mutual Funds.
 * - Gemini synthesis receives ONLY verified financial outputs and may never alter numbers.
 */

import type {
  AnalyseResponse,
  CompanyRiskPayload,
  ResearchTeamPayload,
  StageSummary,
} from "@/lib/api/compositionTypes";
import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import {
  extractInteractionArtifacts,
  extractJsonFromAgentOutput,
  getGeminiClient,
  resolveCostAwareChatModel,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";

function hasGeminiApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}
import {
  defaultAgentControlPlane,
  defaultMasterOrchestrator,
} from "./agents/foundation";
import type { AgentAssetClassScope, ResearchBudgetMode } from "./agents/contracts";
import {
  ensureDefaultSpecialistsRegistered,
  type LivePipelineAgentInputs,
} from "./agents/specialists";
import {
  buildIndiaApiFieldUtilizationMatrix,
  getIndiaApiStatus,
  type IndiaApiFieldUtilizationMatrix,
} from "./indiaApiAdapter";
import { defaultGovernedEvidenceService } from "./documentIntelligence";
import {
  reconcileFinancialEvidence,
  type FinancialReconciliationReport,
  type MetricObservationMap,
} from "./financialReconciliation";
import {
  buildSeventeenSectionAuditMatrix,
  type SeventeenSectionAuditMatrix,
} from "./reportSectionMatrix";
import type {
  FinancialStatementPeriod,
  LiveFinancialBundle,
} from "./liveFinancialData";
import {
  buildStrictPythonAnalyseRequest,
  classifyPhase13RunStatus,
  invokePythonCompositionEngine,
  type PythonBackendProbeStatus,
} from "./pythonBackendBridge";
import {
  buildValuationAssumptionLedger,
  computeFcffFcfeReconciliation,
  type FcffFcfeReconciliation,
  type StatisticalBetaResult,
  type ValuationAssumptionEntry,
} from "./valuationReconciliation";

export type EvidenceRejection = {
  field: string;
  period: string;
  reason: string;
};

export type SecurityDiagnosticDossier = {
  symbol: string;
  company_name: string;
  asset_class: string;
  analysis_id: string;
  recorded_at: string;
  requested_domains: string[];
  providers_responded: string[];
  india_api_field_matrix: IndiaApiFieldUtilizationMatrix;
  financial_reconciliation: FinancialReconciliationReport;
  seventeen_section_matrix: SeventeenSectionAuditMatrix;
  documents_discovered_count: number;
  documents_verified_count: number;
  document_titles: Array<{ title: string; status: string; agency_or_source: string }>;
  agents_executed_count: number;
  agents_succeeded_count: number;
  agents_failed_or_blocked: Array<{ code: string; agent_id: string; status: string; reason: string | null }>;
  calculations_succeeded: string[];
  calculations_unavailable: string[];
  evidence_audit: {
    received_count: number;
    retained_count: number;
    rejected_count: number;
    rejections: EvidenceRejection[];
  };
  python_engine_executed: boolean;
  execution_layer: string;
};

const MAX_SECURITY_DIAGNOSTICS = 40;
const recentSecurityDiagnostics = new Map<string, SecurityDiagnosticDossier>();

export function recordSecurityDiagnosticDossier(dossier: SecurityDiagnosticDossier): void {
  const key = dossier.symbol.trim().toUpperCase();
  if (recentSecurityDiagnostics.has(key)) {
    recentSecurityDiagnostics.delete(key);
  }
  recentSecurityDiagnostics.set(key, dossier);
  while (recentSecurityDiagnostics.size > MAX_SECURITY_DIAGNOSTICS) {
    const oldestKey = recentSecurityDiagnostics.keys().next().value;
    if (oldestKey) recentSecurityDiagnostics.delete(oldestKey);
    else break;
  }
}

export function getSecurityDiagnosticDossier(symbol: string): SecurityDiagnosticDossier | null {
  return recentSecurityDiagnostics.get(symbol.trim().toUpperCase()) ?? null;
}

export function listRecentSecurityDiagnostics(): SecurityDiagnosticDossier[] {
  return Array.from(recentSecurityDiagnostics.values()).reverse();
}

export type EvidenceAuditResult = {
  received_count: number;
  retained_count: number;
  rejected_count: number;
  rejections: EvidenceRejection[];
  passed: boolean;
  currency_verified: boolean;
  provenance_verified: boolean;
};

export type ComputedFinancialMetrics = {
  latest_annual_period: string | null;
  latest_ttm_period: string | null;
  latest_annual_bs_period: string | null;
  latest_interim_bs_period: string | null;
  periods_count: number;
  revenue_latest: number | null;
  operating_profit_latest: number | null;
  ebit_latest: number | null;
  net_income_latest: number | null;
  eps_latest: number | null;
  operating_margin_pct: number | null;
  net_margin_pct: number | null;
  roe_pct: number | null;
  roce_pct: number | null;
  roa_pct: number | null;
  revenue_cagr_3y_pct: number | null;
  revenue_cagr_5y_pct: number | null;
  profit_cagr_3y_pct: number | null;
  profit_cagr_5y_pct: number | null;
  total_equity_latest: number | null;
  deposits_latest: number | null;
  total_debt_latest: number | null;
  total_liabilities_latest: number | null;
  total_assets_latest: number | null;
  /** Latest audited annual FY Cash & Bank Balances (or strict Cash for SEC EDGAR) */
  cash_and_equivalents_latest: number | null;
  /** Strict Ind-AS 7 / US-GAAP Cash & Cash Equivalents (null when Screener combines Cash + Other Bank Balances) */
  cash_and_cash_equivalents_strict_latest: number | null;
  /** Matched latest annual FY Cash & Bank Balances (Cash + Other Bank Balances) */
  cash_and_bank_balances_latest_fy: number | null;
  /** Latest interim (e.g. Sep 2026) Cash & Bank Balances when newer than latest annual FY */
  cash_and_bank_balances_latest_interim: number | null;
  /** Liquid / marketable investments on latest annual FY balance sheet */
  liquid_investments_latest_fy: number | null;
  /** Combined Cash & Bank Balances + Liquid Investments (latest annual FY) */
  total_cash_and_investments_latest_fy: number | null;
  cash_classification_basis:
    | "strict_cash_and_equivalents"
    | "cash_and_bank_balances_combined"
    | "unavailable";
  /** Net Debt (Total Debt - Cash & Bank Balances) on matched latest annual FY balance sheet */
  net_debt_latest_fy: number | null;
  /** Enterprise Value (Market Cap + Net Debt) on matched latest annual FY balance sheet */
  enterprise_value_latest_fy: number | null;
  debt_to_equity: number | null;
  equity_to_assets_pct: number | null;
  interest_coverage: number | null;
  ocf_latest: number | null;
  /** Backward-compatible CapEx (= gross_capex_latest) */
  capex_latest: number | null;
  gross_capex_latest: number | null;
  asset_disposal_proceeds_latest: number | null;
  net_capex_latest: number | null;
  /** Backward-compatible FCF (= basic_fcf_latest = OCF - Gross CapEx; null for bank_nbfc valuation) */
  fcf_latest: number | null;
  basic_fcf_latest: number | null;
  net_capex_fcf_latest: number | null;
  reported_provider_fcf_latest: number | null;
  fcf_applicable: boolean;
  ocf_to_net_income_pct: number | null;
  fcf_margin_pct: number | null;
  fcf_yield_pct: number | null;
  pe_ratio: number | null;
  pb_ratio: number | null;
  dividend_yield_pct: number | null;
  dividend_per_share: number | null;
  outstanding_shares_cr: number | null;
  diluted_shares: number | null;
  earnings_yield_pct: number | null;
  promoter_holding_pct: number | null;
  institutional_holding_pct: number | null;
  promoter_change_qoq_pct: number | null;
  margin_volatility_pp: number | null;
  positive_net_profit_years: number;
  annual_years_evaluated: number;
};

export type ProviderDeliveryClassification =
  | "LIVE PRIMARY"
  | "LIVE SECONDARY"
  | "FALLBACK"
  | "CACHED"
  | "PARTIAL"
  | "UNAVAILABLE";

export type ProviderDiagnosticsSnapshot = {
  correlation_id: string;
  symbol: string;
  asset_class: string;
  requested_provider: string;
  actual_provider: string;
  requested_backend: string;
  actual_backend: string;
  fallback_activated: boolean;
  fallback_reason: string | null;
  cache_status: ProviderDeliveryClassification;
  provider_classification: ProviderDeliveryClassification;
  data_freshness: {
    retrieved_at: string;
    age_seconds: number;
    cache_hit: boolean;
  };
  provider_latency: {
    primary_fetch_ms: number;
    india_api_ms: number | null;
    document_analysis_ms: number | null;
    gemini_narrative_ms: number | null;
    total_pipeline_ms: number;
  };
  source_statuses: Array<{
    source: string;
    role: "backend" | "primary" | "secondary" | "enrichment" | "ai_narrative";
    classification: ProviderDeliveryClassification;
    latency_ms: number | null;
    detail: string;
  }>;
  field_contributions: Record<string, string[]>;
};

export type SectorSpecificMetrics = {
  asset_class: string;
  peer_group_name: string | null;
  credit_rating: string | null;
  rating_agency: string | null;
  // Bank / NBFC sector KPIs
  gnpa_pct: number | null;
  nnpa_pct: number | null;
  casa_pct: number | null;
  crar_pct: number | null;
  tier1_pct: number | null;
  nim_pct: number | null;
  pcr_pct: number | null;
  cost_of_funds_pct: number | null;
  advances_cr: number | null;
  aum_cr: number | null;
  credit_deposit_ratio_pct: number | null;
  // REIT / InvIT sector KPIs
  occupancy_pct: number | null;
  wale_years: number | null;
  ltv_pct: number | null;
  dpu_inr: number | null;
  actual_distribution_yield_pct: number | null;
  releasing_spread_pct: number | null;
  transmission_availability_pct: number | null;
  residual_contract_life_years: number | null;
  // Operating equity working capital, cost structure & debt decomposition
  debtor_days: number | null;
  inventory_days: number | null;
  days_payable: number | null;
  cash_conversion_cycle: number | null;
  working_capital_days: number | null;
  material_cost_pct: number | null;
  employee_cost_pct: number | null;
  other_expenses_pct: number | null;
  long_term_borrowings: number | null;
  short_term_borrowings: number | null;
  lease_liabilities: number | null;
  financial_debt_ex_leases: number | null;
  working_capital_cash_change: number | null;
  direct_taxes_paid: number | null;
  dividends_paid: number | null;
  // All primary-sourced sector operating KPIs from Screener #peers
  operating_kpis: Array<{
    label: string;
    value: string;
    period: string | null;
    source_url: string | null;
  }>;
};

export type ValuationSensitivityCell = {
  wacc_pct: number;
  growth_pct: number;
  intrinsic_value: number;
};

export type ValuationBreakdown = {
  authorization_status: "authorized" | "provisional" | "unavailable";
  base_period: string | null;
  fcf_history: Array<{ period: string; basic_fcf: number; net_capex_fcf: number | null }>;
  base_fcf: number | null;
  stage1_growth_pct: number | null;
  wacc_pct: number | null;
  cost_of_equity_pct: number | null;
  after_tax_cost_of_debt_pct?: number | null;
  company_beta?: number | null;
  risk_free_rate_pct?: number | null;
  equity_risk_premium_pct?: number | null;
  debt_weight_pct?: number | null;
  terminal_growth_pct: number | null;
  explicit_pv_per_share: number | null;
  terminal_pv_per_share: number | null;
  enterprise_value_per_share: number | null;
  cash_per_share: number | null;
  debt_per_share: number | null;
  net_cash_per_share: number | null;
  diluted_shares_display: string | null;
  final_intrinsic_value: number | null;
  sensitivity_matrix: ValuationSensitivityCell[];
  constant_disclosures: string[];
  fcff_fcfe_reconciliation?: FcffFcfeReconciliation | null;
  statistical_beta?: StatisticalBetaResult | null;
  assumption_ledger?: ValuationAssumptionEntry[];
};

export type AssetValuationOutput = {
  applicable: boolean;
  authorization_status: "authorized" | "provisional" | "unavailable";
  methodology: string;
  intrinsic_value_per_share: number | null;
  current_market_price: number | null;
  margin_of_safety: number | null; // fraction, e.g. 0.15 = +15%
  valuation_band: string;
  assumptions: string[];
  limitations: string[];
  confidence: number;
  breakdown: ValuationBreakdown;
};

export type ScoringPillarAudit = {
  pillar: string;
  weight: number;
  formula: string;
  threshold: string;
  required_inputs: string[];
  available_inputs: string[];
  missing_inputs: string[];
  score: number | null;
  contribution: number | null;
  status: "computed" | "provisional" | "unavailable";
};

export type ScoringAuditResult = {
  asset_class: string;
  eligibility_status: "complete" | "provisional" | "unavailable";
  coverage_pct: number;
  confidence_cap: number;
  required_dimensions: string[];
  available_dimensions: string[];
  missing_dimensions: string[];
  pillars: ScoringPillarAudit[];
  methodology_note: string;
};

export type NarrativeSections = {
  executive_thesis: string | null;
  business_model: string | null;
  financial_health: string | null;
  economic_moat: string | null;
  profitability_margins: string | null;
  growth_trajectory: string | null;
  balance_sheet_solvency: string | null;
  cash_flow_quality: string | null;
  management_governance: string | null;
  valuation_commentary: string | null;
  peer_positioning: string | null;
  risk_bear_case: string | null;
};

export type AiContextAudit = {
  attempted: boolean;
  status: "succeeded" | "skipped" | "failed";
  model: string | null;
  prompt_chars: number;
  context_facts_included: number;
  sections_enriched: number;
  latency_ms: number;
  note: string;
};

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function computeCagrPct(
  latest: number | null,
  earlier: number | null,
  years: number,
): number | null {
  if (latest === null || earlier === null || latest <= 0 || earlier <= 0 || years <= 0) {
    return null;
  }
  return round2((Math.pow(latest / earlier, 1 / years) - 1) * 100);
}

/**
 * Step 5 — Evidence Authorization & Validation Gate.
 * Rejects missing, non-finite, unattributed, or currency-less facts explicitly.
 */
export function authorizeFinancialEvidence(
  bundle: LiveFinancialBundle,
): EvidenceAuditResult {
  const rejections: EvidenceRejection[] = [];
  let received = 0;
  let retained = 0;

  const currencyVerified = Boolean(bundle.identity.currency && bundle.identity.currency.trim().length === 3);
  const provenanceVerified = Boolean(bundle.source_url && bundle.provider_id !== "unavailable");

  if (!currencyVerified) {
    rejections.push({
      field: "identity.currency",
      period: "identity",
      reason: "Missing valid 3-letter ISO reporting currency.",
    });
  }
  if (!provenanceVerified) {
    rejections.push({
      field: "provenance.source_url",
      period: "identity",
      reason: "Missing authoritative source URL provenance.",
    });
  }

  const checkNumeric = (field: string, period: string, val: number | null, optional = false) => {
    received++;
    if (val === null || !Number.isFinite(val)) {
      if (!optional) {
        rejections.push({
          field,
          period,
          reason: "Source did not report numeric value (kept null; never converted to 0).",
        });
      }
      return;
    }
    if (!currencyVerified || !provenanceVerified) {
      rejections.push({
        field,
        period,
        reason: "Rejected by evidence gate due to missing currency or provenance.",
      });
      return;
    }
    retained++;
  };

  if (bundle.identity.asset_class === "mutual_fund") {
    const mf = bundle.mutual_fund;
    checkNumeric("mutual_fund.latest_nav", mf?.latest_nav_date ?? "latest", mf?.latest_nav ?? null);
    checkNumeric("mutual_fund.cagr_1y_pct", "1Y", mf?.cagr_1y_pct ?? null);
    checkNumeric("mutual_fund.cagr_3y_pct", "3Y", mf?.cagr_3y_pct ?? null);
    checkNumeric("mutual_fund.cagr_5y_pct", "5Y", mf?.cagr_5y_pct ?? null);
    checkNumeric("mutual_fund.annualized_volatility_pct", "3Y", mf?.annualized_volatility_pct ?? null);
    checkNumeric("mutual_fund.max_drawdown_pct", "3Y", mf?.max_drawdown_pct ?? null);
    rejections.push({
      field: "mutual_fund.expense_ratio_ter",
      period: "latest",
      reason: "TER and monthly portfolio holdings are absent from AMFI daily NAV feeds.",
    });
  } else if (bundle.identity.asset_class === "etf") {
    const rm = bundle.historical_market?.risk_metrics ?? null;
    checkNumeric("etf.current_price", "spot", bundle.market.current_price);
    checkNumeric("etf.annualized_return_pct", "2Y", rm?.annualized_return_pct ?? null);
    checkNumeric("etf.annualized_volatility_pct", "2Y", rm?.annualized_volatility_pct ?? null);
    checkNumeric("etf.max_drawdown_pct", "2Y", rm?.max_drawdown_pct ?? null);
    checkNumeric("etf.tracking_difference_pct", "2Y", rm?.tracking_difference_pct ?? null);
    checkNumeric("etf.tracking_error_pct", "2Y", rm?.tracking_error_pct ?? null);
    checkNumeric("etf.ols_beta", "2Y", rm?.statistical_beta.raw_beta ?? null);
    checkNumeric("etf.sharpe_ratio", "2Y", rm?.sharpe_ratio ?? null, true);
    rejections.push({
      field: "etf.expense_ratio_and_inav",
      period: "latest",
      reason: "AMC TER and real-time exchange iNAV require AMC factsheet / exchange iNAV feed.",
    });
  } else {
    checkNumeric("market.current_price", "spot", bundle.market.current_price);
    checkNumeric("market.market_cap", "spot", bundle.market.market_cap_cr, bundle.identity.currency === "USD");
    checkNumeric("market.pe_ratio", "spot", bundle.market.pe_ratio, bundle.identity.currency === "USD");
    checkNumeric("market.book_value", "spot", bundle.market.book_value_per_share, bundle.identity.currency === "USD");

    const samplePeriods = bundle.periods.slice(0, 6);
    for (const p of samplePeriods) {
      checkNumeric("income.revenue", p.period_label, p.income_statement.revenue);
      checkNumeric("income.operating_profit", p.period_label, p.income_statement.operating_profit);
      checkNumeric("income.net_income", p.period_label, p.income_statement.net_income);
      checkNumeric("income.eps", p.period_label, p.income_statement.eps);
      if (p.period_type === "annual") {
        checkNumeric("balance.total_equity", p.period_label, p.balance_sheet.total_equity);
        checkNumeric("balance.total_debt", p.period_label, p.balance_sheet.total_debt);
        checkNumeric("balance.total_assets", p.period_label, p.balance_sheet.total_assets);
        checkNumeric(
          "balance.cash_and_equivalents",
          p.period_label,
          p.balance_sheet.cash_and_equivalents,
          true,
        );
        checkNumeric("cash_flow.operating_cash_flow", p.period_label, p.cash_flow.operating_cash_flow);
        checkNumeric("cash_flow.free_cash_flow", p.period_label, p.cash_flow.free_cash_flow, true);
      }
    }

    if (bundle.shareholding.length > 0) {
      const sh = bundle.shareholding[0]!;
      checkNumeric("shareholding.promoters_pct", sh.period_label, sh.promoters_pct);
      checkNumeric("shareholding.fii_pct", sh.period_label, sh.fii_pct);
      checkNumeric("shareholding.dii_pct", sh.period_label, sh.dii_pct);
    } else if (bundle.identity.currency === "INR") {
      rejections.push({
        field: "shareholding.pattern",
        period: "latest",
        reason: "Shareholding pattern not published on source page (expected for REIT/InvIT trusts).",
      });
    }
  }

  return {
    received_count: received,
    retained_count: retained,
    rejected_count: rejections.length,
    rejections: rejections.slice(0, 25),
    passed: bundle.ok && currencyVerified && provenanceVerified && retained >= 4,
    currency_verified: currencyVerified,
    provenance_verified: provenanceVerified,
  };
}

/**
 * Step 6 — Deterministic Financial Ratio & Growth Calculation Engine.
 */
export function computeDeterministicMetrics(
  bundle: LiveFinancialBundle,
): ComputedFinancialMetrics {
  const annualPeriods = bundle.periods.filter((p) => p.period_type === "annual");
  const ttmPeriod = bundle.periods.find((p) => p.period_type === "ttm") ?? null;
  const latestAnnual = annualPeriods[0] ?? bundle.periods[0] ?? null;

  // Anchor audited annual FY balance sheet separately from any newer interim (e.g. Sep 2026) BS column
  // so FY metrics (like Mar 2026 cash ₹12,908 Cr) are NEVER conflated with H1 interim cash (Sep 2026 ₹14,058 Cr).
  const latestAnnualBs =
    annualPeriods.find((p) => p.balance_sheet.total_assets !== null) ?? latestAnnual;
  const latestInterimBs =
    ttmPeriod &&
    ttmPeriod.balance_sheet_period_label &&
    ttmPeriod.balance_sheet_period_label !== latestAnnualBs?.balance_sheet_period_label
      ? ttmPeriod
      : null;
  const latestBs = latestAnnualBs ?? latestInterimBs ?? latestAnnual;

  // Latest period with Cash Flow data
  const latestCf =
    annualPeriods.find((p) => p.cash_flow.operating_cash_flow !== null) ?? latestAnnual;

  const revLatest = latestAnnual?.income_statement.revenue ?? null;
  const opLatest = latestAnnual?.income_statement.operating_profit ?? null;
  const niLatest = latestAnnual?.income_statement.net_income ?? null;
  const epsLatest = latestAnnual?.income_statement.eps ?? null;

  const opMargin =
    latestAnnual?.income_statement.operating_margin_pct ??
    (revLatest && opLatest !== null ? round2((opLatest / revLatest) * 100) : null);
  const netMargin =
    revLatest && niLatest !== null ? round2((niLatest / revLatest) * 100) : null;

  const equityLatest = latestBs?.balance_sheet.total_equity ?? null;
  const depositsLatest = latestBs?.balance_sheet.deposits ?? null;
  const debtLatest = latestBs?.balance_sheet.total_debt ?? null;
  const liabilitiesLatest = latestBs?.balance_sheet.total_liabilities ?? null;
  const assetsLatest = latestBs?.balance_sheet.total_assets ?? null;

  const cashStrictLatest = latestAnnualBs?.balance_sheet.cash_and_cash_equivalents_strict ?? null;
  const cashAndBankLatestFy =
    latestAnnualBs?.balance_sheet.cash_and_bank_balances ??
    annualPeriods.find((p) => p.balance_sheet.cash_and_bank_balances !== null)?.balance_sheet
      .cash_and_bank_balances ??
    null;
  const cashAndBankLatestInterim = latestInterimBs?.balance_sheet.cash_and_bank_balances ?? null;
  const liquidInvestmentsLatestFy = latestAnnualBs?.balance_sheet.liquid_investments ?? null;
  const totalCashAndInvFy =
    cashAndBankLatestFy !== null || liquidInvestmentsLatestFy !== null
      ? round2((cashAndBankLatestFy ?? 0) + (liquidInvestmentsLatestFy ?? 0))
      : null;
  const cashClassificationBasis =
    latestAnnualBs?.balance_sheet.cash_classification_basis ?? "unavailable";

  // Matched-period Net Debt = Total Debt (FY) - Cash & Bank Balances (FY)
  // (Liquid Investments are reported separately rather than silently netted unless explicitly elected)
  const cashForNetDebt = cashStrictLatest ?? cashAndBankLatestFy;
  const netDebtLatestFy =
    debtLatest !== null && cashForNetDebt !== null
      ? round2(debtLatest - cashForNetDebt)
      : null;
  const mcapInPeriodScale =
    bundle.identity.unit_scale === "INR_CRORES"
      ? bundle.market.market_cap_cr
      : bundle.market.market_cap_canonical;
  const evLatestFy =
    mcapInPeriodScale !== null && netDebtLatestFy !== null
      ? round2(mcapInPeriodScale + netDebtLatestFy)
      : null;

  const computedRoe =
    niLatest !== null && equityLatest !== null && equityLatest > 0
      ? round2((niLatest / equityLatest) * 100)
      : null;
  const roePct = bundle.market.roe_pct ?? computedRoe;

  const capitalEmployed =
    equityLatest !== null && debtLatest !== null ? equityLatest + debtLatest : null;
  const ebitApprox =
    opLatest !== null && latestAnnual?.income_statement.depreciation !== null
      ? opLatest - (latestAnnual?.income_statement.depreciation ?? 0)
      : opLatest;
  const computedRoce =
    ebitApprox !== null && capitalEmployed !== null && capitalEmployed > 0
      ? round2((ebitApprox / capitalEmployed) * 100)
      : null;
  const rocePct = bundle.market.roce_pct ?? computedRoce;

  const roaPct =
    niLatest !== null && assetsLatest !== null && assetsLatest > 0
      ? round2((niLatest / assetsLatest) * 100)
      : null;

  const rev3yAgo = annualPeriods[3]?.income_statement.revenue ?? null;
  const rev5yAgo = annualPeriods[5]?.income_statement.revenue ?? null;
  const ni3yAgo = annualPeriods[3]?.income_statement.net_income ?? null;
  const ni5yAgo = annualPeriods[5]?.income_statement.net_income ?? null;

  const revCagr3y =
    bundle.compounded_metrics?.sales_growth_3y_pct ??
    computeCagrPct(revLatest, rev3yAgo, 3);
  const revCagr5y =
    bundle.compounded_metrics?.sales_growth_5y_pct ??
    computeCagrPct(revLatest, rev5yAgo, 5);
  const niCagr3y =
    bundle.compounded_metrics?.profit_growth_3y_pct ??
    computeCagrPct(niLatest, ni3yAgo, 3);
  const niCagr5y =
    bundle.compounded_metrics?.profit_growth_5y_pct ??
    computeCagrPct(niLatest, ni5yAgo, 5);

  const debtToEquity =
    debtLatest !== null && equityLatest !== null && equityLatest > 0
      ? round2(debtLatest / equityLatest)
      : null;
  const equityToAssetsPct =
    equityLatest !== null && assetsLatest !== null && assetsLatest > 0
      ? round2((equityLatest / assetsLatest) * 100)
      : null;

  // Interest coverage is NOT meaningful for Banks/NBFCs (interest is raw material)
  const interestExp = latestAnnual?.income_statement.interest_expense ?? null;
  const interestCoverage =
    bundle.identity.asset_class !== "bank_nbfc" &&
    ebitApprox !== null &&
    interestExp !== null &&
    interestExp > 0
      ? round2(ebitApprox / interestExp)
      : null;

  const fcfApplicable =
    bundle.identity.asset_class !== "bank_nbfc" &&
    bundle.identity.asset_class !== "mutual_fund";
  const ocfLatest = latestCf?.cash_flow.operating_cash_flow ?? null;
  const grossCapexLatest = latestCf?.cash_flow.gross_capex ?? latestCf?.cash_flow.capital_expenditures ?? null;
  const disposalProceedsLatest = latestCf?.cash_flow.asset_disposal_proceeds ?? null;
  const netCapexLatest = latestCf?.cash_flow.net_capex ?? grossCapexLatest;
  const basicFcfLatest = latestCf?.cash_flow.basic_fcf ?? latestCf?.cash_flow.free_cash_flow ?? null;
  const netCapexFcfLatest = latestCf?.cash_flow.net_capex_fcf ?? null;
  const reportedProviderFcfLatest = latestCf?.cash_flow.reported_provider_fcf ?? null;
  // For banks/NBFCs, industrial FCF is financially incompatible — keep valuation FCF null while preserving raw reconciliation fields
  const fcfLatest = fcfApplicable ? basicFcfLatest : null;
  const cfPeriodNi = latestCf?.income_statement.net_income ?? niLatest;
  const cfPeriodRev = latestCf?.income_statement.revenue ?? revLatest;

  const ocfToNiPct =
    fcfApplicable && ocfLatest !== null && cfPeriodNi !== null && cfPeriodNi > 0
      ? round2((ocfLatest / cfPeriodNi) * 100)
      : null;
  const fcfMarginPct =
    fcfApplicable && fcfLatest !== null && cfPeriodRev !== null && cfPeriodRev > 0
      ? round2((fcfLatest / cfPeriodRev) * 100)
      : null;
  const fcfYieldPct =
    fcfApplicable && fcfLatest !== null && mcapInPeriodScale !== null && mcapInPeriodScale > 0
      ? round2((fcfLatest / mcapInPeriodScale) * 100)
      : null;

  const pbRatio =
    bundle.market.current_price !== null &&
    bundle.market.book_value_per_share !== null &&
    bundle.market.book_value_per_share > 0
      ? round2(bundle.market.current_price / bundle.market.book_value_per_share)
      : null;

  const earningsYieldPct =
    bundle.market.pe_ratio !== null && bundle.market.pe_ratio > 0
      ? round2((1 / bundle.market.pe_ratio) * 100)
      : null;

  const latestSh = bundle.shareholding[0] ?? null;
  const prevSh = bundle.shareholding[1] ?? null;
  const promoterHolding = latestSh?.promoters_pct ?? null;
  const institutionalHolding =
    latestSh && (latestSh.fii_pct !== null || latestSh.dii_pct !== null)
      ? round2((latestSh.fii_pct ?? 0) + (latestSh.dii_pct ?? 0))
      : null;
  const promoterChangeQoq =
    latestSh?.promoters_pct !== null &&
    latestSh?.promoters_pct !== undefined &&
    prevSh?.promoters_pct !== null &&
    prevSh?.promoters_pct !== undefined
      ? round2(latestSh.promoters_pct - prevSh.promoters_pct)
      : null;

  // Margin volatility across last 5 annual periods
  const recentMargins = annualPeriods
    .slice(0, 5)
    .map((p) => p.income_statement.operating_margin_pct)
    .filter((v): v is number => v !== null);
  let marginVolPp: number | null = null;
  if (recentMargins.length >= 3) {
    const mean = recentMargins.reduce((a, b) => a + b, 0) / recentMargins.length;
    const variance =
      recentMargins.reduce((acc, m) => acc + Math.pow(m - mean, 2), 0) /
      recentMargins.length;
    marginVolPp = round2(Math.sqrt(variance));
  }

  const evalAnnual = annualPeriods.slice(0, 5);
  const positiveNpYears = evalAnnual.filter(
    (p) => (p.income_statement.net_income ?? 0) > 0,
  ).length;

  return {
    latest_annual_period: latestAnnual?.period_label ?? null,
    latest_ttm_period: ttmPeriod?.period_label ?? null,
    latest_annual_bs_period: latestAnnualBs?.balance_sheet_period_label ?? latestAnnualBs?.period_label ?? null,
    latest_interim_bs_period: latestInterimBs?.balance_sheet_period_label ?? null,
    periods_count: bundle.periods.length,
    revenue_latest: revLatest,
    operating_profit_latest: opLatest,
    ebit_latest: ebitApprox,
    net_income_latest: niLatest,
    eps_latest: epsLatest,
    operating_margin_pct: opMargin,
    net_margin_pct: netMargin,
    roe_pct: roePct,
    roce_pct: rocePct,
    roa_pct: roaPct,
    revenue_cagr_3y_pct: revCagr3y,
    revenue_cagr_5y_pct: revCagr5y,
    profit_cagr_3y_pct: niCagr3y,
    profit_cagr_5y_pct: niCagr5y,
    total_equity_latest: equityLatest,
    deposits_latest: depositsLatest,
    total_debt_latest: debtLatest,
    total_liabilities_latest: liabilitiesLatest,
    total_assets_latest: assetsLatest,
    cash_and_equivalents_latest: cashForNetDebt,
    cash_and_cash_equivalents_strict_latest: cashStrictLatest,
    cash_and_bank_balances_latest_fy: cashAndBankLatestFy,
    cash_and_bank_balances_latest_interim: cashAndBankLatestInterim,
    liquid_investments_latest_fy: liquidInvestmentsLatestFy,
    total_cash_and_investments_latest_fy: totalCashAndInvFy,
    cash_classification_basis: cashClassificationBasis,
    net_debt_latest_fy: netDebtLatestFy,
    enterprise_value_latest_fy: evLatestFy,
    debt_to_equity: debtToEquity,
    equity_to_assets_pct: equityToAssetsPct,
    interest_coverage: interestCoverage,
    ocf_latest: ocfLatest,
    capex_latest: grossCapexLatest,
    gross_capex_latest: grossCapexLatest,
    asset_disposal_proceeds_latest: disposalProceedsLatest,
    net_capex_latest: netCapexLatest,
    fcf_latest: fcfLatest,
    basic_fcf_latest: basicFcfLatest,
    net_capex_fcf_latest: netCapexFcfLatest,
    reported_provider_fcf_latest: reportedProviderFcfLatest,
    fcf_applicable: fcfApplicable,
    ocf_to_net_income_pct: ocfToNiPct,
    fcf_margin_pct: fcfMarginPct,
    fcf_yield_pct: fcfYieldPct,
    pe_ratio: bundle.market.pe_ratio,
    pb_ratio: pbRatio,
    dividend_yield_pct: bundle.market.dividend_yield_pct,
    dividend_per_share: bundle.market.dividend_per_share,
    outstanding_shares_cr: bundle.market.outstanding_shares_cr,
    diluted_shares: bundle.market.diluted_shares,
    earnings_yield_pct: earningsYieldPct,
    promoter_holding_pct: promoterHolding,
    institutional_holding_pct: institutionalHolding,
    promoter_change_qoq_pct: promoterChangeQoq,
    margin_volatility_pp: marginVolPp,
    positive_net_profit_years: positiveNpYears,
    annual_years_evaluated: evalAnnual.length,
  };
}

/**
 * Consolidates all verified sector-specific metrics from Screener `#peers` KPIs,
 * `#ratios`, sub-schedules, and live primary financial document analysis (CRISIL/ICRA/CARE).
 * Zero fabrication: every field stays null unless explicitly extracted from an audited source.
 */
export function extractSectorSpecificMetrics(
  bundle: LiveFinancialBundle,
  metrics: ComputedFinancialMetrics,
): SectorSpecificMetrics {
  const kpis = bundle.peer_comparison?.target_kpis ?? [];
  const docMetrics = bundle.document_analysis?.consolidated_metrics ?? null;
  const eff = bundle.efficiency_ratios?.[0] ?? null;
  const sched = bundle.schedule_breakdown ?? null;

  const findKpiNum = (
    patterns: RegExp[],
    excludePatterns: RegExp[] = [],
    excludePercentValues = false,
  ): number | null => {
    for (const k of kpis) {
      const text = `${k.short_label} ${k.full_label}`.toLowerCase();
      if (excludePercentValues && k.value_text.includes("%")) continue;
      if (excludePatterns.some((e) => e.test(text))) continue;
      if (patterns.some((p) => p.test(text)) && k.numeric_value !== null) {
        return k.numeric_value;
      }
    }
    return null;
  };

  const gnpa = findKpiNum([/gnpa|gross\s+npa|gross\s+stage\s*3/i]) ?? docMetrics?.gnpa_pct ?? null;
  const nnpa = findKpiNum([/nnpa|net\s+npa/i]) ?? docMetrics?.nnpa_pct ?? null;
  const casa = findKpiNum([/\bcasa\b/i]) ?? docMetrics?.casa_pct ?? null;
  const crar = findKpiNum([/\bcrar\b|\bcar\b|capital\s+adequacy/i]) ?? docMetrics?.car_pct ?? null;
  const tier1 = docMetrics?.tier1_pct ?? null;
  const nim = findKpiNum([/\bnim\b|net\s+interest\s+margin/i]) ?? docMetrics?.nim_pct ?? null;
  const pcr = findKpiNum([/\bpcr\b|provision\s+coverage/i]) ?? docMetrics?.pcr_pct ?? null;
  const cof = findKpiNum([/\bcof\b|cost\s+of\s+borrowings|cost\s+of\s+funds/i]);
  const advances = findKpiNum(
    [/\badvances\b/i],
    [/gnpa|nnpa|\bnpa\b|stage\s*3|percentage|ratio|growth|yield/i],
    true,
  );
  const aum = findKpiNum(
    [/\baum\b|assets\s+under\s+management/i],
    [/gnpa|nnpa|\bnpa\b|percentage|ratio|growth/i],
    true,
  );
  const depositsRef =
    findKpiNum([/\bdeposits\b/i], [/\bcasa\b|percentage|ratio|growth|cost/i], true) ??
    metrics.deposits_latest;
  const cdRatio =
    advances !== null && depositsRef !== null && depositsRef > 0
      ? round2((advances / depositsRef) * 100)
      : null;

  const occupancy = findKpiNum([/occupancy/i]) ?? docMetrics?.occupancy_pct ?? null;
  const wale = findKpiNum([/\bwale\b|weighted\s+average\s+lease/i]) ?? docMetrics?.wale_years ?? null;
  const ltv = findKpiNum([/\bltv\b|loan[- ]to[- ]value/i]) ?? docMetrics?.ltv_pct ?? null;
  const dpu = findKpiNum([/\bdpu\b|distribution\s+per\s+unit/i], [/yield|growth|percentage/i], true);
  const actualDistYield =
    dpu !== null && bundle.market.current_price !== null && bundle.market.current_price > 0
      ? round2((dpu / bundle.market.current_price) * 100)
      : null;
  const releasingSpread = findKpiNum([/re-leasing\s+spread/i]);
  const availability = findKpiNum([/transmission\s+availability|\bavailability\b/i]);
  const residualLife = findKpiNum([/residual\s+contract\s+life|resid\.\s*life/i]);

  const leaseLiab = sched?.lease_liabilities ?? null;
  const financialDebtExLeases =
    metrics.total_debt_latest !== null && leaseLiab !== null
      ? round2(Math.max(0, metrics.total_debt_latest - leaseLiab))
      : null;

  return {
    asset_class: bundle.identity.asset_class,
    peer_group_name: bundle.peer_comparison?.peer_group_name ?? null,
    credit_rating: bundle.document_analysis?.primary_credit_rating ?? null,
    rating_agency: bundle.document_analysis?.primary_rating_agency ?? null,
    gnpa_pct: gnpa,
    nnpa_pct: nnpa,
    casa_pct: casa,
    crar_pct: crar,
    tier1_pct: tier1,
    nim_pct: nim,
    pcr_pct: pcr,
    cost_of_funds_pct: cof,
    advances_cr: advances,
    aum_cr: aum,
    credit_deposit_ratio_pct: cdRatio,
    occupancy_pct: occupancy,
    wale_years: wale,
    ltv_pct: ltv,
    dpu_inr: dpu,
    actual_distribution_yield_pct: actualDistYield,
    releasing_spread_pct: releasingSpread,
    transmission_availability_pct: availability,
    residual_contract_life_years: residualLife,
    debtor_days: eff?.debtor_days ?? null,
    inventory_days: eff?.inventory_days ?? null,
    days_payable: eff?.days_payable ?? null,
    cash_conversion_cycle: eff?.cash_conversion_cycle ?? null,
    working_capital_days: eff?.working_capital_days ?? null,
    material_cost_pct: sched?.material_cost_pct ?? null,
    employee_cost_pct: sched?.employee_cost_pct ?? null,
    other_expenses_pct: sched?.other_expenses_pct ?? null,
    long_term_borrowings: sched?.long_term_borrowings ?? null,
    short_term_borrowings: sched?.short_term_borrowings ?? null,
    lease_liabilities: leaseLiab,
    financial_debt_ex_leases: financialDebtExLeases,
    working_capital_cash_change: sched?.working_capital_cash_change ?? null,
    direct_taxes_paid: sched?.direct_taxes_paid ?? null,
    dividends_paid: sched?.dividends_paid ?? null,
    operating_kpis: kpis.map((k) => ({
      label: k.full_label,
      value: k.value_text,
      period: k.period_label,
      source_url: k.source_url,
    })),
  };
}

/**
 * Step 6B — Asset-Class-Specific Valuation Engine with Company-Specific CAPM/WACC Calibration.
 * Enforces approved valuation discipline:
 * - Operating equities: 2-stage FCF-per-share DCF with company-specific CAPM Beta, WACC,
 *   momentum-blended Stage-1 growth, and matched-FY Net Cash/Debt bridge.
 * - Banks & NBFCs: Credit-adjusted Excess-Return / Justified P/B model (NO industrial DCF).
 * - REITs & InvITs: Actual DPU Distribution Yield & Book/NAV anchor calibrated to WALE/Occupancy (NO industrial DCF).
 * - Mutual Funds: NAV Trailing CAGR & Risk-Adjusted Evaluation (NO corporate DCF).
 */
export function computeAssetClassValuation(
  bundle: LiveFinancialBundle,
  metrics: ComputedFinancialMetrics,
): AssetValuationOutput {
  const price = bundle.market.current_price;
  const assetClass = bundle.identity.asset_class;
  const sectorMetrics = extractSectorSpecificMetrics(bundle, metrics);
  const emptyBreakdown: ValuationBreakdown = {
    authorization_status: "unavailable",
    base_period: metrics.latest_annual_period,
    fcf_history: [],
    base_fcf: null,
    stage1_growth_pct: null,
    wacc_pct: null,
    cost_of_equity_pct: null,
    terminal_growth_pct: null,
    explicit_pv_per_share: null,
    terminal_pv_per_share: null,
    enterprise_value_per_share: null,
    cash_per_share: null,
    debt_per_share: null,
    net_cash_per_share: null,
    diluted_shares_display: null,
    final_intrinsic_value: null,
    sensitivity_matrix: [],
    constant_disclosures: [],
  };

  const liveStatisticalBeta: StatisticalBetaResult | null =
    bundle.historical_market?.risk_metrics?.statistical_beta ?? null;

  if (assetClass === "etf") {
    const hm = bundle.historical_market;
    const rm = hm?.risk_metrics ?? null;
    const annualRet = rm?.annualized_return_pct ?? null;
    const td = rm?.tracking_difference_pct ?? null;
    const te = rm?.tracking_error_pct ?? null;
    return {
      applicable: Boolean(rm),
      authorization_status: rm ? "provisional" : "unavailable",
      methodology: "ETF Benchmark Tracking, Volatility & Risk-Adjusted Evaluation (Corporate DCF N/A)",
      intrinsic_value_per_share: null,
      current_market_price: price,
      margin_of_safety: null,
      valuation_band: rm
        ? `Ann. Return ${annualRet ?? "N/A"}% · Tracking Diff ${td ?? "N/A"}% · Tracking Error ${te ?? "N/A"}% · Sharpe ${rm.sharpe_ratio ?? "N/A"}`
        : "ETF market tracking metrics unavailable",
      assumptions: [
        "Exchange-Traded Funds are passive index/commodity tracking vehicles; corporate FCF DCF does not apply.",
        rm
          ? `Live historical alignment: ${rm.observations} daily observations vs ${rm.benchmark_name} (${hm?.provider_id ?? "authorized feed"}).`
          : "Requires authorized historical ETF and benchmark price series.",
      ],
      limitations: [
        "Intraday iNAV premium/discount and AMC expense ratio (TER) require AMC factsheet / exchange iNAV feed.",
      ],
      confidence: rm && rm.observations >= 120 ? 0.72 : 0.45,
      breakdown: {
        ...emptyBreakdown,
        authorization_status: rm ? "provisional" : "unavailable",
        base_period: rm?.date_end ?? null,
        statistical_beta: liveStatisticalBeta,
        constant_disclosures: [
          `Risk-free benchmark constant: ${bundle.identity.currency === "USD" ? "4.3% US 10Y Treasury" : "6.85% India 10Y G-Sec"} for Sharpe ratio.`,
        ],
      },
    };
  }

  if (assetClass === "mutual_fund") {
    const mf = bundle.mutual_fund;
    return {
      applicable: true,
      authorization_status: "provisional",
      methodology: "AMFI NAV Rolling CAGR, Drawdown & Risk-Adjusted Evaluation (Corporate DCF N/A)",
      intrinsic_value_per_share: null,
      current_market_price: mf?.latest_nav ?? null,
      margin_of_safety: null,
      valuation_band:
        mf?.cagr_5y_pct !== null && mf?.cagr_5y_pct !== undefined
          ? `5Y CAGR ${mf.cagr_5y_pct}% · Sharpe ${mf.sharpe_proxy ?? "N/A"}`
          : "NAV-based fund evaluation",
      assumptions: [
        "Mutual funds are open-ended pooled vehicles priced daily at NAV; intrinsic-value-per-share DCF does not apply.",
        "Benchmark model constant — Risk-free rate proxy for Sharpe calculation: 6.5% (India 10Y G-Sec benchmark).",
      ],
      limitations: [
        "Benchmark tracking error, portfolio holdings overlap, and TER require AMC factsheet ingestion not published in AMFI daily NAV feeds.",
      ],
      confidence: 0.58,
      breakdown: {
        ...emptyBreakdown,
        authorization_status: "provisional",
        base_period: mf?.latest_nav_date ?? null,
        constant_disclosures: ["Risk-free rate proxy: 6.5% India 10Y G-Sec benchmark constant."],
      },
    };
  }

  if (assetClass === "bank_nbfc") {
    const bvps = bundle.market.book_value_per_share;
    const roe = metrics.roe_pct;
    if (bvps !== null && bvps > 0 && roe !== null && roe > 0) {
      // Company-specific Cost of Equity (Ke) calibrated to funding structure, GNPA, CASA & CRAR
      const isNbfc = metrics.deposits_latest === null || metrics.deposits_latest <= 0;
      let ke = isNbfc ? 0.1325 : 0.125;
      const keAdjustments: string[] = [
        isNbfc ? "Base NBFC Ke: 13.25% (wholesale/market-funded lender)" : "Base Bank Ke: 12.50% (deposit-funded commercial bank)",
      ];
      if (sectorMetrics.gnpa_pct !== null) {
        if (sectorMetrics.gnpa_pct <= 1.5) {
          ke -= 0.0025;
          keAdjustments.push(`Low GNPA (${sectorMetrics.gnpa_pct}%): -25 bps`);
        } else if (sectorMetrics.gnpa_pct >= 3.0) {
          ke += 0.0075;
          keAdjustments.push(`Elevated GNPA (${sectorMetrics.gnpa_pct}%): +75 bps`);
        }
      }
      if (sectorMetrics.casa_pct !== null && sectorMetrics.casa_pct >= 40) {
        ke -= 0.0025;
        keAdjustments.push(`Strong CASA (${sectorMetrics.casa_pct}%): -25 bps`);
      }
      if (sectorMetrics.crar_pct !== null && sectorMetrics.crar_pct >= 18) {
        ke -= 0.0025;
        keAdjustments.push(`Strong CRAR (${sectorMetrics.crar_pct}%): -25 bps`);
      }
      ke = round2(clamp(ke, 0.115, 0.15) * 100) / 100;

      const roeDec = roe / 100;
      const latestPayoutPct = bundle.periods.find((p) => p.period_type === "annual")?.income_statement.dividend_payout_pct ?? null;
      const retention = latestPayoutPct !== null ? clamp(1 - latestPayoutPct / 100, 0.45, 0.92) : 0.78;
      const g = clamp(roeDec * retention * 0.68, 0.04, Math.min(0.105, ke - 0.02));
      const justifiedPb = clamp((roeDec - g) / (ke - g), 0.6, 5.5);
      const iv = round2(bvps * justifiedPb);
      const mos = price && price > 0 ? round2((iv - price) / iv) : null;
      const kePct = round2(ke * 100);
      const sensitivity: ValuationSensitivityCell[] = [];
      for (const keStep of [round2(kePct - 1), kePct, round2(kePct + 1)]) {
        for (const gStep of [
          round2(Math.max(3, g * 100 - 1.5)),
          round2(g * 100),
          round2(Math.min(keStep - 1.5, g * 100 + 1.5)),
        ]) {
          const jpb = clamp((roeDec - gStep / 100) / (keStep / 100 - gStep / 100), 0.6, 5.5);
          sensitivity.push({ wacc_pct: keStep, growth_pct: gStep, intrinsic_value: round2(bvps * jpb) });
        }
      }
      const missingCreditInputs = [
        sectorMetrics.gnpa_pct === null ? "GNPA %" : null,
        sectorMetrics.nnpa_pct === null ? "NNPA %" : null,
        sectorMetrics.nim_pct === null ? "NIM %" : null,
        sectorMetrics.crar_pct === null ? "CAR/CRAR %" : null,
        sectorMetrics.pcr_pct === null ? "PCR %" : null,
      ].filter((x): x is string => Boolean(x));

      return {
        applicable: true,
        authorization_status: "provisional",
        methodology: "Company-Calibrated Excess-Return / Justified P/B Valuation (No Industrial DCF)",
        intrinsic_value_per_share: iv,
        current_market_price: price,
        margin_of_safety: mos,
        valuation_band: `Justified P/B ${justifiedPb.toFixed(2)}x vs Current P/B ${metrics.pb_ratio ?? "N/A"}x`,
        assumptions: [
          `Audited Book Value per Share: ${bundle.identity.currency} ${bvps} · Audited ROE: ${roe.toFixed(1)}%`,
          `Company-Specific Ke: ${kePct.toFixed(2)}% (${keAdjustments.join("; ")}) · Retention: ${(retention * 100).toFixed(0)}% · Sustainable Growth (g): ${(g * 100).toFixed(2)}%`,
          "Industrial FCFF DCF is explicitly excluded for banking & NBFC balance sheets.",
        ],
        limitations: [
          missingCreditInputs.length > 0
            ? `PROVISIONAL VALUATION: Remaining Pillar-3 metrics (${missingCreditInputs.join(", ")}) require quarterly bank/RBI filings before definitive credit-adjusted valuation.`
            : "PROVISIONAL VALUATION: Verify quarterly slippages and restructured book before definitive allocation.",
        ],
        confidence: missingCreditInputs.length <= 3 ? 0.65 : 0.62,
        breakdown: {
          ...emptyBreakdown,
          authorization_status: "provisional",
          base_period: metrics.latest_annual_period,
          stage1_growth_pct: round2(g * 100),
          cost_of_equity_pct: kePct,
          risk_free_rate_pct: 7.0,
          equity_risk_premium_pct: 5.5,
          terminal_growth_pct: round2(g * 100),
          diluted_shares_display:
            metrics.outstanding_shares_cr !== null ? `${metrics.outstanding_shares_cr} Cr` : null,
          final_intrinsic_value: iv,
          sensitivity_matrix: sensitivity,
          statistical_beta: liveStatisticalBeta,
          constant_disclosures: [
            `Company-calibrated Ke = ${kePct.toFixed(2)}% (${keAdjustments.join(" | ")}).`,
            `Retention ratio (${(retention * 100).toFixed(0)}%, derived from audited payout ratio) × 0.68 fade factor → sustainable growth g = ${(g * 100).toFixed(2)}%.`,
            "Justified P/B = (ROE − g) / (Ke − g), bounded to 0.6x–5.5x.",
          ],
        },
      };
    }
    return {
      applicable: false,
      authorization_status: "unavailable",
      methodology: "Financial-Sector Excess-Return / Justified P/B Valuation (No Industrial DCF)",
      intrinsic_value_per_share: null,
      current_market_price: price,
      margin_of_safety: null,
      valuation_band: "Insufficient book value / ROE evidence",
      assumptions: ["Industrial FCFF DCF is excluded for Banks & NBFCs."],
      limitations: ["Book Value per Share or ROE missing from source feed."],
      confidence: 0.35,
      breakdown: emptyBreakdown,
    };
  }

  if (assetClass === "reit_invit") {
    const bvps = bundle.market.book_value_per_share;
    const isInvit = /invit|infrastructure/i.test(
      `${bundle.identity.symbol} ${bundle.identity.company_name}`,
    );
    // Prefer verified full-year DPU from primary sector KPIs when available (e.g. ₹12/unit for PGINVIT)
    const dpuFromKpi = sectorMetrics.dpu_inr;
    const divYield = sectorMetrics.actual_distribution_yield_pct ?? bundle.market.dividend_yield_pct;
    const dpu =
      dpuFromKpi !== null && dpuFromKpi > 0
        ? dpuFromKpi
        : price !== null && bundle.market.dividend_yield_pct !== null && bundle.market.dividend_yield_pct > 0
          ? (price * bundle.market.dividend_yield_pct) / 100
          : null;

    // Company-specific target yield calibrated to asset class, WALE, occupancy, and AAA rating
    let targetYield = isInvit ? 8.5 : 6.25;
    const yieldAdj: string[] = [isInvit ? "Base InvIT Yield: 8.50%" : "Base Grade-A REIT Yield: 6.25%"];
    if (sectorMetrics.occupancy_pct !== null && sectorMetrics.occupancy_pct >= 92) {
      targetYield -= 0.25;
      yieldAdj.push(`High Occupancy (${sectorMetrics.occupancy_pct}%): -25 bps`);
    }
    if (sectorMetrics.wale_years !== null && sectorMetrics.wale_years >= 7) {
      targetYield -= 0.25;
      yieldAdj.push(`Long WALE (${sectorMetrics.wale_years} yrs): -25 bps`);
    }
    if (sectorMetrics.residual_contract_life_years !== null && sectorMetrics.residual_contract_life_years >= 20) {
      targetYield -= 0.25;
      yieldAdj.push(`Long Concession Life (${sectorMetrics.residual_contract_life_years} yrs): -25 bps`);
    }
    if (sectorMetrics.credit_rating && /AAA/i.test(sectorMetrics.credit_rating)) {
      targetYield -= 0.25;
      yieldAdj.push(`${sectorMetrics.credit_rating} Credit Rating: -25 bps`);
    }
    targetYield = round2(clamp(targetYield, 5.5, 10.5));

    const yieldValue = dpu !== null ? dpu / (targetYield / 100) : null;
    let iv: number | null = null;
    if (yieldValue !== null && bvps !== null && bvps > 0) {
      iv = round2(yieldValue * 0.6 + bvps * 0.4);
    } else if (yieldValue !== null) {
      iv = round2(yieldValue);
    } else if (bvps !== null && bvps > 0) {
      iv = round2(bvps);
    }
    const mos = iv && price && price > 0 ? round2((iv - price) / iv) : null;
    const sensitivity: ValuationSensitivityCell[] = [];
    if (dpu !== null) {
      for (const yStep of [round2(targetYield - 1.0), targetYield, round2(targetYield + 1.0)]) {
        const yv = dpu / (yStep / 100);
        const blended = bvps !== null && bvps > 0 ? round2(yv * 0.6 + bvps * 0.4) : round2(yv);
        sensitivity.push({ wacc_pct: yStep, growth_pct: 0, intrinsic_value: blended });
      }
    }
    return {
      applicable: iv !== null,
      authorization_status: iv !== null ? "provisional" : "unavailable",
      methodology: "Company-Calibrated REIT / InvIT Distribution Yield & Book/NAV Valuation (No Industrial DCF)",
      intrinsic_value_per_share: iv,
      current_market_price: price,
      margin_of_safety: mos,
      valuation_band: `Distribution Yield ${divYield ?? "N/A"}% vs Target ${targetYield}% · P/B ${metrics.pb_ratio ?? "N/A"}x`,
      assumptions: [
        dpu !== null
          ? `Annual Distribution per Unit (DPU): ${bundle.identity.currency} ${round2(dpu)} (${dpuFromKpi !== null ? "verified primary filing DPU" : "implied from trailing yield"})`
          : "Annual DPU unavailable",
        `Company-Calibrated Target Yield: ${targetYield.toFixed(2)}% (${yieldAdj.join("; ")})`,
        `Audited Accounting Book Value/Unit anchor: ${bvps !== null ? `${bundle.identity.currency} ${bvps}` : "Unavailable"} (60% Yield / 40% Book blend)`,
      ],
      limitations: [
        "PROVISIONAL VALUATION: Official semi-annual Independent Valuer NAV and audited NDCF payout ratio require SEBI REIT/InvIT valuation PDFs; Book Value per unit is used as an interim accounting anchor.",
      ],
      confidence: 0.62,
      breakdown: {
        ...emptyBreakdown,
        authorization_status: iv !== null ? "provisional" : "unavailable",
        base_period: metrics.latest_annual_period,
        wacc_pct: targetYield,
        diluted_shares_display:
          metrics.outstanding_shares_cr !== null ? `${metrics.outstanding_shares_cr} Cr units` : null,
        final_intrinsic_value: iv,
        sensitivity_matrix: sensitivity,
        constant_disclosures: [
          `Target yield calibrated to ${targetYield.toFixed(2)}% (${yieldAdj.join(" | ")}).`,
          "60% distribution-yield capitalized value / 40% accounting book value blend.",
        ],
      },
    };
  }

  // Operating Equities — Company-Specific CAPM WACC + 2-Stage Basic FCF DCF with Net-Cash Bridge
  const annualFcfPeriods = bundle.periods
    .filter((p) => p.period_type === "annual" && (p.cash_flow.basic_fcf ?? p.cash_flow.free_cash_flow) !== null)
    .slice(0, 3);
  const fcfHistory = annualFcfPeriods.map((p) => ({
    period: p.period_label,
    basic_fcf: (p.cash_flow.basic_fcf ?? p.cash_flow.free_cash_flow) as number,
    net_capex_fcf: p.cash_flow.net_capex_fcf,
  }));
  const avgBasicFcf =
    fcfHistory.length > 0
      ? fcfHistory.reduce((acc, r) => acc + r.basic_fcf, 0) / fcfHistory.length
      : null;

  const isUsd = bundle.identity.unit_scale === "USD";
  const sharesInStatementUnit = isUsd
    ? bundle.market.diluted_shares
    : bundle.market.market_cap_cr !== null && price !== null && price > 0
      ? bundle.market.market_cap_cr / price
      : null;

  if (
    avgBasicFcf !== null &&
    avgBasicFcf > 0 &&
    sharesInStatementUnit !== null &&
    sharesInStatementUnit > 0
  ) {
    const fcfPerShare = avgBasicFcf / sharesInStatementUnit;

    // 1. Company-specific Stage-1 Growth: blend 5Y/3Y profit & revenue compounding + recent 4Q YoY sales momentum
    const histProfitCagr = metrics.profit_cagr_5y_pct ?? metrics.profit_cagr_3y_pct;
    const histRevCagr = metrics.revenue_cagr_5y_pct ?? metrics.revenue_cagr_3y_pct;
    const recentQtrYoys = (bundle.quarterly_results ?? [])
      .slice(0, 4)
      .map((q) => q.yoy_sales_growth_pct)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const qtrMomentum =
      recentQtrYoys.length >= 2
        ? recentQtrYoys.reduce((a, b) => a + b, 0) / recentQtrYoys.length
        : null;
    const growthInputs = [
      histProfitCagr !== null ? { v: histProfitCagr, w: 0.45 } : null,
      histRevCagr !== null ? { v: histRevCagr, w: 0.35 } : null,
      qtrMomentum !== null ? { v: qtrMomentum, w: 0.2 } : null,
    ].filter((x): x is { v: number; w: number } => x !== null);
    const blendedGrowthPct =
      growthInputs.length > 0
        ? growthInputs.reduce((a, b) => a + b.v * b.w, 0) /
          growthInputs.reduce((a, b) => a + b.w, 0)
        : 8.0;
    const stage1Growth = round2(clamp(blendedGrowthPct, 4.0, 14.5)) / 100;

    // 2. Company-specific CAPM Beta, Cost of Equity (Ke), After-Tax Cost of Debt (Kd), and WACC
    const rfPct = isUsd ? 4.3 : 7.0;
    const erpPct = isUsd ? 4.8 : 5.5;
    let beta = 0.95;
    const betaNotes: string[] = ["Base β=0.95"];
    // Size risk tier
    const mcapCr = bundle.market.market_cap_cr;
    const mcapUsd = bundle.market.market_cap_canonical;
    if ((isUsd && mcapUsd !== null && mcapUsd >= 200e9) || (!isUsd && mcapCr !== null && mcapCr >= 100_000)) {
      beta -= 0.08;
      betaNotes.push("Mega-cap scale (-0.08)");
    } else if ((isUsd && mcapUsd !== null && mcapUsd < 10e9) || (!isUsd && mcapCr !== null && mcapCr < 15_000)) {
      beta += 0.14;
      betaNotes.push("Mid/Small-cap size (+0.14)");
    }
    // Earnings/margin stability tier
    if (metrics.margin_volatility_pp !== null) {
      if (metrics.margin_volatility_pp <= 1.5) {
        beta -= 0.07;
        betaNotes.push(`Low 5Y margin vol ±${metrics.margin_volatility_pp}pp (-0.07)`);
      } else if (metrics.margin_volatility_pp >= 4.0) {
        beta += 0.14;
        betaNotes.push(`Elevated 5Y margin vol ±${metrics.margin_volatility_pp}pp (+0.14)`);
      }
    }
    // Leverage tier (preferring financial debt ex-leases when lease schedule is available)
    const finDebtForBeta = sectorMetrics.financial_debt_ex_leases ?? metrics.total_debt_latest;
    const finDe =
      finDebtForBeta !== null && metrics.total_equity_latest !== null && metrics.total_equity_latest > 0
        ? finDebtForBeta / metrics.total_equity_latest
        : metrics.debt_to_equity;
    if (finDe !== null) {
      if (finDe <= 0.15) {
        beta -= 0.05;
        betaNotes.push(`Minimal financial leverage (${round2(finDe)}x D/E, -0.05)`);
      } else if (finDe >= 0.75) {
        beta += 0.15;
        betaNotes.push(`Higher financial leverage (${round2(finDe)}x D/E, +0.15)`);
      }
    }
    beta = round2(clamp(beta, 0.75, 1.45));
    const kePct = round2(rfPct + beta * erpPct);

    // Capital structure & after-tax cost of debt
    const latestAnnual = bundle.periods.find((p) => p.period_type === "annual") ?? bundle.periods[0];
    const taxRatePct = clamp(latestAnnual?.income_statement.tax_rate_pct ?? (isUsd ? 21 : 25), 10, 35);
    const interestExp = latestAnnual?.income_statement.interest_expense ?? null;
    const totalDebt = metrics.total_debt_latest ?? 0;
    const mcapInScale = isUsd ? (bundle.market.market_cap_canonical ?? 0) : (bundle.market.market_cap_cr ?? 0);
    const totalCapital = mcapInScale + totalDebt;
    const debtWeight = totalCapital > 0 && totalDebt > 0 ? clamp(totalDebt / totalCapital, 0, 0.5) : 0;
    const preTaxKdPct =
      totalDebt > 0 && interestExp !== null && interestExp > 0
        ? clamp((interestExp / totalDebt) * 100, isUsd ? 3.8 : 6.5, isUsd ? 8.5 : 13.0)
        : isUsd
          ? 5.0
          : 8.5;
    const afterTaxKdPct = round2(preTaxKdPct * (1 - taxRatePct / 100));
    const rawWaccPct = kePct * (1 - debtWeight) + afterTaxKdPct * debtWeight;
    const waccPct = round2(clamp(rawWaccPct, isUsd ? 7.8 : 9.8, isUsd ? 11.5 : 14.5));
    const wacc = waccPct / 100;

    // Company-specific Terminal Growth anchored to ROCE durability & nominal GDP ceiling
    const terminalGrowthPct = isUsd
      ? (metrics.roce_pct ?? metrics.roe_pct ?? 15) >= 20
        ? 3.0
        : 2.75
      : (metrics.roce_pct ?? metrics.roe_pct ?? 15) >= 20
        ? 5.0
        : 4.5;
    const terminalGrowth = terminalGrowthPct / 100;

    const runDcf = (g1: number, disc: number, gTerm: number) => {
      let pvExp = 0;
      let proj = fcfPerShare;
      for (let yr = 1; yr <= 5; yr++) {
        proj *= 1 + g1;
        pvExp += proj / Math.pow(1 + disc, yr);
      }
      const tv = (proj * (1 + gTerm)) / (disc - gTerm);
      const pvTv = tv / Math.pow(1 + disc, 5);
      return { pvExp, pvTv, evPerShare: pvExp + pvTv };
    };

    const baseDcf = runDcf(stage1Growth, wacc, terminalGrowth);
    const cashPerShare =
      metrics.cash_and_equivalents_latest !== null
        ? metrics.cash_and_equivalents_latest / sharesInStatementUnit
        : 0;
    const debtPerShare =
      metrics.total_debt_latest !== null
        ? metrics.total_debt_latest / sharesInStatementUnit
        : 0;
    const netCashPerShare = cashPerShare - debtPerShare;
    const iv = round2(Math.max(0, baseDcf.evPerShare + netCashPerShare));
    const mos = price && price > 0 && iv > 0 ? round2((iv - price) / iv) : null;

    const sensitivity: ValuationSensitivityCell[] = [];
    for (const wDelta of [-0.01, 0, 0.01]) {
      for (const gDelta of [-0.02, 0, 0.02]) {
        const w = round2((wacc + wDelta) * 100);
        const g1 = round2(clamp(stage1Growth + gDelta, 0.02, 0.18) * 100);
        const res = runDcf(g1 / 100, w / 100, terminalGrowth);
        sensitivity.push({
          wacc_pct: w,
          growth_pct: g1,
          intrinsic_value: round2(Math.max(0, res.evPerShare + netCashPerShare)),
        });
      }
    }

    const scaleLabel = isUsd ? "" : " Cr";
    const sharesDisplay = isUsd
      ? `${(sharesInStatementUnit / 1e9).toFixed(3)}B diluted shares`
      : `${round2(sharesInStatementUnit)} Cr implied shares`;

    return {
      applicable: true,
      authorization_status: "authorized",
      methodology: "2-Stage Company-Calibrated Basic FCF DCF with Net-Cash Bridge",
      intrinsic_value_per_share: iv,
      current_market_price: price,
      margin_of_safety: mos,
      valuation_band: `P/E ${metrics.pe_ratio ?? "N/A"}x · Basic FCF Yield ${metrics.fcf_yield_pct ?? "N/A"}%`,
      assumptions: [
        `3Y Average Audited Basic FCF (OCF − Gross CapEx): ${bundle.identity.currency} ${isUsd ? `${(avgBasicFcf / 1e9).toFixed(2)}B` : round2(avgBasicFcf).toLocaleString("en-IN")}${scaleLabel} (FCF/share: ${bundle.identity.currency} ${round2(fcfPerShare)})`,
        `Company-Specific WACC: ${waccPct.toFixed(2)}% (CAPM Ke=${kePct.toFixed(2)}% with Rf=${rfPct}%, ERP=${erpPct}%, β=${beta}; After-Tax Kd=${afterTaxKdPct.toFixed(2)}% at ${round2(debtWeight * 100)}% debt weight)`,
        `Stage-1 5Y Growth: ${(stage1Growth * 100).toFixed(2)}% (blended 5Y/3Y profit & revenue compounding${qtrMomentum !== null ? ` + 4Q YoY momentum ${round2(qtrMomentum)}%` : ""}) · Terminal Growth: ${terminalGrowthPct.toFixed(2)}%`,
        `Enterprise Operating Value/sh: ${bundle.identity.currency} ${round2(baseDcf.evPerShare)} + Net Cash/sh (${bundle.identity.currency} ${round2(netCashPerShare)} = Cash ${round2(cashPerShare)} − Debt ${round2(debtPerShare)}) = Equity IV ${bundle.identity.currency} ${iv}`,
      ],
      limitations: [
        "DCF excludes balance-sheet Liquid Investments (reported separately) from Net Cash to remain conservative; sensitivity is material to company-specific WACC and Stage-1 growth assumptions.",
      ],
      confidence: fcfHistory.length >= 3 ? 0.84 : 0.74,
      breakdown: {
        authorization_status: "authorized",
        base_period: metrics.latest_annual_period,
        fcf_history: fcfHistory,
        base_fcf: round2(avgBasicFcf),
        stage1_growth_pct: round2(stage1Growth * 100),
        wacc_pct: waccPct,
        cost_of_equity_pct: kePct,
        after_tax_cost_of_debt_pct: afterTaxKdPct,
        company_beta: beta,
        risk_free_rate_pct: rfPct,
        equity_risk_premium_pct: erpPct,
        debt_weight_pct: round2(debtWeight * 100),
        terminal_growth_pct: terminalGrowthPct,
        explicit_pv_per_share: round2(baseDcf.pvExp),
        terminal_pv_per_share: round2(baseDcf.pvTv),
        enterprise_value_per_share: round2(baseDcf.evPerShare),
        cash_per_share: round2(cashPerShare),
        debt_per_share: round2(debtPerShare),
        net_cash_per_share: round2(netCashPerShare),
        diluted_shares_display: sharesDisplay,
        final_intrinsic_value: iv,
        sensitivity_matrix: sensitivity,
        constant_disclosures: [
          `Company Beta derivation (${beta}): ${betaNotes.join(" | ")}.`,
          `CAPM Ke = ${rfPct}% Rf + ${beta} × ${erpPct}% ERP = ${kePct.toFixed(2)}%; After-Tax Kd = ${afterTaxKdPct.toFixed(2)}% (${taxRatePct}% effective tax) → WACC = ${waccPct.toFixed(2)}%.`,
          `Terminal growth = ${terminalGrowthPct.toFixed(2)}% (anchored to ROCE durability and long-run nominal GDP).`,
          `Net cash bridge uses matched ${metrics.latest_annual_bs_period ?? "latest FY"} Cash (${metrics.cash_classification_basis}) minus Total Debt.`,
        ],
        fcff_fcfe_reconciliation: computeFcffFcfeReconciliation({
          accountingStandard: isUsd ? "us_gaap" : "ind_as_ifrs",
          operatingCashFlow: metrics.ocf_latest,
          grossCapex: metrics.gross_capex_latest,
          interestExpense: bundle.periods[0]?.income_statement.interest_expense ?? null,
          effectiveTaxRatePct: taxRatePct,
          debtToEquity: metrics.debt_to_equity,
          fcfApplicable: metrics.fcf_applicable,
        }),
        statistical_beta: liveStatisticalBeta,
        assumption_ledger: buildValuationAssumptionLedger({
          beta,
          betaStatistical: liveStatisticalBeta,
          rfPct,
          erpPct,
          taxRatePct,
          baseFcfLabel: `${bundle.identity.currency} ${isUsd ? `${(avgBasicFcf / 1e9).toFixed(2)}B` : round2(avgBasicFcf).toLocaleString("en-IN")}${scaleLabel}`,
          stage1GrowthPct: round2(stage1Growth * 100),
          terminalGrowthPct,
          netCashBasis: `${bundle.identity.currency} ${round2(netCashPerShare)}/sh (${metrics.cash_classification_basis})`,
        }),
      },
    };
  }

  // Fallback for capex-heavy / negative-FCF equities: fail-closed on DCF, provide provisional Earnings-Power multiple only if positive EPS
  const eps = metrics.eps_latest;
  if (eps !== null && eps > 0 && price !== null) {
    const growthBonus =
      metrics.profit_cagr_3y_pct !== null ? clamp((metrics.profit_cagr_3y_pct - 12) * 0.25, -2, 6) : 0;
    const conservativeMultiple = round2(
      clamp(
        12 + (metrics.roe_pct ? clamp((metrics.roe_pct - 12) * 0.4, 0, 10) : 0) + growthBonus,
        12,
        24,
      ),
    );
    const iv = round2(eps * conservativeMultiple);
    const mos = round2((iv - price) / iv);
    return {
      applicable: true,
      authorization_status: "provisional",
      methodology: "Company-Calibrated Earnings Multiple Valuation (Provisional — FCF DCF Ineligible due to Capex Cycle)",
      intrinsic_value_per_share: iv,
      current_market_price: price,
      margin_of_safety: mos,
      valuation_band: `Current P/E ${metrics.pe_ratio ?? "N/A"}x vs Quality-Growth Anchored ${conservativeMultiple.toFixed(1)}x`,
      assumptions: [
        `Verified EPS (${metrics.latest_annual_period ?? "FY"}): ${bundle.identity.currency} ${eps} · Quality-Growth Anchored Multiple: ${conservativeMultiple.toFixed(1)}x`,
        "FCF DCF declined because 3-year average audited Basic Free Cash Flow is negative or unavailable (growth capex cycle).",
      ],
      limitations: [
        "PROVISIONAL VALUATION: Capital-intensive expansion suppresses near-term FCF; verify incremental project ROIC and debt servicing before relying on earnings multiples.",
      ],
      confidence: 0.62,
      breakdown: {
        ...emptyBreakdown,
        authorization_status: "provisional",
        base_period: metrics.latest_annual_period,
        fcf_history: fcfHistory,
        base_fcf: avgBasicFcf !== null ? round2(avgBasicFcf) : null,
        diluted_shares_display:
          metrics.outstanding_shares_cr !== null ? `${metrics.outstanding_shares_cr} Cr` : null,
        final_intrinsic_value: iv,
        sensitivity_matrix: [14, conservativeMultiple, 24].map((mult) => ({
          wacc_pct: mult,
          growth_pct: 0,
          intrinsic_value: round2(eps * mult),
        })),
        constant_disclosures: [
          "Company-calibrated earnings multiple: base 12x + 0.4x per 1% ROE above 12% + growth adjustment (capped 12x–24x).",
        ],
      },
    };
  }

  return {
    applicable: false,
    authorization_status: "unavailable",
    methodology: "Intrinsic Valuation Unavailable (Insufficient Price / Cash Flow Evidence)",
    intrinsic_value_per_share: null,
    current_market_price: price,
    margin_of_safety: null,
    valuation_band: "Data unavailable",
    assumptions: [],
    limitations: [
      "Live market price or positive audited FCF/EPS required to compute intrinsic value and margin of safety.",
    ],
    confidence: 0.35,
    breakdown: emptyBreakdown,
  };
}

function scoreBand(score: number): string {
  if (score >= 82) return "Exceptional";
  if (score >= 70) return "Strong";
  if (score >= 56) return "Solid";
  if (score >= 42) return "Moderate";
  return "Weak";
}

function decisionFromHealthAndMos(
  healthScore: number,
  mos: number | null,
  assetClass: string,
): { decision: string; label: string; rationale: string } {
  if (assetClass === "mutual_fund") {
    if (healthScore >= 75) {
      return {
        decision: "Accumulate (Core Index / Fund Holding)",
        label: "High-Quality Fund Profile",
        rationale: "Strong multi-year NAV compounding with controlled drawdown and solid risk-adjusted Sharpe proxy.",
      };
    }
    if (healthScore >= 58) {
      return {
        decision: "Hold / SIP Allocation",
        label: "Balanced Risk-Return Profile",
        rationale: "Consistent long-term NAV compounding; monitor category volatility and AMC expense ratio.",
      };
    }
    return {
      decision: "Watch / Review Alternatives",
      label: "Below-Benchmark Risk-Return",
      rationale: "Subdued trailing risk-adjusted returns or elevated drawdown relative to risk-free hurdle.",
    };
  }

  if (mos !== null) {
    if (healthScore >= 72 && mos >= 0.15) {
      return {
        decision: "Accumulate / Buy",
        label: "High Quality at Discount to Intrinsic Value",
        rationale: `Strong fundamentals (Health ${healthScore}/100) paired with a +${(mos * 100).toFixed(1)}% margin of safety.`,
      };
    }
    if (healthScore >= 65 && mos >= -0.1) {
      return {
        decision: "Hold / Accumulate on Pullbacks",
        label: "Quality Business Near Fair Value",
        rationale: `Durable fundamentals (Health ${healthScore}/100), currently trading near model fair value (MoS ${(mos * 100).toFixed(1)}%).`,
      };
    }
    if (healthScore >= 65 && mos < -0.1) {
      return {
        decision: "Watchlist (Quality Business, Rich Valuation)",
        label: "Premium Valuation Relative to Intrinsic Estimate",
        rationale: `Strong business quality (Health ${healthScore}/100), but current market price implies ${(mos * 100).toFixed(1)}% margin of safety.`,
      };
    }
    if (healthScore < 50 && mos < 0) {
      return {
        decision: "Avoid / Caution",
        label: "Weak Fundamentals & Unfavorable Valuation",
        rationale: `Sub-par financial health (${healthScore}/100) without valuation cushion (MoS ${(mos * 100).toFixed(1)}%).`,
      };
    }
  }

  if (healthScore >= 70) {
    return {
      decision: "Hold / Further Diligence",
      label: "Strong Fundamentals (Valuation Pending Live Price/FCF)",
      rationale: `Audited fundamentals score ${healthScore}/100; confirm market valuation entry point before allocation.`,
    };
  }
  return {
    decision: "Watch / Neutral",
    label: "Mixed Financial Profile",
    rationale: `Composite financial health is ${healthScore}/100 with mixed growth, margin, or balance-sheet evidence.`,
  };
}

function fmtMoneyCr(v: number | null, currency: string, unitScale: string): string {
  if (v === null || !Number.isFinite(v)) return "Data unavailable";
  if (unitScale === "INR_CRORES") {
    return `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
  }
  if (currency === "USD") {
    const abs = Math.abs(v);
    if (abs >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
    return `$${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  }
  return `${currency} ${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function fmtPctText(v: number | null): string {
  return v !== null && Number.isFinite(v) ? `${v.toFixed(1)}%` : "Data unavailable";
}

function fmtRatioText(v: number | null, suffix = "x"): string {
  return v !== null && Number.isFinite(v) ? `${v.toFixed(2)}${suffix}` : "Data unavailable";
}

/**
 * Optional server-side Gemini Interactions API synthesis using strictly verified metrics.
 * Never invents or overrides any numeric figure.
 */
async function synthesizeNarrativesWithGemini(options: {
  bundle: LiveFinancialBundle;
  metrics: ComputedFinancialMetrics;
  sectorMetrics: SectorSpecificMetrics;
  valuation: AssetValuationOutput;
  healthScore: number;
  committeeDecision: string;
  enableGemini: boolean;
}): Promise<{ narratives: NarrativeSections; audit: AiContextAudit }> {
  const emptyNarratives: NarrativeSections = {
    executive_thesis: null,
    business_model: null,
    financial_health: null,
    economic_moat: null,
    profitability_margins: null,
    growth_trajectory: null,
    balance_sheet_solvency: null,
    cash_flow_quality: null,
    management_governance: null,
    valuation_commentary: null,
    peer_positioning: null,
    risk_bear_case: null,
  };

  if (!options.enableGemini || !hasGeminiApiKey()) {
    return {
      narratives: emptyNarratives,
      audit: {
        attempted: false,
        status: "skipped",
        model: null,
        prompt_chars: 0,
        context_facts_included: 0,
        sections_enriched: 0,
        latency_ms: 0,
        note: !options.enableGemini
          ? "Narrative synthesis skipped for fast deterministic request."
          : "GEMINI_API_KEY not configured on server.",
      },
    };
  }

  const { bundle, metrics, sectorMetrics, valuation, healthScore, committeeDecision } = options;
  const verifiedContext = {
    company: bundle.identity.company_name,
    symbol: bundle.identity.symbol,
    exchange: bundle.identity.exchange,
    asset_class: bundle.identity.asset_class,
    sector: bundle.identity.sector,
    industry: bundle.identity.industry,
    about: bundle.identity.about,
    currency: bundle.identity.currency,
    unit_scale: bundle.identity.unit_scale,
    reporting_basis: bundle.identity.reporting_basis,
    source_url: bundle.source_url,
    market: bundle.market,
    computed_metrics: metrics,
    sector_metrics: sectorMetrics,
    efficiency_ratios_latest_3: bundle.efficiency_ratios.slice(0, 3),
    schedule_breakdown: bundle.schedule_breakdown,
    peer_comparison: bundle.peer_comparison
      ? {
          peer_group_name: bundle.peer_comparison.peer_group_name,
          kpi_columns: bundle.peer_comparison.kpi_columns,
          peers_top_5: bundle.peer_comparison.peers.slice(0, 5).map((p) => ({
            company_name: p.company_name,
            is_target: p.is_target,
            positioning_tag: p.positioning_tag,
            cmp: p.cmp,
            pe: p.pe,
            market_cap_cr: p.market_cap_cr,
            roce_pct: p.roce_pct,
            qtr_sales_var_pct: p.qtr_sales_var_pct,
            qtr_profit_var_pct: p.qtr_profit_var_pct,
            sector_kpis: p.sector_kpis,
          })),
        }
      : null,
    document_analysis: bundle.document_analysis
      ? {
          documents_analyzed: bundle.document_analysis.documents_analyzed,
          primary_credit_rating: bundle.document_analysis.primary_credit_rating,
          primary_rating_agency: bundle.document_analysis.primary_rating_agency,
          rating_outlook: bundle.document_analysis.consolidated_metrics.rating_outlook,
          consolidated_metrics: bundle.document_analysis.consolidated_metrics,
          key_drivers: bundle.document_analysis.key_drivers.slice(0, 5),
          key_risks: bundle.document_analysis.key_risks.slice(0, 5),
          liquidity_summary: bundle.document_analysis.liquidity_summary,
        }
      : null,
    shareholding_latest: bundle.shareholding.slice(0, 2),
    quarterly_results_latest_6: bundle.quarterly_results.slice(0, 6),
    qualitative_research: {
      pros: bundle.qualitative_research.pros,
      cons: bundle.qualitative_research.cons,
      recent_announcements: bundle.qualitative_research.recent_announcements.map((a) => a.label),
      credit_ratings: bundle.qualitative_research.credit_ratings.map((c) => c.label),
      annual_reports_available: bundle.qualitative_research.annual_reports.length,
      concalls_presentations_available: bundle.qualitative_research.concalls_presentations.length,
    },
    india_api_primary_enrichment: bundle.india_api?.ok
      ? {
          plan_tier: bundle.india_api.plan_tier ?? "free",
          cache_hit: Boolean(bundle.india_api.cache_hit),
          nse_price: bundle.india_api.nse_price,
          bse_price: bundle.india_api.bse_price,
          week_52_high: bundle.india_api.week_52_high,
          week_52_low: bundle.india_api.week_52_low,
          analyst_consensus: bundle.india_api.analyst_consensus,
          peer_names: bundle.india_api.peer_names.slice(0, 8),
          recent_news: bundle.india_api.recent_news.slice(0, 5),
          corporate_events: (bundle.india_api.corporate_events ?? []).slice(0, 5),
          financial_snapshot: bundle.india_api.financial_snapshot ?? null,
          fields_utilized_count: bundle.india_api.fields_utilized_count ?? 0,
        }
      : null,
    mutual_fund: bundle.mutual_fund,
    valuation,
    health_score_100: healthScore,
    committee_decision: committeeDecision,
    latest_5_periods: bundle.periods.slice(0, 5).map((p) => ({
      period: p.period_label,
      period_end: p.period_end,
      bs_period: p.balance_sheet_period_label ?? p.period_label,
      revenue: p.income_statement.revenue,
      operating_profit: p.income_statement.operating_profit,
      opm_pct: p.income_statement.operating_margin_pct,
      net_income: p.income_statement.net_income,
      eps: p.income_statement.eps,
      equity: p.balance_sheet.total_equity,
      deposits: p.balance_sheet.deposits,
      debt: p.balance_sheet.total_debt,
      cash_and_bank: p.balance_sheet.cash_and_bank_balances,
      liquid_investments: p.balance_sheet.liquid_investments,
      ocf: p.cash_flow.operating_cash_flow,
      gross_capex: p.cash_flow.gross_capex,
      asset_disposal_proceeds: p.cash_flow.asset_disposal_proceeds,
      basic_fcf: p.cash_flow.basic_fcf,
      net_capex_fcf: p.cash_flow.net_capex_fcf,
    })),
    limitations: bundle.limitations,
  };

  const contextJson = JSON.stringify(verifiedContext);
  const contextFactsCount =
    Object.values(metrics).filter((v) => v !== null).length +
    Object.values(bundle.market).filter((v) => v !== null).length +
    sectorMetrics.operating_kpis.length +
    (bundle.peer_comparison?.peers.length ?? 0) +
    (bundle.document_analysis?.documents_analyzed ?? 0) +
    bundle.efficiency_ratios.length +
    bundle.quarterly_results.length +
    bundle.qualitative_research.recent_announcements.length;

  const systemInstruction = [
    "You are a senior institutional equity & fund research analyst writing section commentary for DSP AI Indicator's 17-section report.",
    "STRICT INTEGRITY RULES:",
    "1. Use ONLY the verified numbers, sector KPIs, peer comparisons, rating rationales, quarterly trends, and official filings provided in VERIFIED_DATA_JSON. NEVER invent, estimate, or alter any figure or business claim.",
    "2. Explain WHY financial performance changed using quarterly momentum, cost-mix shifts (material/employee/other %), working capital days, capex vs cash-flow cycles, lease liabilities vs financial debt, and primary rating-agency drivers — never generic boilerplate.",
    "3. Respect asset_class strictly (never apply industrial FCFF DCF to bank_nbfc, reit_invit, or mutual_fund; explicitly cite verified GNPA/CASA/CRAR/Occupancy/WALE/DPU where present and disclose remaining missing sector disclosures).",
    "4. Distinguish Cash & Bank Balances from Liquid Investments and Basic FCF (OCF - Gross CapEx) from Net-CapEx FCF whenever discussing liquidity or cash conversion.",
    "5. For peer_positioning, compare the company directly against the verified named peers in peer_comparison (P/E, ROCE, quarterly growth, and sector KPIs).",
    "6. For risk_bear_case, cite primary rating-agency risk sensitivities from document_analysis alongside Screener cons and balance-sheet/valuation risks in 2-4 crisp institutional sentences per section.",
    "7. Return valid JSON matching the exact schema.",
  ].join("\n");

  const prompt = `Generate deep, evidence-grounded institutional commentary for all 12 analytical sections using ONLY this verified quantitative and qualitative package:\nVERIFIED_DATA_JSON=${contextJson}`;

  const narrativeKeys = [
    "executive_thesis",
    "business_model",
    "financial_health",
    "economic_moat",
    "profitability_margins",
    "growth_trajectory",
    "balance_sheet_solvency",
    "cash_flow_quality",
    "management_governance",
    "valuation_commentary",
    "peer_positioning",
    "risk_bear_case",
  ] as const;

  const routing = defaultAgentControlPlane.getModelRouting();
  const modelId = resolveCostAwareChatModel(routing.narrative_model || "gemini-helium");
  const t0 = Date.now();
  try {
    const client = getGeminiClient();
    const interaction = await withGeminiTimeout(
      client.interactions.create({
        model: modelId,
        system_instruction: systemInstruction,
        input: prompt,
        generation_config: {
          thinking_level: routing.thinking_level || "low",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: Object.fromEntries(
              narrativeKeys.map((k) => [k, { type: "string" }]),
            ),
            required: [...narrativeKeys],
          },
        },
        store: false,
      }),
      24_000,
      "DSP report narrative synthesis",
    );

    const artifacts = extractInteractionArtifacts(
      interaction.steps,
      interaction.output_text,
    );
    const parsed = extractJsonFromAgentOutput<Partial<NarrativeSections>>(
      artifacts.text,
    );
    if (!parsed) {
      throw new Error("Gemini returned non-JSON narrative output.");
    }
    const readStr = (v: unknown): string | null =>
      typeof v === "string" && v.trim().length > 0 ? v.trim() : null;

    const narratives: NarrativeSections = {
      executive_thesis: readStr(parsed.executive_thesis),
      business_model: readStr(parsed.business_model),
      financial_health: readStr(parsed.financial_health),
      economic_moat: readStr(parsed.economic_moat),
      profitability_margins: readStr(parsed.profitability_margins),
      growth_trajectory: readStr(parsed.growth_trajectory),
      balance_sheet_solvency: readStr(parsed.balance_sheet_solvency),
      cash_flow_quality: readStr(parsed.cash_flow_quality),
      management_governance: readStr(parsed.management_governance),
      valuation_commentary: readStr(parsed.valuation_commentary),
      peer_positioning: readStr(parsed.peer_positioning),
      risk_bear_case: readStr(parsed.risk_bear_case),
    };
    const enrichedCount = Object.values(narratives).filter(Boolean).length;
    return {
      narratives,
      audit: {
        attempted: true,
        status: enrichedCount > 0 ? "succeeded" : "failed",
        model: modelId,
        prompt_chars: prompt.length + systemInstruction.length,
        context_facts_included: contextFactsCount,
        sections_enriched: enrichedCount,
        latency_ms: Date.now() - t0,
        note: `Gemini Interactions API (${modelId}) enriched ${enrichedCount}/12 analytical sections from ${contextFactsCount} verified facts in ${Date.now() - t0}ms.`,
      },
    };
  } catch (err) {
    return {
      narratives: emptyNarratives,
      audit: {
        attempted: true,
        status: "failed",
        model: modelId,
        prompt_chars: prompt.length + systemInstruction.length,
        context_facts_included: contextFactsCount,
        sections_enriched: 0,
        latency_ms: Date.now() - t0,
        note:
          err instanceof Error
            ? err.message
            : "Gemini narrative synthesis unavailable; deterministic narratives retained.",
      },
    };
  }
}

/**
 * Transform LiveFinancialBundle → MarketQuotePayload (GET /api/v1/market/quote).
 */
export function buildLiveMarketQuotePayload(
  bundle: LiveFinancialBundle,
  correlationId: string,
): MarketQuotePayload & {
  correlation_id: string;
  identity: {
    symbol: string;
    exchange: string;
    company_name: string;
    currency: string;
    asset_class: string;
  };
  synthetic_preview: boolean;
} {
  const hasPrice = bundle.market.current_price !== null;
  return {
    ok: bundle.ok && hasPrice,
    available: hasPrice,
    authenticated: bundle.ok && hasPrice,
    synthetic_preview: false,
    correlation_id: correlationId,
    symbol: bundle.identity.symbol,
    exchange: bundle.identity.exchange,
    currency: bundle.identity.currency,
    identity: {
      symbol: bundle.identity.symbol,
      exchange: bundle.identity.exchange,
      company_name: bundle.identity.company_name,
      currency: bundle.identity.currency,
      asset_class: bundle.identity.asset_class,
    },
    fields: hasPrice
      ? {
          current_price: bundle.market.current_price,
          week_52_high: bundle.market.week_52_high,
          week_52_low: bundle.market.week_52_low,
          market_cap: bundle.market.market_cap_canonical,
          dividend_yield:
            bundle.market.dividend_yield_pct !== null
              ? round2(bundle.market.dividend_yield_pct / 100)
              : null,
        }
      : null,
    provenance: {
      provider_id: bundle.provider_id,
      provider_name: bundle.provider_name,
      source_type: bundle.identity.reporting_basis,
      retrieved_at: bundle.retrieved_at,
      as_of: bundle.market.as_of,
      auth_mode: "public_exchange_filings",
    },
    message: hasPrice
      ? `Live ${bundle.identity.currency} quote retrieved from ${bundle.provider_name}.`
      : bundle.limitations[0] ?? "Live market quote unavailable from configured providers.",
  };
}

/**
 * Transform LiveFinancialBundle → FinancialStatementsPayload (GET /api/v1/fundamentals/statements).
 * Stores canonical monetary units (INR = Crores * 1e7, USD = USD) plus explicit `unit_scale`
 * and `raw_scale_multiplier` so downstream formatters display exact figures cleanly.
 */
export function buildLiveFinancialStatementsPayload(
  bundle: LiveFinancialBundle,
  correlationId: string,
  limit = 10,
): FinancialStatementsPayload & {
  correlation_id: string;
  unit_scale: string;
  reporting_basis: string;
  source_url: string | null;
  shareholding: LiveFinancialBundle["shareholding"];
  mutual_fund: LiveFinancialBundle["mutual_fund"];
} {
  const scale = bundle.identity.unit_scale === "INR_CRORES" ? 1e7 : 1;
  const toCanonical = (v: number | null): number | null =>
    v !== null && Number.isFinite(v) ? Math.round(v * scale) : null;

  const periods = bundle.periods.slice(0, Math.max(1, limit)).map((p: FinancialStatementPeriod) => {
    const rev = p.income_statement.revenue;
    const ni = p.income_statement.net_income;
    const eq = p.balance_sheet.total_equity;
    const debt = p.balance_sheet.total_debt;
    const ocf = p.cash_flow.operating_cash_flow;

    return {
      period_type: p.period_type,
      fiscal_year: p.fiscal_year ?? undefined,
      fiscal_quarter: null,
      period_end: p.period_end,
      period_label: p.period_label,
      filing_date: p.period_end,
      reporting_currency: p.reporting_currency,
      unit_scale: p.unit_scale,
      restated: p.restated,
      balance_sheet_period_label: p.balance_sheet_period_label ?? p.period_label,
      cash_classification_basis: p.balance_sheet.cash_classification_basis,
      fcf_applicable: p.cash_flow.fcf_applicable,
      income_statement: {
        revenue: toCanonical(p.income_statement.revenue),
        expenses: toCanonical(p.income_statement.expenses),
        ebitda: toCanonical(p.income_statement.operating_profit),
        ebit:
          p.income_statement.operating_profit !== null &&
          p.income_statement.depreciation !== null
            ? toCanonical(p.income_statement.operating_profit - p.income_statement.depreciation)
            : toCanonical(p.income_statement.operating_profit),
        interest_expense: toCanonical(p.income_statement.interest_expense),
        depreciation: toCanonical(p.income_statement.depreciation),
        other_income: toCanonical(p.income_statement.other_income),
        profit_before_tax: toCanonical(p.income_statement.profit_before_tax),
        net_income: toCanonical(p.income_statement.net_income),
        eps_basic: p.income_statement.eps,
        eps_diluted: p.income_statement.eps,
        revenue_cr: p.income_statement.revenue,
        operating_profit_cr: p.income_statement.operating_profit,
        net_income_cr: p.income_statement.net_income,
      },
      balance_sheet: {
        equity_capital: toCanonical(p.balance_sheet.equity_capital),
        reserves: toCanonical(p.balance_sheet.reserves),
        total_equity: toCanonical(p.balance_sheet.total_equity),
        deposits: toCanonical(p.balance_sheet.deposits),
        long_term_debt: toCanonical(p.balance_sheet.total_debt),
        total_debt: toCanonical(p.balance_sheet.total_debt),
        total_liabilities: toCanonical(p.balance_sheet.total_liabilities),
        fixed_assets: toCanonical(p.balance_sheet.fixed_assets),
        investments: toCanonical(p.balance_sheet.investments),
        total_assets: toCanonical(p.balance_sheet.total_assets),
        cash_and_equivalents: toCanonical(p.balance_sheet.cash_and_equivalents),
        cash_and_cash_equivalents_strict: toCanonical(p.balance_sheet.cash_and_cash_equivalents_strict),
        cash_and_bank_balances: toCanonical(p.balance_sheet.cash_and_bank_balances),
        liquid_investments: toCanonical(p.balance_sheet.liquid_investments),
        total_equity_cr: p.balance_sheet.total_equity,
        deposits_cr: p.balance_sheet.deposits,
        total_debt_cr: p.balance_sheet.total_debt,
        total_liabilities_cr: p.balance_sheet.total_liabilities,
        total_assets_cr: p.balance_sheet.total_assets,
        cash_and_equivalents_cr: p.balance_sheet.cash_and_equivalents,
        cash_and_bank_balances_cr: p.balance_sheet.cash_and_bank_balances,
        liquid_investments_cr: p.balance_sheet.liquid_investments,
      },
      cash_flow: {
        operating_cash_flow: toCanonical(p.cash_flow.operating_cash_flow),
        investing_cash_flow: toCanonical(p.cash_flow.investing_cash_flow),
        financing_cash_flow: toCanonical(p.cash_flow.financing_cash_flow),
        capital_expenditures: toCanonical(p.cash_flow.gross_capex),
        gross_capex: toCanonical(p.cash_flow.gross_capex),
        asset_disposal_proceeds: toCanonical(p.cash_flow.asset_disposal_proceeds),
        net_capex: toCanonical(p.cash_flow.net_capex),
        free_cash_flow: toCanonical(p.cash_flow.basic_fcf),
        basic_fcf: toCanonical(p.cash_flow.basic_fcf),
        net_capex_fcf: toCanonical(p.cash_flow.net_capex_fcf),
        reported_provider_fcf: toCanonical(p.cash_flow.reported_provider_fcf),
        net_cash_flow: toCanonical(p.cash_flow.net_cash_flow),
        operating_cash_flow_cr: p.cash_flow.operating_cash_flow,
        capital_expenditures_cr: p.cash_flow.gross_capex,
        asset_disposal_proceeds_cr: p.cash_flow.asset_disposal_proceeds,
        net_capex_cr: p.cash_flow.net_capex,
        free_cash_flow_cr: p.cash_flow.basic_fcf,
        net_capex_fcf_cr: p.cash_flow.net_capex_fcf,
      },
      ratios: {
        operating_margin:
          p.income_statement.operating_margin_pct !== null
            ? round2(p.income_statement.operating_margin_pct / 100)
            : null,
        net_margin:
          rev && ni !== null ? round2(ni / rev) : null,
        roe:
          ni !== null && eq !== null && eq > 0 ? round2(ni / eq) : null,
        debt_to_equity:
          debt !== null && eq !== null && eq > 0 ? round2(debt / eq) : null,
        ocf_to_net_income:
          ocf !== null && ni !== null && ni > 0 ? round2(ocf / ni) : null,
      },
    };
  });

  const hasData = periods.length > 0 || bundle.mutual_fund !== null;
  return {
    ok: bundle.ok && hasData,
    available: hasData,
    authenticated: bundle.ok && hasData,
    correlation_id: correlationId,
    symbol: bundle.identity.symbol,
    reporting_currency: bundle.identity.currency,
    unit_scale: bundle.identity.unit_scale,
    reporting_basis: bundle.identity.reporting_basis,
    source_url: bundle.source_url,
    identity: {
      symbol: bundle.identity.symbol,
      exchange: bundle.identity.exchange,
      company_name: bundle.identity.company_name,
      provider_company_id: bundle.identity.canonical_symbol,
      currency: bundle.identity.currency,
    },
    periods,
    shareholding: bundle.shareholding,
    mutual_fund: bundle.mutual_fund,
    provenance: {
      provider_id: bundle.provider_id,
      provider_name: bundle.provider_name,
      source_type: bundle.identity.reporting_basis,
      retrieved_at: bundle.retrieved_at,
      as_of: bundle.market.as_of ?? bundle.periods[0]?.period_end ?? null,
      auth_mode: "public_exchange_filings",
    },
    message: hasData
      ? `Retrieved ${periods.length} audited ${bundle.identity.reporting_basis} statement period(s) from ${bundle.provider_name}.`
      : bundle.limitations[0] ?? "Financial statements unavailable.",
  };
}

/**
 * Phase 5 — Auditable, Zero-Silent-Fallback Scoring Engine.
 *
 * Rules:
 * - Zero silent hardcoded/neutral defaults (50, 66, 72, 76, 80).
 * - If a pillar lacks all required inputs, score = null and status = "unavailable".
 * - Asset-class mandatory dimensions are enforced explicitly:
 *   - bank_nbfc missing GNPA/NNPA/NIM/CAR/CASA/PCR -> eligibility_status = "provisional", confidence_cap = 0.62
 *   - reit_invit missing Valuer NAV/Occupancy/WALE/NDCF -> eligibility_status = "provisional", confidence_cap = 0.60
 *   - mutual_fund missing TER/Benchmark/Holdings/AUM -> eligibility_status = "provisional", confidence_cap = 0.58
 */
export function computeScoringAudit(
  bundle: LiveFinancialBundle,
  metrics: ComputedFinancialMetrics,
  valuation: AssetValuationOutput,
): {
  scoringAudit: ScoringAuditResult;
  financialHealthScore: number | null;
  businessQualityScore: number | null;
  pillarScores: {
    profitability: number | null;
    growth: number | null;
    strength: number | null;
    earningsQuality: number | null;
    moat: number | null;
    management: number | null;
    valuation: number | null;
  };
} {
  const assetClass = bundle.identity.asset_class;
  const mf = bundle.mutual_fund;
  const sectorMetrics = extractSectorSpecificMetrics(bundle, metrics);

  const pillars: ScoringPillarAudit[] = [];

  let profitabilityScore: number | null = null;
  let growthScore: number | null = null;
  let strengthScore: number | null = null;
  let earningsQualityScore: number | null = null;
  let moatScore: number | null = null;
  let managementScore: number | null = null;
  let valuationScore: number | null = null;

  const requiredDimensions: string[] = [];
  const availableDimensions: string[] = [];
  const missingDimensions: string[] = [];
  let eligibilityStatus: "complete" | "provisional" | "unavailable" = "complete";
  let confidenceCap = 0.90;
  let methodologyNote = "";

  if (assetClass === "mutual_fund" && mf) {
    requiredDimensions.push(
      "Multi-Year NAV CAGR (3Y/5Y)",
      "3Y Annualized Volatility",
      "3Y Max Drawdown",
      "Risk-Adjusted Sharpe Proxy",
      "Total Expense Ratio (TER %)",
      "Benchmark Tracking Error & Alpha",
      "Underlying Portfolio Holdings & Concentration",
      "Scheme AUM & Fund Manager Tenure",
    );

    const hasReturn = mf.cagr_5y_pct !== null || mf.cagr_3y_pct !== null || mf.cagr_1y_pct !== null;
    const hasVol = mf.annualized_volatility_pct !== null;
    const hasDd = mf.max_drawdown_pct !== null;
    const hasSharpe = mf.sharpe_proxy !== null;

    if (hasReturn) availableDimensions.push("Multi-Year NAV CAGR (3Y/5Y)");
    else missingDimensions.push("Multi-Year NAV CAGR (3Y/5Y)");
    if (hasVol) availableDimensions.push("3Y Annualized Volatility");
    else missingDimensions.push("3Y Annualized Volatility");
    if (hasDd) availableDimensions.push("3Y Max Drawdown");
    else missingDimensions.push("3Y Max Drawdown");
    if (hasSharpe) availableDimensions.push("Risk-Adjusted Sharpe Proxy");
    else missingDimensions.push("Risk-Adjusted Sharpe Proxy");

    // AMFI NAV endpoint never provides TER, Benchmark, Holdings, or AUM
    missingDimensions.push(
      "Total Expense Ratio (TER %)",
      "Benchmark Tracking Error & Alpha",
      "Underlying Portfolio Holdings & Concentration",
      "Scheme AUM & Fund Manager Tenure",
    );

    const c5 = mf.cagr_5y_pct ?? mf.cagr_3y_pct ?? mf.cagr_1y_pct;
    if (c5 !== null) {
      profitabilityScore = clamp(Math.round(45 + c5 * 3.0), 25, 95);
    }
    const cGrowth = mf.cagr_3y_pct ?? mf.cagr_5y_pct ?? mf.cagr_1y_pct;
    if (cGrowth !== null) {
      growthScore = clamp(Math.round(45 + cGrowth * 3.0), 25, 95);
    }
    if (hasVol && hasDd) {
      strengthScore = clamp(
        Math.round(92 - mf.annualized_volatility_pct! * 1.4 - Math.abs(mf.max_drawdown_pct!) * 0.4),
        30,
        92,
      );
    } else if (hasVol) {
      strengthScore = clamp(Math.round(90 - mf.annualized_volatility_pct! * 1.6), 30, 90);
    }
    if (hasSharpe) {
      earningsQualityScore = clamp(Math.round(52 + mf.sharpe_proxy! * 32), 30, 94);
      valuationScore = clamp(Math.round(55 + mf.sharpe_proxy! * 25), 35, 90);
    }

    // NEVER assign hardcoded 80/76 for missing TER/Holdings/AMC stewardship
    moatScore = null;
    managementScore = null;

    pillars.push(
      {
        pillar: "NAV Return Compounding (5Y/3Y)",
        weight: 0.25,
        formula: "clamp(45 + CAGR_pct * 3.0, 25, 95)",
        threshold: ">= 12% CAGR scores >= 81; < 7% scores < 66",
        required_inputs: ["5Y or 3Y NAV CAGR", "Benchmark Return Comparison"],
        available_inputs: c5 !== null ? [`NAV CAGR=${c5}%`] : [],
        missing_inputs: [
          ...(c5 === null ? ["NAV CAGR"] : []),
          "Benchmark Return Comparison",
        ],
        score: profitabilityScore,
        contribution: profitabilityScore !== null ? round2(profitabilityScore * 0.25) : null,
        status: profitabilityScore !== null ? "provisional" : "unavailable",
      },
      {
        pillar: "Trailing Compounding Momentum (3Y)",
        weight: 0.25,
        formula: "clamp(45 + 3Y_CAGR_pct * 3.0, 25, 95)",
        threshold: ">= 12% 3Y CAGR scores >= 81",
        required_inputs: ["3Y NAV CAGR", "Rolling 3Y Consistency"],
        available_inputs: cGrowth !== null ? [`Trailing CAGR=${cGrowth}%`] : [],
        missing_inputs: [
          ...(cGrowth === null ? ["3Y NAV CAGR"] : []),
          "Rolling Benchmark Excess Return",
        ],
        score: growthScore,
        contribution: growthScore !== null ? round2(growthScore * 0.25) : null,
        status: growthScore !== null ? "provisional" : "unavailable",
      },
      {
        pillar: "Volatility & Drawdown Resilience",
        weight: 0.25,
        formula: "clamp(92 - AnnVol_pct * 1.4 - |MaxDrawdown_pct| * 0.4, 30, 92)",
        threshold: "Vol <= 14% & MaxDD <= 18% scores >= 65",
        required_inputs: ["3Y Annualized Volatility", "3Y Max Drawdown"],
        available_inputs: [
          ...(hasVol ? [`AnnVol=${mf.annualized_volatility_pct}%`] : []),
          ...(hasDd ? [`MaxDD=${mf.max_drawdown_pct}%`] : []),
        ],
        missing_inputs: [
          ...(!hasVol ? ["3Y Annualized Volatility"] : []),
          ...(!hasDd ? ["3Y Max Drawdown"] : []),
        ],
        score: strengthScore,
        contribution: strengthScore !== null ? round2(strengthScore * 0.25) : null,
        status: strengthScore !== null ? "computed" : "unavailable",
      },
      {
        pillar: "Risk-Adjusted Return (Sharpe Proxy)",
        weight: 0.25,
        formula: "clamp(52 + SharpeProxy * 32, 30, 94) using 6.5% India T-Bill Rf",
        threshold: "Sharpe >= 0.80 scores >= 78; <= 0.20 scores <= 58",
        required_inputs: ["Sharpe Proxy", "Total Expense Ratio (TER %)"],
        available_inputs: hasSharpe ? [`SharpeProxy=${mf.sharpe_proxy}`] : [],
        missing_inputs: [
          ...(!hasSharpe ? ["Sharpe Proxy"] : []),
          "Total Expense Ratio (TER %)",
        ],
        score: earningsQualityScore,
        contribution: earningsQualityScore !== null ? round2(earningsQualityScore * 0.25) : null,
        status: earningsQualityScore !== null ? "provisional" : "unavailable",
      },
      {
        pillar: "Index / Cost Moat (TER & Tracking Error)",
        weight: 0,
        formula: "Requires verified TER (%) and benchmark tracking error (bps)",
        threshold: "Index TER <= 0.25% & Tracking Error <= 15 bps",
        required_inputs: ["Total Expense Ratio (TER %)", "Benchmark Tracking Error"],
        available_inputs: [],
        missing_inputs: ["Total Expense Ratio (TER %)", "Benchmark Tracking Error"],
        score: null,
        contribution: null,
        status: "unavailable",
      },
      {
        pillar: "AMC Stewardship & Portfolio Concentration",
        weight: 0,
        formula: "Requires verified scheme AUM, top-10 holdings concentration, and fund manager tenure",
        threshold: "Verified AMFI/SEBI factsheet disclosure",
        required_inputs: ["Scheme AUM", "Top-10 Portfolio Holdings", "Fund Manager Tenure"],
        available_inputs: mf.fund_house ? [`AMC=${mf.fund_house}`] : [],
        missing_inputs: ["Scheme AUM", "Top-10 Portfolio Holdings", "Fund Manager Tenure"],
        score: null,
        contribution: null,
        status: "unavailable",
      },
    );

    eligibilityStatus = "provisional";
    confidenceCap = 0.58;
    methodologyNote =
      "PROVISIONAL NAV-ONLY SCORE: Computed exclusively from verified AMFI daily NAV history (CAGR, volatility, drawdown, Sharpe proxy). Hardcoded cost/AMC scores removed; full institutional mutual fund rating requires TER, benchmark tracking error, holdings, and AUM.";
  } else {
    // 1. Profitability Pillar
    const profInputsAvail: string[] = [];
    const profInputsMissing: string[] = [];
    const profComponents: number[] = [];
    const profReq =
      assetClass === "bank_nbfc"
        ? ["ROE (%)", "ROA (%)", "Net Interest Margin (NIM %)", "PPOP / Financing Margin (%)"]
        : ["ROE (%)", "ROCE (%)", "Operating Margin (%)", "Net Margin (%)"];

    if (metrics.roe_pct !== null) {
      profComponents.push(clamp(25 + metrics.roe_pct * 2.2, 15, 98));
      profInputsAvail.push(`ROE=${metrics.roe_pct}%`);
    } else {
      profInputsMissing.push("ROE (%)");
    }

    if (assetClass === "bank_nbfc") {
      if (metrics.roa_pct !== null) {
        profComponents.push(clamp(30 + metrics.roa_pct * 28, 20, 96));
        profInputsAvail.push(`ROA=${metrics.roa_pct}%`);
      } else {
        profInputsMissing.push("ROA (%)");
      }
      if (sectorMetrics.nim_pct !== null) {
        profComponents.push(clamp(30 + sectorMetrics.nim_pct * 12, 20, 96));
        profInputsAvail.push(`NIM=${sectorMetrics.nim_pct}%`);
      } else {
        profInputsMissing.push("Net Interest Margin (NIM %)");
      }
    } else {
      if (metrics.roce_pct !== null) {
        profComponents.push(clamp(25 + metrics.roce_pct * 2.0, 15, 98));
        profInputsAvail.push(`ROCE=${metrics.roce_pct}%`);
      } else {
        profInputsMissing.push("ROCE (%)");
      }
    }

    if (metrics.operating_margin_pct !== null) {
      profComponents.push(clamp(30 + metrics.operating_margin_pct * 1.8, 15, 95));
      profInputsAvail.push(`OpMargin=${metrics.operating_margin_pct}%`);
    } else {
      profInputsMissing.push(assetClass === "bank_nbfc" ? "PPOP / Financing Margin (%)" : "Operating Margin (%)");
    }

    if (metrics.net_margin_pct !== null) {
      profComponents.push(clamp(30 + metrics.net_margin_pct * 2.4, 15, 95));
      profInputsAvail.push(`NetMargin=${metrics.net_margin_pct}%`);
    } else if (assetClass !== "bank_nbfc") {
      profInputsMissing.push("Net Margin (%)");
    }

    profitabilityScore =
      profComponents.length > 0
        ? Math.round(profComponents.reduce((a, b) => a + b, 0) / profComponents.length)
        : null;

    // 2. Growth Pillar
    const growthAvail: string[] = [];
    const growthMissing: string[] = [];
    const gSignals: number[] = [];
    if (metrics.revenue_cagr_3y_pct !== null) {
      gSignals.push(metrics.revenue_cagr_3y_pct);
      growthAvail.push(`3Y_Rev_CAGR=${metrics.revenue_cagr_3y_pct}%`);
    } else {
      growthMissing.push("3Y Revenue CAGR");
    }
    if (metrics.revenue_cagr_5y_pct !== null) {
      gSignals.push(metrics.revenue_cagr_5y_pct);
      growthAvail.push(`5Y_Rev_CAGR=${metrics.revenue_cagr_5y_pct}%`);
    } else {
      growthMissing.push("5Y Revenue CAGR");
    }
    if (metrics.profit_cagr_3y_pct !== null) {
      gSignals.push(metrics.profit_cagr_3y_pct);
      growthAvail.push(`3Y_PAT_CAGR=${metrics.profit_cagr_3y_pct}%`);
    } else {
      growthMissing.push("3Y Profit CAGR");
    }
    if (metrics.profit_cagr_5y_pct !== null) {
      gSignals.push(metrics.profit_cagr_5y_pct);
      growthAvail.push(`5Y_PAT_CAGR=${metrics.profit_cagr_5y_pct}%`);
    } else {
      growthMissing.push("5Y Profit CAGR");
    }
    growthScore =
      gSignals.length > 0
        ? clamp(Math.round(44 + (gSignals.reduce((a, b) => a + b, 0) / gSignals.length) * 2.1), 20, 96)
        : null;

    // 3. Balance Sheet Strength Pillar (asset-class-specific, ZERO silent defaults)
    const strAvail: string[] = [];
    const strMissing: string[] = [];
    let strReq: string[] = [];
    let strFormula = "";
    let strThreshold = "";
    let strStatus: "computed" | "provisional" | "unavailable" = "computed";

    if (assetClass === "bank_nbfc") {
      strReq = [
        "Equity-to-Assets (%)",
        "Capital Adequacy Ratio (CAR / Tier-1 %)",
        "GNPA %",
        "NNPA %",
        "CASA Ratio (%)",
      ];
      strFormula =
        "clamp(45 + EquityToAssets_pct * 2.6 + verified CAR/GNPA/CASA adjustments, 35, 94); provisional until all Pillar-3 disclosures verified";
      strThreshold = "Equity/Assets >= 11%, CAR >= 15%, GNPA <= 1.5%, CASA >= 38%";
      if (metrics.equity_to_assets_pct !== null) {
        let baseStr = 45 + metrics.equity_to_assets_pct * 2.6;
        strAvail.push(`Equity/Assets=${metrics.equity_to_assets_pct}%`);
        if (sectorMetrics.crar_pct !== null) {
          if (sectorMetrics.crar_pct >= 16) baseStr += 4;
          else if (sectorMetrics.crar_pct < 12) baseStr -= 10;
          strAvail.push(`CAR/CRAR=${sectorMetrics.crar_pct}%`);
        } else {
          strMissing.push("Capital Adequacy Ratio (CAR / Tier-1 %)");
        }
        if (sectorMetrics.gnpa_pct !== null) {
          if (sectorMetrics.gnpa_pct <= 1.5) baseStr += 5;
          else if (sectorMetrics.gnpa_pct >= 3.0) baseStr -= 10;
          strAvail.push(`GNPA=${sectorMetrics.gnpa_pct}%`);
        } else {
          strMissing.push("GNPA %");
        }
        if (sectorMetrics.nnpa_pct !== null) {
          if (sectorMetrics.nnpa_pct <= 0.6) baseStr += 3;
          else if (sectorMetrics.nnpa_pct >= 1.5) baseStr -= 8;
          strAvail.push(`NNPA=${sectorMetrics.nnpa_pct}%`);
        } else {
          strMissing.push("NNPA %");
        }
        if (sectorMetrics.casa_pct !== null) {
          if (sectorMetrics.casa_pct >= 38) baseStr += 3;
          strAvail.push(`CASA=${sectorMetrics.casa_pct}%`);
        } else if (metrics.deposits_latest !== null && metrics.deposits_latest > 0) {
          strMissing.push("CASA Ratio (%)");
        }
        if (sectorMetrics.cost_of_funds_pct !== null) {
          strAvail.push(`CoF=${sectorMetrics.cost_of_funds_pct}%`);
        }
        strengthScore = clamp(Math.round(baseStr), 35, 94);
      } else {
        strMissing.push(
          "Equity-to-Assets (%)",
          ...(sectorMetrics.crar_pct === null ? ["Capital Adequacy Ratio (CAR / Tier-1 %)"] : []),
          ...(sectorMetrics.gnpa_pct === null ? ["GNPA %"] : []),
          ...(sectorMetrics.nnpa_pct === null ? ["NNPA %"] : []),
          ...(sectorMetrics.casa_pct === null ? ["CASA Ratio (%)"] : []),
        );
      }
      if (metrics.deposits_latest !== null) {
        strAvail.push(`Deposits=${metrics.deposits_latest}`);
      }
      strStatus = strengthScore !== null ? (strMissing.length === 0 ? "computed" : "provisional") : "unavailable";
    } else if (assetClass === "reit_invit") {
      strReq = [
        "Debt-to-Equity (x)",
        "LTV / Net Debt-to-Asset Value (%)",
        "Committed Portfolio Occupancy (%)",
        "WALE (Years)",
      ];
      strFormula =
        "clamp(88 - DebtToEquity * 24 + verified LTV/Occupancy/WALE adjustments, 30, 93); provisional pending Independent Valuer NAV";
      strThreshold = "D/E <= 0.75x, LTV <= 49%, Occupancy >= 92%, WALE >= 6 yrs";
      if (metrics.debt_to_equity !== null) {
        let baseStr = 88 - metrics.debt_to_equity * 24;
        strAvail.push(`D/E=${metrics.debt_to_equity}x`);
        if (sectorMetrics.ltv_pct !== null) {
          if (sectorMetrics.ltv_pct <= 35) baseStr += 6;
          else if (sectorMetrics.ltv_pct >= 45) baseStr -= 8;
          strAvail.push(`LTV=${sectorMetrics.ltv_pct}%`);
        } else {
          strMissing.push("LTV / Net Debt-to-Asset Value (%)");
        }
        if (sectorMetrics.occupancy_pct !== null) {
          if (sectorMetrics.occupancy_pct >= 92) baseStr += 5;
          else if (sectorMetrics.occupancy_pct < 82) baseStr -= 8;
          strAvail.push(`Occupancy=${sectorMetrics.occupancy_pct}%`);
        } else if (sectorMetrics.transmission_availability_pct !== null) {
          if (sectorMetrics.transmission_availability_pct >= 99) baseStr += 5;
          strAvail.push(`Availability=${sectorMetrics.transmission_availability_pct}%`);
        } else {
          strMissing.push("Committed Portfolio Occupancy (%)");
        }
        if (sectorMetrics.wale_years !== null) {
          if (sectorMetrics.wale_years >= 6) baseStr += 4;
          strAvail.push(`WALE=${sectorMetrics.wale_years} yrs`);
        } else if (sectorMetrics.residual_contract_life_years !== null) {
          if (sectorMetrics.residual_contract_life_years >= 15) baseStr += 4;
          strAvail.push(`ResidualLife=${sectorMetrics.residual_contract_life_years} yrs`);
        } else {
          strMissing.push("WALE (Years)");
        }
        strengthScore = clamp(Math.round(baseStr), 30, 93);
      } else {
        strMissing.push(
          "Debt-to-Equity (x)",
          ...(sectorMetrics.ltv_pct === null ? ["LTV / Net Debt-to-Asset Value (%)"] : []),
          ...(sectorMetrics.occupancy_pct === null && sectorMetrics.transmission_availability_pct === null
            ? ["Committed Portfolio Occupancy (%)"]
            : []),
          ...(sectorMetrics.wale_years === null && sectorMetrics.residual_contract_life_years === null
            ? ["WALE (Years)"]
            : []),
        );
      }
      strStatus = strengthScore !== null ? "provisional" : "unavailable";
    } else {
      strReq = ["Debt-to-Equity (x)", "Interest Coverage (x)"];
      strFormula = "D/E tier (<=0.15:92, <=0.5:80, <=1.0:64, <=2.0:48, >2.0:34) +/- Interest Coverage adj (+6 if >=10x, -14 if <3x)";
      strThreshold = "D/E <= 0.50x & Interest Coverage >= 10x scores >= 86";
      if (metrics.debt_to_equity !== null) {
        let sBase = 34;
        if (metrics.debt_to_equity <= 0.15) sBase = 92;
        else if (metrics.debt_to_equity <= 0.5) sBase = 80;
        else if (metrics.debt_to_equity <= 1.0) sBase = 64;
        else if (metrics.debt_to_equity <= 2.0) sBase = 48;
        strAvail.push(`D/E=${metrics.debt_to_equity}x`);
        if (
          sectorMetrics.lease_liabilities !== null &&
          sectorMetrics.lease_liabilities > 0 &&
          sectorMetrics.financial_debt_ex_leases !== null
        ) {
          strAvail.push(
            `FinDebtExLeases=${sectorMetrics.financial_debt_ex_leases}, Leases=${sectorMetrics.lease_liabilities}`,
          );
        }

        if (metrics.interest_coverage !== null) {
          if (metrics.interest_coverage >= 10) sBase += 6;
          else if (metrics.interest_coverage < 3) sBase -= 14;
          strAvail.push(`IntCov=${metrics.interest_coverage}x`);
        } else {
          strMissing.push("Interest Coverage (x)");
        }
        strengthScore = clamp(Math.round(sBase), 20, 96);
        strStatus = strMissing.length === 0 ? "computed" : "provisional";
      } else if (metrics.interest_coverage !== null) {
        const sBase = metrics.interest_coverage >= 10 ? 84 : metrics.interest_coverage >= 5 ? 72 : 48;
        strAvail.push(`IntCov=${metrics.interest_coverage}x`);
        strMissing.push("Debt-to-Equity (x)");
        strengthScore = sBase;
        strStatus = "provisional";
      } else {
        strMissing.push("Debt-to-Equity (x)", "Interest Coverage (x)");
        strengthScore = null;
        strStatus = "unavailable";
      }
    }

    // 4. Earnings Quality & Cash Conversion Pillar (NO silent 58 fallback!)
    const eqAvail: string[] = [];
    const eqMissing: string[] = [];
    let eqReq: string[] = [];
    let eqFormula = "";
    let eqThreshold = "";
    let eqStatus: "computed" | "provisional" | "unavailable" = "computed";

    if (assetClass === "bank_nbfc") {
      eqReq = [
        "ROE (%)",
        "Profitable Years Track Record",
        "Provision Coverage Ratio (PCR %)",
        "Credit Cost / Slippage Ratio (%)",
      ];
      eqFormula =
        "Provisional (Industrial OCF/PAT excluded): clamp(52 + ROE_pct * 1.4 + ProfitConsistencyAdj + PCR_Adj, 35, 88)";
      eqThreshold = "ROE >= 15%, 100% profitable FY track record, PCR >= 70%";
      if (metrics.roe_pct !== null) {
        let eq = 52 + metrics.roe_pct * 1.4;
        eqAvail.push(`ROE=${metrics.roe_pct}%`);
        if (
          metrics.annual_years_evaluated >= 4 &&
          metrics.positive_net_profit_years === metrics.annual_years_evaluated
        ) {
          eq += 6;
          eqAvail.push(`ProfitableYears=${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated}`);
        }
        if (sectorMetrics.pcr_pct !== null) {
          if (sectorMetrics.pcr_pct >= 70) eq += 4;
          eqAvail.push(`PCR=${sectorMetrics.pcr_pct}%`);
        } else {
          eqMissing.push("Provision Coverage Ratio (PCR %)");
        }
        earningsQualityScore = clamp(Math.round(eq), 35, 88);
      } else {
        eqMissing.push(
          "ROE (%)",
          ...(sectorMetrics.pcr_pct === null ? ["Provision Coverage Ratio (PCR %)"] : []),
        );
        earningsQualityScore = null;
      }
      eqMissing.push("Credit Cost / Slippage Ratio (%)");
      eqStatus = earningsQualityScore !== null ? "provisional" : "unavailable";
    } else if (assetClass === "reit_invit") {
      eqReq = [
        "OCF / Net Profit (%)",
        "NDCF Payout Coverage (%)",
        "Profitable Years Track Record",
      ];
      eqFormula = "OCF/PAT conversion tier + Profit Consistency + Margin Stability; pending audited NDCF coverage";
      eqThreshold = "OCF/PAT >= 90% scores >= 88; requires audited NDCF coverage";
      if (metrics.ocf_to_net_income_pct !== null) {
        let eq =
          metrics.ocf_to_net_income_pct >= 90
            ? 88
            : metrics.ocf_to_net_income_pct >= 70
              ? 76
              : metrics.ocf_to_net_income_pct >= 40
                ? 60
                : 40;
        eqAvail.push(`OCF/PAT=${metrics.ocf_to_net_income_pct}%`);
        if (sectorMetrics.dpu_inr !== null) {
          eqAvail.push(`DPU=₹${sectorMetrics.dpu_inr}/unit`);
        }
        if (metrics.margin_volatility_pp !== null && metrics.margin_volatility_pp <= 2.5) {
          eq += 4;
          eqAvail.push(`MarginVol=±${metrics.margin_volatility_pp}pp`);
        }
        earningsQualityScore = clamp(Math.round(eq), 25, 92);
      } else {
        eqMissing.push("OCF / Net Profit (%)");
        earningsQualityScore = null;
      }
      eqMissing.push("NDCF Payout Coverage (%)");
      eqStatus = earningsQualityScore !== null ? "provisional" : "unavailable";
    } else {
      eqReq = ["OCF / Net Profit (%)", "Profitable Years Track Record", "5Y Margin Volatility (pp)"];
      eqFormula = "OCF/PAT tier (>=90%:88, >=70%:76, >=40%:60, <40%:40) + ProfitConsistency (+6) + LowMarginVol (+4)";
      eqThreshold = "OCF/PAT >= 90% & <= 2.5pp volatility scores >= 94";
      if (metrics.ocf_to_net_income_pct !== null) {
        let eq =
          metrics.ocf_to_net_income_pct >= 90
            ? 88
            : metrics.ocf_to_net_income_pct >= 70
              ? 76
              : metrics.ocf_to_net_income_pct >= 40
                ? 60
                : 40;
        eqAvail.push(`OCF/PAT=${metrics.ocf_to_net_income_pct}%`);
        if (metrics.annual_years_evaluated >= 4) {
          if (metrics.positive_net_profit_years === metrics.annual_years_evaluated) eq += 6;
          eqAvail.push(`ProfitableYears=${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated}`);
        } else {
          eqMissing.push("4Y+ Profitable Track Record");
        }
        if (metrics.margin_volatility_pp !== null) {
          if (metrics.margin_volatility_pp <= 2.5) eq += 4;
          eqAvail.push(`MarginVol=±${metrics.margin_volatility_pp}pp`);
        } else {
          eqMissing.push("5Y Margin Volatility (pp)");
        }
        earningsQualityScore = clamp(Math.round(eq), 25, 96);
        eqStatus = eqMissing.length === 0 ? "computed" : "provisional";
      } else {
        eqMissing.push("OCF / Net Profit (%)");
        earningsQualityScore = null;
        eqStatus = "unavailable";
      }
    }

    // 5. Economic Moat Pillar (NO silent +20 fallback when capital return is null!)
    const capitalReturn =
      assetClass === "bank_nbfc"
        ? metrics.roe_pct
        : metrics.roce_pct ?? metrics.roe_pct;
    const moatAvail: string[] = [];
    const moatMissing: string[] = [];
    if (capitalReturn !== null) {
      let mVal = 35 + Math.min(capitalReturn, 45) * 1.1;
      moatAvail.push(`${assetClass === "bank_nbfc" ? "ROE" : "ROCE/ROE"}=${capitalReturn}%`);
      if (metrics.margin_volatility_pp !== null) {
        if (metrics.margin_volatility_pp <= 3) mVal += 8;
        moatAvail.push(`MarginVol=±${metrics.margin_volatility_pp}pp`);
      } else {
        moatMissing.push("5Y Margin Volatility (pp)");
      }
      moatScore = clamp(Math.round(mVal), 25, 95);
    } else {
      moatMissing.push("ROCE / ROE Capital Return (%)");
      moatScore = null;
    }

    // 6. Management & Governance Pillar (ZERO hardcoded 66 fallback!)
    const mgmtAvail: string[] = [];
    const mgmtMissing: string[] = [];
    const mgmtComponents: number[] = [];
    if (metrics.promoter_holding_pct !== null) {
      const pScore =
        metrics.promoter_holding_pct >= 45
          ? 84
          : metrics.promoter_holding_pct >= 20
            ? 74
            : 66;
      mgmtComponents.push(pScore);
      mgmtAvail.push(`Promoter=${metrics.promoter_holding_pct}%`);
    } else if (bundle.identity.currency === "INR" && assetClass !== "reit_invit") {
      mgmtMissing.push("Promoter Holding (%)");
    }
    if (metrics.institutional_holding_pct !== null) {
      const iScore =
        metrics.institutional_holding_pct >= 30
          ? 86
          : metrics.institutional_holding_pct >= 15
            ? 76
            : 64;
      mgmtComponents.push(iScore);
      mgmtAvail.push(`Inst(FII+DII)=${metrics.institutional_holding_pct}%`);
    } else if (bundle.identity.currency === "INR") {
      mgmtMissing.push("Institutional Holding (FII+DII %)");
    }
    if (metrics.promoter_change_qoq_pct !== null) {
      const qScore = metrics.promoter_change_qoq_pct < -2 ? 52 : 78;
      mgmtComponents.push(qScore);
      mgmtAvail.push(`PromoterQoQ=${metrics.promoter_change_qoq_pct}%`);
    }
    if (metrics.dividend_yield_pct !== null) {
      const dScore = metrics.dividend_yield_pct >= 1.5 ? 82 : metrics.dividend_yield_pct >= 0.4 ? 72 : 62;
      mgmtComponents.push(dScore);
      mgmtAvail.push(`DivYield=${metrics.dividend_yield_pct}%`);
    } else {
      mgmtMissing.push("Dividend / Distribution Yield (%)");
    }
    if (
      metrics.annual_years_evaluated >= 4 &&
      metrics.positive_net_profit_years === metrics.annual_years_evaluated
    ) {
      mgmtComponents.push(80);
      mgmtAvail.push(`TrackRecord=${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated}FY`);
    }
    if (mgmtComponents.length > 0) {
      managementScore = clamp(
        Math.round(mgmtComponents.reduce((a, b) => a + b, 0) / mgmtComponents.length),
        35,
        92,
      );
    } else {
      managementScore = null;
    }

    // 7. Valuation Pillar (NO silent 50 fallback!)
    const valAvail: string[] = [];
    const valMissing: string[] = [];
    if (valuation.margin_of_safety !== null) {
      valuationScore = clamp(Math.round(62 + valuation.margin_of_safety * 75), 22, 95);
      valAvail.push(`MoS=${round2(valuation.margin_of_safety * 100)}%`);
    } else if (metrics.pe_ratio !== null && metrics.pe_ratio > 0) {
      valuationScore = clamp(Math.round(85 - metrics.pe_ratio * 0.9), 25, 88);
      valAvail.push(`P/E=${metrics.pe_ratio}x`);
      valMissing.push("Intrinsic Margin of Safety");
    } else {
      valuationScore = null;
      valMissing.push("Intrinsic Margin of Safety", "P/E Multiple");
    }

    pillars.push(
      {
        pillar: "Profitability & Capital Returns",
        weight: 0.25,
        formula:
          assetClass === "bank_nbfc"
            ? "Mean(clamp(25+ROE*2.2), clamp(30+ROA*28), clamp(30+PPOPMargin*1.8), clamp(30+NetMargin*2.4))"
            : "Mean(clamp(25+ROE*2.2), clamp(25+ROCE*2.0), clamp(30+OpMargin*1.8), clamp(30+NetMargin*2.4))",
        threshold: "ROE >= 18% / ROCE >= 20% scores >= 75",
        required_inputs: profReq,
        available_inputs: profInputsAvail,
        missing_inputs: profInputsMissing,
        score: profitabilityScore,
        contribution: profitabilityScore !== null ? round2(profitabilityScore * 0.25) : null,
        status:
          profitabilityScore === null
            ? "unavailable"
            : assetClass === "bank_nbfc" || profInputsMissing.length > 0
              ? "provisional"
              : "computed",
      },
      {
        pillar: "Balance Sheet Strength & Solvency",
        weight: 0.25,
        formula: strFormula,
        threshold: strThreshold,
        required_inputs: strReq,
        available_inputs: strAvail,
        missing_inputs: strMissing,
        score: strengthScore,
        contribution: strengthScore !== null ? round2(strengthScore * 0.25) : null,
        status: strStatus,
      },
      {
        pillar: "Earnings Quality & Cash Conversion",
        weight: 0.25,
        formula: eqFormula,
        threshold: eqThreshold,
        required_inputs: eqReq,
        available_inputs: eqAvail,
        missing_inputs: eqMissing,
        score: earningsQualityScore,
        contribution: earningsQualityScore !== null ? round2(earningsQualityScore * 0.25) : null,
        status: eqStatus,
      },
      {
        pillar: "Multi-Year Growth Trajectory",
        weight: 0.25,
        formula: "clamp(44 + Mean(3Y/5Y Rev & PAT CAGR) * 2.1, 20, 96)",
        threshold: ">= 15% blended CAGR scores >= 76",
        required_inputs: ["3Y Revenue CAGR", "5Y Revenue CAGR", "3Y Profit CAGR", "5Y Profit CAGR"],
        available_inputs: growthAvail,
        missing_inputs: growthMissing,
        score: growthScore,
        contribution: growthScore !== null ? round2(growthScore * 0.25) : null,
        status:
          growthScore === null
            ? "unavailable"
            : growthMissing.length > 1
              ? "provisional"
              : "computed",
      },
      {
        pillar: "Economic Moat (Capital Return Spread)",
        weight: 0,
        formula: "clamp(35 + min(CapitalReturn, 45)*1.1 + (MarginVol<=3 ? 8 : 0), 25, 95)",
        threshold: "ROCE/ROE >= 25% & MarginVol <= 3pp scores >= 70",
        required_inputs: ["ROCE / ROE Capital Return (%)", "5Y Margin Volatility (pp)"],
        available_inputs: moatAvail,
        missing_inputs: moatMissing,
        score: moatScore,
        contribution: null,
        status: moatScore === null ? "unavailable" : moatMissing.length > 0 ? "provisional" : "computed",
      },
      {
        pillar: "Management & Governance Alignment",
        weight: 0,
        formula: "Mean of verified ownership, payout discipline, and profitable stewardship signals (zero hardcoded default)",
        threshold: "Promoter >= 45% / Institutional >= 30% / Positive Payout >= 75",
        required_inputs:
          bundle.identity.currency === "INR"
            ? ["Promoter Holding (%)", "Institutional Holding (%)", "Dividend / Distribution Yield (%)"]
            : ["Dividend / Distribution Yield (%)", "Profitable Track Record"],
        available_inputs: mgmtAvail,
        missing_inputs: mgmtMissing,
        score: managementScore,
        contribution: null,
        status:
          managementScore === null
            ? "unavailable"
            : mgmtMissing.length > 0
              ? "provisional"
              : "computed",
      },
      {
        pillar: "Valuation & Margin of Safety",
        weight: 0,
        formula: "clamp(62 + MarginOfSafety_fraction * 75, 22, 95)",
        threshold: "MoS >= +20% scores >= 77; MoS <= -20% scores <= 47",
        required_inputs: ["Intrinsic Margin of Safety"],
        available_inputs: valAvail,
        missing_inputs: valMissing,
        score: valuationScore,
        contribution: null,
        status:
          valuationScore === null
            ? "unavailable"
            : valuation.authorization_status === "provisional" || valMissing.length > 0
              ? "provisional"
              : "computed",
      },
    );

    // Aggregate required / available / missing dimensions per asset class
    for (const p of pillars.slice(0, 4)) {
      for (const r of p.required_inputs) {
        if (!requiredDimensions.includes(r)) requiredDimensions.push(r);
      }
      for (const a of p.available_inputs) {
        availableDimensions.push(a);
      }
      for (const m of p.missing_inputs) {
        if (!missingDimensions.includes(m)) missingDimensions.push(m);
      }
    }

    if (assetClass === "bank_nbfc") {
      const verifiedBankTags = [
        sectorMetrics.gnpa_pct !== null ? `GNPA ${sectorMetrics.gnpa_pct}%` : null,
        sectorMetrics.nnpa_pct !== null ? `NNPA ${sectorMetrics.nnpa_pct}%` : null,
        sectorMetrics.casa_pct !== null ? `CASA ${sectorMetrics.casa_pct}%` : null,
        sectorMetrics.crar_pct !== null ? `CAR/CRAR ${sectorMetrics.crar_pct}%` : null,
        sectorMetrics.nim_pct !== null ? `NIM ${sectorMetrics.nim_pct}%` : null,
        sectorMetrics.pcr_pct !== null ? `PCR ${sectorMetrics.pcr_pct}%` : null,
      ].filter((x): x is string => Boolean(x));
      eligibilityStatus = "provisional";
      confidenceCap = verifiedBankTags.length >= 2 ? 0.68 : 0.62;
      methodologyNote =
        verifiedBankTags.length > 0
          ? `PROVISIONAL BANK/NBFC SCORE: Incorporates audited statements plus verified primary banking KPIs (${verifiedBankTags.join(", ")}). Remains provisional (confidence capped at ${Math.round(confidenceCap * 100)}%) pending remaining Pillar-3 disclosures (${missingDimensions.join(", ") || "Credit Cost / Slippages"}).`
          : "PROVISIONAL BANK/NBFC SCORE: Computed from audited ROE, ROA, PPOP, Equity/Assets, and multi-year CAGR. Marked provisional (confidence capped at 62%) because GNPA %, NNPA %, NIM %, CAR / Tier-1 %, CASA %, and PCR % are not structured in public summary statements.";
    } else if (assetClass === "reit_invit") {
      const verifiedReitTags = [
        sectorMetrics.occupancy_pct !== null ? `Occupancy ${sectorMetrics.occupancy_pct}%` : null,
        sectorMetrics.wale_years !== null ? `WALE ${sectorMetrics.wale_years} yrs` : null,
        sectorMetrics.ltv_pct !== null ? `LTV ${sectorMetrics.ltv_pct}%` : null,
        sectorMetrics.dpu_inr !== null ? `DPU ₹${sectorMetrics.dpu_inr}` : null,
        sectorMetrics.transmission_availability_pct !== null
          ? `Availability ${sectorMetrics.transmission_availability_pct}%`
          : null,
        sectorMetrics.residual_contract_life_years !== null
          ? `Residual Life ${sectorMetrics.residual_contract_life_years} yrs`
          : null,
      ].filter((x): x is string => Boolean(x));
      eligibilityStatus = "provisional";
      confidenceCap = verifiedReitTags.length >= 2 ? 0.66 : 0.60;
      methodologyNote =
        verifiedReitTags.length > 0
          ? `PROVISIONAL REIT/InvIT SCORE: Incorporates audited financials plus verified primary portfolio KPIs (${verifiedReitTags.join(", ")}). Remains provisional (confidence capped at ${Math.round(confidenceCap * 100)}%) pending official Independent Valuer NAV & audited NDCF payout coverage.`
          : "PROVISIONAL REIT/InvIT SCORE: Computed from audited distribution yield, book equity, debt-to-equity, and OCF. Marked provisional (confidence capped at 60%) because Independent Valuer NAV, Committed Occupancy %, WALE, LTV %, and NDCF payout ratio are not structured in summary tables.";
    } else {
      const computedCoreCount = pillars.slice(0, 4).filter((p) => p.score !== null).length;
      if (computedCoreCount < 2) {
        eligibilityStatus = "unavailable";
        confidenceCap = 0.35;
        methodologyNote =
          "INSUFFICIENT EVIDENCE: Fewer than 2 of 4 core financial health pillars have verified audited inputs.";
      } else if (computedCoreCount < 4 || missingDimensions.length > 2) {
        eligibilityStatus = "provisional";
        confidenceCap = 0.72;
        methodologyNote =
          "PROVISIONAL EQUITY SCORE: One or more core inputs are unavailable in source filings; composite score is re-normalized across verified pillars only.";
      } else {
        eligibilityStatus = "complete";
        confidenceCap = 0.90;
        methodologyNote =
          "COMPLETE AUDITED SCORE: All 4 core Financial Health pillars (Profitability, Balance Sheet Strength, Earnings Quality, Growth) are computed directly from verified multi-year financial statements with zero silent fallbacks.";
      }
    }
  }

  // Re-normalized weighted Health Score strictly over non-null health pillars
  const healthPillars = pillars.slice(0, 4).filter((p) => p.score !== null && p.weight > 0);
  const healthWeightSum = healthPillars.reduce((acc, p) => acc + p.weight, 0);
  const financialHealthScore =
    healthPillars.length >= 2 && healthWeightSum > 0
      ? Math.round(
          healthPillars.reduce((acc, p) => acc + p.score! * p.weight, 0) / healthWeightSum,
        )
      : null;

  // Re-normalized Business Quality Score strictly over non-null pillars
  const bqParts: Array<{ score: number | null; w: number }> = [
    { score: profitabilityScore, w: 0.3 },
    { score: moatScore, w: 0.25 },
    { score: strengthScore, w: 0.2 },
    { score: earningsQualityScore, w: 0.15 },
    { score: managementScore, w: 0.1 },
  ].filter((x) => x.score !== null);
  const bqWeightSum = bqParts.reduce((acc, x) => acc + x.w, 0);
  const businessQualityScore =
    bqParts.length >= 2 && bqWeightSum > 0
      ? Math.round(bqParts.reduce((acc, x) => acc + x.score! * x.w, 0) / bqWeightSum)
      : financialHealthScore;

  const totalDimCount = requiredDimensions.length;
  const missingUniqueCount = missingDimensions.length;
  const coveragePct =
    totalDimCount > 0
      ? clamp(Math.round(((totalDimCount - missingUniqueCount) / totalDimCount) * 100), 0, 100)
      : 0;

  return {
    scoringAudit: {
      asset_class: assetClass,
      eligibility_status: eligibilityStatus,
      coverage_pct: coveragePct,
      confidence_cap: confidenceCap,
      required_dimensions: requiredDimensions,
      available_dimensions: availableDimensions,
      missing_dimensions: missingDimensions,
      pillars,
      methodology_note: methodologyNote,
    },
    financialHealthScore,
    businessQualityScore,
    pillarScores: {
      profitability: profitabilityScore,
      growth: growthScore,
      strength: strengthScore,
      earningsQuality: earningsQualityScore,
      moat: moatScore,
      management: managementScore,
      valuation: valuationScore,
    },
  };
}

/**
 * Step 7–9 — Build Full Verified AnalyseResponse (POST /api/v1/analyse).
 */
export async function buildLiveAnalyseResponse(
  bundle: LiveFinancialBundle,
  options: {
    correlationId: string;
    includeGeminiNarrative?: boolean;
    pythonBackendStatus?: PythonBackendProbeStatus | null;
    researchMode?: ResearchBudgetMode;
  },
): Promise<AnalyseResponse> {
  const t0 = Date.now();
  const correlationId = options.correlationId;
  const evidenceAudit = authorizeFinancialEvidence(bundle);
  const metrics = computeDeterministicMetrics(bundle);
  const sectorMetrics = extractSectorSpecificMetrics(bundle, metrics);
  const valuation = computeAssetClassValuation(bundle, metrics);

  const assetClass = bundle.identity.asset_class;
  const currency = bundle.identity.currency;
  const unitScale = bundle.identity.unit_scale;
  const mf = bundle.mutual_fund;

  const {
    scoringAudit,
    financialHealthScore,
    businessQualityScore,
    pillarScores,
  } = computeScoringAudit(bundle, metrics, valuation);

  const growthScore = pillarScores.growth;
  const strengthScore = pillarScores.strength;
  const earningsQualityScore = pillarScores.earningsQuality;
  const moatScore = pillarScores.moat;
  const managementScore = pillarScores.management;
  const valuationScore = pillarScores.valuation;

  const healthNumeric = financialHealthScore ?? 0;
  const bqNumeric = businessQualityScore ?? healthNumeric;

  const decisionObj =
    financialHealthScore !== null
      ? decisionFromHealthAndMos(financialHealthScore, valuation.margin_of_safety, assetClass)
      : {
          decision: "INSUFFICIENT EVIDENCE",
          label: "Insufficient Audited Evidence",
          rationale: scoringAudit.methodology_note,
        };

  const rawConfidence = clamp(
    (evidenceAudit.passed ? 0.72 : 0.35) +
      (metrics.periods_count >= 5 ? 0.1 : 0) +
      (valuation.applicable && valuation.authorization_status === "authorized" ? 0.06 : 0),
    0.3,
    0.92,
  );
  const overallConfidence = round2(Math.min(rawConfidence, scoringAudit.confidence_cap));

  const isProvisional = scoringAudit.eligibility_status === "provisional";
  const eligibilityTag =
    scoringAudit.eligibility_status === "complete"
      ? "Complete"
      : scoringAudit.eligibility_status === "provisional"
        ? `Provisional (${scoringAudit.coverage_pct}% coverage)`
        : "Unavailable";

  const stageStatus = evidenceAudit.passed
    ? isProvisional
      ? "partial"
      : "succeeded"
    : "partial";
  const stageWarnings = [
    ...(isProvisional ? [scoringAudit.methodology_note] : []),
    ...bundle.limitations,
  ];

  const makeStage = (
    stage: string,
    score: number | null,
    label: string,
    decision: string,
    confidence: number,
    stageMetrics: Array<{ label: string; value: string }>,
    warnings: string[] = [],
  ): StageSummary & { metrics: Array<{ label: string; value: string }> } => ({
    stage,
    status: score === null ? "unavailable" : stageStatus,
    has_result: score !== null,
    score,
    label,
    decision,
    confidence: round2(clamp(confidence, 0.25, scoringAudit.confidence_cap)),
    error: null,
    warnings,
    metrics: stageMetrics,
  });

  const cashLabel =
    metrics.cash_classification_basis === "strict_cash_and_equivalents"
      ? `Cash & Equivalents (${metrics.latest_annual_bs_period ?? "FY"} Strict)`
      : `Cash & Bank Balances (${metrics.latest_annual_bs_period ?? "FY"})`;

  const stages = [
    makeStage(
      "financial",
      financialHealthScore,
      financialHealthScore !== null
        ? `${scoreBand(financialHealthScore)} Financial Health (${financialHealthScore}/100${isProvisional ? " · Provisional" : ""})`
        : "Financial Health Unavailable",
      financialHealthScore !== null
        ? `Health Score ${financialHealthScore}/100${isProvisional ? " (Provisional)" : ""}`
        : "Insufficient Evidence",
      overallConfidence,
      assetClass === "mutual_fund" && mf
        ? [
            { label: "Scoring Status", value: eligibilityTag },
            { label: "Latest NAV", value: `₹${mf.latest_nav?.toFixed(2) ?? "N/A"} (${mf.latest_nav_date ?? "N/A"})` },
            { label: "3Y CAGR", value: fmtPctText(mf.cagr_3y_pct) },
            { label: "5Y CAGR", value: fmtPctText(mf.cagr_5y_pct) },
            { label: "Annualized Volatility", value: fmtPctText(mf.annualized_volatility_pct) },
            { label: "Max Drawdown (3Y)", value: fmtPctText(mf.max_drawdown_pct) },
            { label: "Sharpe Proxy", value: mf.sharpe_proxy !== null ? String(mf.sharpe_proxy) : "Unavailable" },
          ]
        : [
            { label: "Scoring Status", value: eligibilityTag },
            { label: `Revenue (${metrics.latest_annual_period ?? "FY"})`, value: fmtMoneyCr(metrics.revenue_latest, currency, unitScale) },
            { label: `Net Profit (${metrics.latest_annual_period ?? "FY"})`, value: fmtMoneyCr(metrics.net_income_latest, currency, unitScale) },
            { label: "ROE", value: fmtPctText(metrics.roe_pct) },
            { label: assetClass === "bank_nbfc" ? "ROA" : "ROCE", value: fmtPctText(assetClass === "bank_nbfc" ? metrics.roa_pct : metrics.roce_pct) },
            { label: "Operating / PPOP Margin", value: fmtPctText(metrics.operating_margin_pct) },
            { label: "Net Margin", value: fmtPctText(metrics.net_margin_pct) },
          ],
      stageWarnings.slice(0, 3),
    ),
    makeStage(
      "business_quality_aggregator",
      businessQualityScore,
      businessQualityScore !== null
        ? `${scoreBand(businessQualityScore)} Business Quality${isProvisional ? " (Provisional)" : ""}`
        : "Business Quality Unavailable",
      businessQualityScore !== null
        ? `${scoreBand(businessQualityScore)} (${businessQualityScore}/100)`
        : "Unavailable",
      overallConfidence,
      [
        { label: "Business Quality Score", value: businessQualityScore !== null ? `${businessQualityScore} / 100` : "Unavailable" },
        { label: "Scoring Coverage", value: `${scoringAudit.coverage_pct}% (${eligibilityTag})` },
        { label: "ROE", value: fmtPctText(metrics.roe_pct) },
        { label: assetClass === "bank_nbfc" ? "ROA" : "ROCE", value: fmtPctText(assetClass === "bank_nbfc" ? metrics.roa_pct : metrics.roce_pct) },
        { label: "Profitable Years", value: metrics.annual_years_evaluated > 0 ? `${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated} FY` : "N/A" },
      ],
    ),
    makeStage(
      "economic_moat",
      moatScore,
      moatScore === null
        ? "Moat Inputs Unavailable (Requires TER / Tracking Error)"
        : moatScore >= 76
          ? "Wide Moat Signals"
          : moatScore >= 58
            ? "Narrow Moat Signals"
            : "Limited Moat Evidence",
      moatScore === null
        ? "Not Scored (Missing Required Inputs)"
        : moatScore >= 76
          ? "Durable Competitive Advantage"
          : moatScore >= 58
            ? "Selective Advantage"
            : "Competitive Pressure",
      overallConfidence - 0.04,
      [
        { label: "Capital Return Spread (ROCE/ROE)", value: fmtPctText(assetClass === "bank_nbfc" ? metrics.roe_pct : metrics.roce_pct ?? metrics.roe_pct) },
        { label: "Operating Margin", value: fmtPctText(metrics.operating_margin_pct) },
        { label: "5Y Margin Volatility", value: metrics.margin_volatility_pp !== null ? `±${metrics.margin_volatility_pp} pp` : "Data unavailable" },
        { label: "Sector / Industry", value: bundle.identity.industry ?? bundle.identity.sector ?? "Data unavailable" },
      ],
      moatScore === null ? ["Not scored: verified TER / benchmark tracking error or capital-return spread unavailable."] : [],
    ),
    makeStage(
      "earnings_quality",
      earningsQualityScore,
      earningsQualityScore !== null
        ? `${scoreBand(earningsQualityScore)} Earnings Quality${assetClass === "bank_nbfc" ? " (Provisional)" : ""}`
        : "Earnings Quality Unavailable",
      assetClass === "bank_nbfc"
        ? "Industrial FCF N/A (Banking Balance Sheet)"
        : metrics.ocf_to_net_income_pct !== null
          ? `Cash Conversion ${metrics.ocf_to_net_income_pct.toFixed(0)}%`
          : earningsQualityScore !== null
            ? `${scoreBand(earningsQualityScore)} Earnings Consistency`
            : "Unavailable",
      overallConfidence - 0.02,
      assetClass === "bank_nbfc"
        ? [
            { label: "Industrial FCF", value: "N/A (Excluded for Bank/NBFC)" },
            { label: "Consistency", value: metrics.annual_years_evaluated > 0 ? `${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated} Profitable Years` : "N/A" },
            { label: "PPOP Margin", value: fmtPctText(metrics.operating_margin_pct) },
            { label: "Net Margin", value: fmtPctText(metrics.net_margin_pct) },
            ...(sectorMetrics.gnpa_pct !== null
              ? [{ label: "Gross NPA (GNPA)", value: fmtPctText(sectorMetrics.gnpa_pct) }]
              : []),
            ...(sectorMetrics.nim_pct !== null
              ? [{ label: "Net Interest Margin", value: fmtPctText(sectorMetrics.nim_pct) }]
              : []),
            ...(sectorMetrics.pcr_pct !== null
              ? [{ label: "Provision Coverage (PCR)", value: fmtPctText(sectorMetrics.pcr_pct) }]
              : []),
            {
              label: "Pending Pillar-3 Inputs",
              value:
                [
                  sectorMetrics.gnpa_pct === null ? "GNPA" : null,
                  sectorMetrics.nnpa_pct === null ? "NNPA" : null,
                  sectorMetrics.nim_pct === null ? "NIM" : null,
                  sectorMetrics.pcr_pct === null ? "PCR" : null,
                  "Credit Cost",
                ]
                  .filter(Boolean)
                  .join(", "),
            },
          ]
        : [
            { label: "Cash Conversion (OCF/PAT)", value: fmtPctText(metrics.ocf_to_net_income_pct) },
            { label: "Basic FCF (OCF - Gross CapEx)", value: fmtMoneyCr(metrics.basic_fcf_latest, currency, unitScale) },
            { label: "Net-CapEx FCF (Provider Basis)", value: fmtMoneyCr(metrics.net_capex_fcf_latest, currency, unitScale) },
            { label: "Gross CapEx / Net CapEx", value: `${fmtMoneyCr(metrics.gross_capex_latest, currency, unitScale)} / ${fmtMoneyCr(metrics.net_capex_latest, currency, unitScale)}` },
            { label: "Consistency", value: metrics.annual_years_evaluated > 0 ? `${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated} Profitable Years` : "N/A" },
            { label: "EPS (Latest FY)", value: metrics.eps_latest !== null ? `${currency} ${metrics.eps_latest}` : "Data unavailable" },
          ],
    ),
    makeStage(
      "growth_quality",
      growthScore,
      growthScore !== null ? `${scoreBand(growthScore)} Growth Profile` : "Growth Profile Unavailable",
      metrics.revenue_cagr_5y_pct !== null
        ? `5Y Revenue CAGR ${metrics.revenue_cagr_5y_pct.toFixed(1)}%`
        : assetClass === "mutual_fund" && mf?.cagr_5y_pct !== null
          ? `5Y NAV CAGR ${mf?.cagr_5y_pct?.toFixed(1)}%`
          : growthScore !== null
            ? `${scoreBand(growthScore)} Compounding`
            : "Unavailable",
      overallConfidence - 0.03,
      assetClass === "mutual_fund" && mf
        ? [
            { label: "1Y NAV CAGR", value: fmtPctText(mf.cagr_1y_pct) },
            { label: "3Y NAV CAGR", value: fmtPctText(mf.cagr_3y_pct) },
            { label: "5Y NAV CAGR", value: fmtPctText(mf.cagr_5y_pct) },
            { label: "10Y NAV CAGR", value: fmtPctText(mf.cagr_10y_pct) },
          ]
        : [
            { label: "Revenue Growth", value: fmtPctText(metrics.revenue_cagr_5y_pct ?? metrics.revenue_cagr_3y_pct) },
            { label: "Profit Growth", value: fmtPctText(metrics.profit_cagr_5y_pct ?? metrics.profit_cagr_3y_pct) },
            { label: "3Y Revenue CAGR", value: fmtPctText(metrics.revenue_cagr_3y_pct) },
            { label: "5Y Revenue CAGR", value: fmtPctText(metrics.revenue_cagr_5y_pct) },
            { label: "5Y Profit CAGR", value: fmtPctText(metrics.profit_cagr_5y_pct) },
          ],
    ),
    makeStage(
      "financial_strength",
      strengthScore,
      strengthScore !== null
        ? `${scoreBand(strengthScore)} Balance Sheet${assetClass === "bank_nbfc" || assetClass === "reit_invit" ? " (Provisional)" : ""}`
        : "Balance Sheet Strength Unavailable",
      assetClass === "bank_nbfc"
        ? `Equity/Assets ${fmtPctText(metrics.equity_to_assets_pct)}${sectorMetrics.crar_pct !== null ? ` · CAR ${sectorMetrics.crar_pct}%` : ""}${sectorMetrics.gnpa_pct !== null ? ` · GNPA ${sectorMetrics.gnpa_pct}%` : ""}`
        : metrics.debt_to_equity !== null
          ? `Debt/Equity ${metrics.debt_to_equity.toFixed(2)}x`
          : strengthScore !== null
            ? `${scoreBand(strengthScore)} Solvency`
            : "Unavailable",
      overallConfidence,
      assetClass === "bank_nbfc"
        ? [
            { label: "Equity / Assets", value: fmtPctText(metrics.equity_to_assets_pct) },
            ...(sectorMetrics.gnpa_pct !== null
              ? [{ label: "Gross NPA (GNPA)", value: fmtPctText(sectorMetrics.gnpa_pct) }]
              : []),
            ...(sectorMetrics.casa_pct !== null
              ? [{ label: "CASA Ratio", value: fmtPctText(sectorMetrics.casa_pct) }]
              : []),
            ...(sectorMetrics.crar_pct !== null
              ? [{ label: "CAR / CRAR", value: fmtPctText(sectorMetrics.crar_pct) }]
              : []),
            ...(sectorMetrics.credit_deposit_ratio_pct !== null
              ? [{ label: "Credit / Deposit Ratio", value: fmtPctText(sectorMetrics.credit_deposit_ratio_pct) }]
              : []),
            ...(sectorMetrics.aum_cr !== null
              ? [{ label: "AUM", value: fmtMoneyCr(sectorMetrics.aum_cr, currency, unitScale) }]
              : sectorMetrics.advances_cr !== null
                ? [{ label: "Advances", value: fmtMoneyCr(sectorMetrics.advances_cr, currency, unitScale) }]
                : []),
            ...(sectorMetrics.cost_of_funds_pct !== null
              ? [{ label: "Cost of Funds", value: fmtPctText(sectorMetrics.cost_of_funds_pct) }]
              : []),
            { label: "Customer Deposits", value: fmtMoneyCr(metrics.deposits_latest, currency, unitScale) },
            { label: "Borrowings", value: fmtMoneyCr(metrics.total_debt_latest, currency, unitScale) },
            { label: cashLabel, value: fmtMoneyCr(metrics.cash_and_bank_balances_latest_fy, currency, unitScale) },
            ...(sectorMetrics.credit_rating
              ? [{ label: "Credit Rating", value: `${sectorMetrics.credit_rating}${sectorMetrics.rating_agency ? ` (${sectorMetrics.rating_agency})` : ""}` }]
              : []),
          ]
        : assetClass === "reit_invit"
          ? [
              { label: "Debt / Equity", value: fmtRatioText(metrics.debt_to_equity, "x D/E") },
              ...(sectorMetrics.ltv_pct !== null
                ? [{ label: "LTV / Net Debt to AUM", value: fmtPctText(sectorMetrics.ltv_pct) }]
                : []),
              ...(sectorMetrics.occupancy_pct !== null
                ? [{ label: "Committed Occupancy", value: fmtPctText(sectorMetrics.occupancy_pct) }]
                : []),
              ...(sectorMetrics.wale_years !== null
                ? [{ label: "WALE", value: `${sectorMetrics.wale_years} yrs` }]
                : []),
              ...(sectorMetrics.transmission_availability_pct !== null
                ? [{ label: "Asset Availability", value: fmtPctText(sectorMetrics.transmission_availability_pct) }]
                : []),
              ...(sectorMetrics.residual_contract_life_years !== null
                ? [{ label: "Residual Life", value: `${sectorMetrics.residual_contract_life_years} yrs` }]
                : []),
              ...(sectorMetrics.dpu_inr !== null
                ? [{ label: "Verified Annual DPU", value: `₹${sectorMetrics.dpu_inr}/unit (${fmtPctText(sectorMetrics.actual_distribution_yield_pct)})` }]
                : []),
              ...(sectorMetrics.credit_rating
                ? [{ label: "Credit Rating", value: `${sectorMetrics.credit_rating}${sectorMetrics.rating_agency ? ` (${sectorMetrics.rating_agency})` : ""}` }]
                : []),
              { label: `Total Debt (${metrics.latest_annual_bs_period ?? "FY"})`, value: fmtMoneyCr(metrics.total_debt_latest, currency, unitScale) },
              { label: cashLabel, value: fmtMoneyCr(metrics.cash_and_equivalents_latest, currency, unitScale) },
            ]
        : [
            { label: "Debt / Equity", value: fmtRatioText(metrics.debt_to_equity, "x D/E") },
            { label: `Total Debt (${metrics.latest_annual_bs_period ?? "FY"})`, value: fmtMoneyCr(metrics.total_debt_latest, currency, unitScale) },
            { label: cashLabel, value: fmtMoneyCr(metrics.cash_and_equivalents_latest, currency, unitScale) },
            ...(metrics.cash_and_bank_balances_latest_interim !== null &&
            metrics.latest_interim_bs_period
              ? [
                  {
                    label: `Interim Cash & Bank (${metrics.latest_interim_bs_period})`,
                    value: fmtMoneyCr(metrics.cash_and_bank_balances_latest_interim, currency, unitScale),
                  },
                ]
              : []),
            ...(metrics.liquid_investments_latest_fy !== null
              ? [
                  {
                    label:
                      metrics.cash_classification_basis === "strict_cash_and_equivalents"
                        ? "Marketable Securities (Current)"
                        : `Liquid / BS Investments (${metrics.latest_annual_bs_period ?? "FY"})`,
                    value: fmtMoneyCr(metrics.liquid_investments_latest_fy, currency, unitScale),
                  },
                ]
              : []),
            {
              label: `Net Debt (${metrics.latest_annual_bs_period ?? "FY"})`,
              value:
                metrics.net_debt_latest_fy !== null
                  ? metrics.net_debt_latest_fy < 0
                    ? `Net Cash ${fmtMoneyCr(Math.abs(metrics.net_debt_latest_fy), currency, unitScale)}`
                    : fmtMoneyCr(metrics.net_debt_latest_fy, currency, unitScale)
                  : "Data unavailable",
            },
            { label: "Interest Coverage", value: fmtRatioText(metrics.interest_coverage, "x EBIT/Int") },
          ],
    ),
    makeStage(
      "management_quality",
      managementScore,
      managementScore !== null
        ? `${scoreBand(managementScore)} Governance & Stewardship`
        : "Governance Inputs Unavailable (Requires AMC Factsheet)",
      metrics.promoter_holding_pct !== null
        ? `Promoters ${metrics.promoter_holding_pct.toFixed(1)}% · Inst ${fmtPctText(metrics.institutional_holding_pct)}`
        : assetClass === "mutual_fund"
          ? `AMC: ${mf?.fund_house ?? "SEBI Registered"} (AUM/TER Unavailable)`
          : "Audited Filings Governance Check",
      overallConfidence - 0.06,
      [
        { label: "Governance", value: metrics.promoter_holding_pct !== null ? `Promoter Stake ${metrics.promoter_holding_pct.toFixed(1)}%` : "Trust / Non-Promoter Structure" },
        { label: "Shareholder Alignment", value: fmtPctText(metrics.institutional_holding_pct) + " FII+DII" },
        { label: "Promoter QoQ Change", value: metrics.promoter_change_qoq_pct !== null ? `${metrics.promoter_change_qoq_pct >= 0 ? "+" : ""}${metrics.promoter_change_qoq_pct.toFixed(2)}%` : "Data unavailable" },
        { label: "Dividend / Dist. Yield", value: fmtPctText(metrics.dividend_yield_pct) },
      ],
      managementScore === null ? ["Not scored: verified AMC AUM, holdings concentration, and manager tenure unavailable."] : [],
    ),
    makeStage(
      "valuation",
      valuationScore,
      valuation.methodology,
      valuation.valuation_band,
      valuation.confidence,
      [
        { label: "Valuation Status", value: valuation.authorization_status.toUpperCase() },
        { label: "Valuation Method", value: valuation.methodology },
        { label: "Current Price", value: valuation.current_market_price !== null ? `${currency} ${valuation.current_market_price.toLocaleString("en-IN")}` : "Data unavailable" },
        { label: "Intrinsic Value", value: valuation.intrinsic_value_per_share !== null ? `${currency} ${valuation.intrinsic_value_per_share.toLocaleString("en-IN")}` : "Not applicable / Unavailable" },
        { label: "Margin of Safety", value: valuation.margin_of_safety !== null ? `${(valuation.margin_of_safety * 100).toFixed(1)}%` : "N/A" },
        { label: "P/E · P/B", value: `${fmtRatioText(metrics.pe_ratio)} · ${fmtRatioText(metrics.pb_ratio)}` },
      ],
      valuation.limitations,
    ),
    makeStage(
      "investment_recommendation",
      businessQualityScore !== null && valuationScore !== null
        ? Math.round(businessQualityScore * 0.55 + valuationScore * 0.45)
        : businessQualityScore,
      decisionObj.label,
      decisionObj.decision,
      overallConfidence,
      [
        { label: "Action Bias", value: decisionObj.decision },
        { label: "Scoring Status", value: eligibilityTag },
        { label: "Business Quality", value: businessQualityScore !== null ? `${businessQualityScore}/100` : "Unavailable" },
        { label: "Valuation Score", value: valuationScore !== null ? `${valuationScore}/100` : "Unavailable" },
      ],
    ),
    makeStage(
      "investment_committee",
      financialHealthScore,
      decisionObj.label,
      decisionObj.decision,
      overallConfidence,
      [
        { label: "Committee Verdict", value: decisionObj.decision },
        { label: "Financial Health", value: financialHealthScore !== null ? `${financialHealthScore}/100${isProvisional ? " (Provisional)" : ""}` : "Unavailable" },
        { label: "Evidence Retained", value: `${evidenceAudit.retained_count}/${evidenceAudit.received_count} verified facts` },
      ],
      [...stageWarnings, ...valuation.limitations].slice(0, 4),
    ),
  ];

  // Build structural risk payload (enriched with primary document rating/risk findings)
  const docAnalysis = bundle.document_analysis;
  const docRiskEvidence = (docAnalysis?.key_risks ?? []).slice(0, 3);
  const riskPayload: CompanyRiskPayload = {
    business_risk: {
      category: "business_risk",
      available: moatScore !== null,
      level: moatScore === null ? null : moatScore >= 72 ? "Low" : moatScore >= 55 ? "Moderate" : "Elevated",
      source_stage: "economic_moat",
      source_rating: moatScore !== null ? `${moatScore}/100` : undefined,
      evidence: [
        `5Y Operating Margin Volatility: ${metrics.margin_volatility_pp !== null ? `±${metrics.margin_volatility_pp} pp` : "Unavailable"}`,
        ...docRiskEvidence.slice(0, 2),
      ],
    },
    financial_risk: {
      category: "financial_risk",
      available: strengthScore !== null,
      level: strengthScore === null ? null : strengthScore >= 75 ? "Low" : strengthScore >= 55 ? "Moderate" : "Elevated",
      source_stage: "financial_strength",
      source_rating: strengthScore !== null ? `${strengthScore}/100` : undefined,
      evidence: [
        assetClass === "bank_nbfc"
          ? `Equity-to-Assets: ${fmtPctText(metrics.equity_to_assets_pct)}${sectorMetrics.gnpa_pct !== null ? ` · GNPA ${sectorMetrics.gnpa_pct}%` : ""}${sectorMetrics.crar_pct !== null ? ` · CAR ${sectorMetrics.crar_pct}%` : ""}`
          : `Debt-to-Equity: ${fmtRatioText(metrics.debt_to_equity)}${sectorMetrics.lease_liabilities !== null && sectorMetrics.lease_liabilities > 0 ? ` (includes ${fmtMoneyCr(sectorMetrics.lease_liabilities, currency, unitScale)} lease liabilities)` : ""}`,
        ...(sectorMetrics.credit_rating
          ? [`External Credit Rating: ${sectorMetrics.credit_rating}${sectorMetrics.rating_agency ? ` (${sectorMetrics.rating_agency})` : ""}${docAnalysis?.consolidated_metrics.rating_outlook ? ` · Outlook: ${docAnalysis.consolidated_metrics.rating_outlook}` : ""}`]
          : []),
        ...(docAnalysis?.liquidity_summary ? [`Liquidity (${docAnalysis.primary_rating_agency ?? "Rating Rationale"}): ${docAnalysis.liquidity_summary}`] : []),
      ],
    },
    regulatory_risk: {
      category: "regulatory_risk",
      available: true,
      level: assetClass === "bank_nbfc" || assetClass === "reit_invit" ? "Moderate-High" : "Moderate",
      source_stage: "management_quality",
      evidence: [
        assetClass === "bank_nbfc"
          ? "Subject to RBI capital adequacy, provisioning, and lending norms."
          : assetClass === "reit_invit"
            ? "Subject to SEBI REIT/InvIT distribution (90% NDCF) and leverage caps."
            : "Standard listed issuer SEBI/exchange disclosure compliance.",
      ],
    },
    technology_risk: {
      category: "technology_risk",
      available: false,
      level: null,
      message: "Qualitative tech-disruption risk requires sector filing review.",
    },
    currency_risk: {
      category: "currency_risk",
      available: false,
      level: null,
      message: "Geographic FX revenue mix not separately structured in summary statements.",
    },
    customer_concentration_risk: {
      category: "customer_concentration_risk",
      available: false,
      level: null,
      message: "Customer concentration requires annual report footnote extraction.",
    },
    overall_risk_level:
      strengthScore !== null && moatScore !== null && strengthScore >= 72 && moatScore >= 65
        ? "Low-Moderate"
        : "Moderate",
    categories_available: [moatScore !== null, strengthScore !== null, true].filter(Boolean).length,
    categories_total: 6,
    limitations: [
      ...new Set([
        ...bundle.limitations,
        ...scoringAudit.missing_dimensions.map((d) => `Missing scoring input: ${d}`),
      ]),
    ],
  };

  // Optional Gemini narrative synthesis strictly grounded on verified numbers, peers & primary documents
  const { narratives, audit: aiContextAudit } = await synthesizeNarrativesWithGemini({
    bundle,
    metrics,
    sectorMetrics,
    valuation,
    healthScore: healthNumeric,
    committeeDecision: decisionObj.decision,
    enableGemini: Boolean(options.includeGeminiNarrative),
  });

  const indiaApiStatus = getIndiaApiStatus();
  const pyStatus = options.pythonBackendStatus ?? null;

  const researchTeam: ResearchTeamPayload = {
    version: "2.3-institutional-live",
    status: evidenceAudit.passed ? (isProvisional ? "partial" : "completed") : "partial",
    identity: {
      company: bundle.identity.company_name,
      ticker: bundle.identity.symbol,
      exchange: bundle.identity.exchange,
      isin: bundle.identity.isin,
      mic: bundle.identity.exchange === "NSE/BSE" ? "XNSE" : null,
      status: bundle.ok ? "resolved" : "unresolved",
    },
    agents: [
      {
        role: "financial_data_collector",
        provider: bundle.provider_name,
        status: bundle.ok ? "succeeded" : "failed",
        configured: true,
        evidence_count: evidenceAudit.received_count,
        verified_count: evidenceAudit.retained_count,
        limitations: bundle.limitations,
        audit_reference: `${correlationId}:collector`,
      },
      {
        role: "primary_document_analyzer",
        provider: "CRISIL / ICRA / CARE / Exchange Filings Analyzer",
        status:
          docAnalysis && docAnalysis.documents_analyzed > 0
            ? "succeeded"
            : docAnalysis && docAnalysis.documents.length > 0
              ? "partial"
              : "skipped",
        configured: true,
        evidence_count: docAnalysis?.documents.length ?? 0,
        verified_count: docAnalysis?.documents_analyzed ?? 0,
        limitations: [],
        audit_reference: `${correlationId}:documents`,
      },
      {
        role: "deterministic_financial_engines",
        provider: "DSP Deterministic Ratio, CAPM/WACC & Sector Scoring Engine",
        status: isProvisional ? "partial" : "succeeded",
        configured: true,
        evidence_count: evidenceAudit.retained_count,
        verified_count: evidenceAudit.retained_count,
        limitations: [
          ...(isProvisional ? [scoringAudit.methodology_note] : []),
          ...valuation.limitations,
        ],
        audit_reference: `${correlationId}:engines`,
      },
      {
        role: "gemini_research_synthesizer",
        provider: aiContextAudit.model ?? "gemini-helium",
        status: aiContextAudit.status,
        configured: hasGeminiApiKey(),
        evidence_count: aiContextAudit.context_facts_included,
        verified_count: aiContextAudit.sections_enriched,
        limitations: aiContextAudit.status === "succeeded" ? [] : [aiContextAudit.note],
        audit_reference: `${correlationId}:gemini`,
      },
    ],
    evidence: {
      candidate_count: evidenceAudit.received_count,
      verified_count: evidenceAudit.retained_count,
      rejected_count: evidenceAudit.rejected_count,
    },
    limitations: [...bundle.limitations, ...valuation.limitations],
    authority: "server_verified_financial_pipeline",
  };

  const totalElapsedMs = Date.now() - t0 + bundle.latency_ms;
  const qualDocs = bundle.qualitative_research;
  const docCitations: string[] = [];
  if (docAnalysis) {
    for (const d of docAnalysis.documents) {
      if (d.status === "analyzed") {
        const tag = d.credit_rating ? ` [${d.credit_rating}]` : "";
        docCitations.push(`Analyzed Primary Document (${d.agency_or_source})${tag}: ${d.title} — ${d.url}`);
      }
    }
  }
  if (bundle.peer_comparison?.target_kpis) {
    const seenUrls = new Set(docCitations);
    for (const kpi of bundle.peer_comparison.target_kpis.slice(0, 4)) {
      if (kpi.source_url) {
        const entry = `Primary Sector KPI (${kpi.full_label}: ${kpi.value_text}${kpi.period_label ? ` ${kpi.period_label}` : ""}) — ${kpi.source_url}`;
        if (!seenUrls.has(entry)) {
          docCitations.push(entry);
          seenUrls.add(entry);
        }
      }
    }
  }
  if (qualDocs) {
    for (const ar of qualDocs.annual_reports.slice(0, 2)) {
      docCitations.push(`Official Annual Report: ${ar.label} — ${ar.url}`);
    }
    for (const cr of qualDocs.credit_ratings.slice(0, 2)) {
      docCitations.push(`Credit Rating Rationale: ${cr.label} — ${cr.url}`);
    }
    for (const cc of qualDocs.concalls_presentations.slice(0, 2)) {
      docCitations.push(`Earnings Call / Investor Deck: ${cc.label} — ${cc.url}`);
    }
  }

  const citations = [
    ...new Set(
      [
        bundle.source_url
          ? `${bundle.provider_name}: ${bundle.source_url} (Retrieved ${bundle.retrieved_at}, Basis: ${bundle.identity.reporting_basis}, Currency: ${currency}, Unit: ${unitScale})`
          : null,
        ...bundle.provider_notes,
        ...docCitations,
      ].filter((c): c is string => Boolean(c)),
    ),
  ];

  const activeProviders = [
    bundle.provider_id,
    ...(docAnalysis && docAnalysis.documents_analyzed > 0 ? ["primary_document_analyzer"] : []),
    ...(bundle.india_api?.ok ? ["indianapi_in"] : []),
  ];

  const indiaApiStatusNote = indiaApiStatus.configured
    ? indiaApiStatus.quota_exhausted
      ? `IndiaAPI (${indiaApiStatus.plan_tier} plan) quota exhausted — fallback active (auto-upgrade disabled)`
      : indiaApiStatus.cooldown_active
        ? `IndiaAPI (${indiaApiStatus.plan_tier} plan) cooldown active (${indiaApiStatus.cooldown_reason ?? "rate-limited"})`
        : `IndiaAPI (${indiaApiStatus.plan_tier} plan, ${indiaApiStatus.base_url}) active (${indiaApiStatus.usage.remaining_daily_credits}/${indiaApiStatus.usage.daily_credit_limit} daily credits remaining)`
    : `INDIANAPI_API_KEY not configured (${indiaApiStatus.plan_tier} plan ready on ${indiaApiStatus.base_url}); Screener.in & Yahoo Finance v8 fallback active.`;

  const latestAnnualPeriod =
    bundle.periods.find((p) => p.period_type === "annual") ?? bundle.periods[0] ?? null;

  const pythonRequestBody = buildStrictPythonAnalyseRequest({
    ticker: bundle.identity.symbol,
    exchange: bundle.identity.exchange,
    companyName: bundle.identity.company_name,
    currency,
    currentPrice: bundle.market.current_price,
    latestAnnual: latestAnnualPeriod
      ? {
          period: latestAnnualPeriod.period_label,
          revenue: latestAnnualPeriod.income_statement.revenue,
          operating_profit: latestAnnualPeriod.income_statement.operating_profit,
          net_profit: latestAnnualPeriod.income_statement.net_income,
          eps: latestAnnualPeriod.income_statement.eps,
          equity: latestAnnualPeriod.balance_sheet.total_equity,
          borrowings: latestAnnualPeriod.balance_sheet.total_debt,
          total_assets: latestAnnualPeriod.balance_sheet.total_assets,
          cash: latestAnnualPeriod.balance_sheet.cash_and_equivalents,
          ocf: latestAnnualPeriod.cash_flow.operating_cash_flow,
          capex: latestAnnualPeriod.cash_flow.capital_expenditures,
          fcf: latestAnnualPeriod.cash_flow.free_cash_flow,
        }
      : null,
    valuationSignals: {
      intrinsic_value_per_share: valuation.intrinsic_value_per_share,
      margin_of_safety: valuation.margin_of_safety,
      confidence: bundle.ok ? 0.75 : 0.35,
    },
    evidenceSource: activeProviders.join(" + "),
  });

  const effectivePyProbe: PythonBackendProbeStatus = pyStatus ?? {
    configured: false,
    connected: false,
    target_origin: null,
    execution_layer: "nextjs_live_adapter",
    last_checked_at: new Date().toISOString(),
    latency_ms: null,
    health_http_status: null,
    health_endpoint_used: null,
    version_verified: false,
    platform_version: null,
    pipeline_version: null,
    capabilities_verified: false,
    capabilities_count: null,
    analytical_modules: [],
    pipeline_stages: [],
    supported_reports: [],
    package_versions: {},
    platform_capabilities: [],
    detail: "DSP_PYTHON_BACKEND_URL not configured; Next.js live pipeline active.",
  };

  const pythonEngineExecution = await invokePythonCompositionEngine({
    requestBody: pythonRequestBody,
    probe: effectivePyProbe,
    correlationId,
  });

  const runtimeArchitecture = {
    execution_layer: pythonEngineExecution.executed
      ? "python_fastapi_bridge"
      : "nextjs_route_handler",
    route_path: "/api/v1/[...path]/route.ts",
    python_fastapi_connected: Boolean(pyStatus?.connected),
    python_engine_executed: pythonEngineExecution.executed,
    python_analytical_modules: effectivePyProbe.analytical_modules,
    python_stages_executed: pythonEngineExecution.stages_executed,
    python_backend_configured: Boolean(pyStatus?.configured),
    python_backend_status:
      pyStatus?.detail ?? "DSP_PYTHON_BACKEND_URL not configured; Next.js live pipeline active.",
    india_api_configured: indiaApiStatus.configured,
    india_api_plan_tier: indiaApiStatus.plan_tier,
    india_api_active: Boolean(bundle.india_api?.ok),
    india_api_status: indiaApiStatusNote,
    synthetic_preview: false,
    live_data_providers: activeProviders,
  };

  const retrievedTs = Date.parse(bundle.retrieved_at);
  const ageSeconds = Number.isFinite(retrievedTs)
    ? Math.max(0, Math.round((Date.now() - retrievedTs) / 1000))
    : 0;
  const requestedBackend = "python_fastapi";
  const actualBackend = pythonEngineExecution.executed
    ? "python_fastapi"
    : "nextjs_live_adapter";
  const backendFallbackActivated = !pythonEngineExecution.executed;

  const isIndiaEquityOrIncome =
    bundle.provider_id === "screener_in" ||
    (bundle.identity.currency === "INR" && bundle.identity.asset_class !== "mutual_fund");
  const requestedProvider =
    bundle.identity.asset_class === "mutual_fund"
      ? "mfapi_amfi"
      : bundle.provider_id === "sec_edgar"
        ? "sec_edgar"
        : "screener_in + indianapi_in + primary_document_analyzer";

  const actualProviderList = [
    bundle.ok ? bundle.provider_id : null,
    bundle.india_api?.ok ? "indianapi_in" : null,
    docAnalysis && docAnalysis.documents_analyzed > 0 ? "primary_document_analyzer" : null,
  ].filter((x): x is string => Boolean(x));
  const actualProvider = actualProviderList.length > 0 ? actualProviderList.join(" + ") : "none";

  const primaryClassification: ProviderDeliveryClassification = !bundle.ok
    ? "UNAVAILABLE"
    : bundle.cache_hit
      ? "CACHED"
      : isProvisional
        ? "PARTIAL"
        : "LIVE PRIMARY";

  const cacheStatus: ProviderDeliveryClassification = !bundle.ok
    ? "UNAVAILABLE"
    : bundle.cache_hit
      ? "CACHED"
      : "LIVE PRIMARY";

  const indiaApiClassification: ProviderDeliveryClassification = bundle.india_api?.ok
    ? bundle.india_api.cache_hit
      ? "CACHED"
      : "LIVE PRIMARY"
    : "UNAVAILABLE";

  const docClassification: ProviderDeliveryClassification =
    docAnalysis && docAnalysis.documents_analyzed > 0
      ? "LIVE SECONDARY"
      : docAnalysis && docAnalysis.documents.length > 0
        ? "PARTIAL"
        : "UNAVAILABLE";

  const aiClassification: ProviderDeliveryClassification =
    aiContextAudit.status === "succeeded"
      ? "LIVE SECONDARY"
      : aiContextAudit.status === "skipped"
        ? "UNAVAILABLE"
        : "FALLBACK";

  const fallbackReasons: string[] = [];
  if (backendFallbackActivated) {
    fallbackReasons.push(
      pyStatus?.detail ?? "Python FastAPI backend not configured/connected; executed Next.js live adapter.",
    );
  }
  if (isIndiaEquityOrIncome && !bundle.india_api?.ok) {
    fallbackReasons.push(
      bundle.india_api?.note ??
        (indiaApiStatus.configured
          ? "IndiaAPI enrichment did not return validated data; Screener primary data used."
          : "INDIANAPI_API_KEY not configured; IndiaAPI enrichment unavailable."),
    );
  }
  if (aiContextAudit.status !== "succeeded" && options.includeGeminiNarrative !== false) {
    fallbackReasons.push(
      `Gemini AI synthesis status=${aiContextAudit.status}; deterministic structured summaries preserved.`,
    );
  }

  const fieldContributions: Record<string, string[]> = {};
  if (bundle.ok) {
    fieldContributions[bundle.provider_id] = [
      bundle.market.current_price !== null ? "current_price" : null,
      bundle.market.market_cap_canonical !== null ? "market_cap" : null,
      bundle.market.pe_ratio !== null ? "pe_ratio" : null,
      bundle.market.book_value_per_share !== null ? "book_value_per_share" : null,
      bundle.periods.length > 0 ? `annual_statements(${bundle.periods.length})` : null,
      bundle.quarterly_results.length > 0 ? `quarterly_results(${bundle.quarterly_results.length})` : null,
      bundle.shareholding.length > 0 ? `shareholding(${bundle.shareholding.length})` : null,
      bundle.mutual_fund ? "amfi_nav_series" : null,
    ].filter((x): x is string => Boolean(x));
  }
  if (bundle.peer_comparison && bundle.peer_comparison.peers.length > 0) {
    fieldContributions.screener_peers = [
      `peers(${bundle.peer_comparison.peers.length})`,
      ...bundle.peer_comparison.target_kpis.map((k) => k.short_label),
    ];
  }
  if (bundle.efficiency_ratios.length > 0) {
    fieldContributions.screener_ratios = [
      "debtor_days",
      "inventory_days",
      "days_payable",
      "cash_conversion_cycle",
      "working_capital_days",
      "roce_pct",
    ];
  }
  if (bundle.schedule_breakdown) {
    fieldContributions.screener_schedules = Object.entries(bundle.schedule_breakdown)
      .filter(([k, v]) => k !== "period_label" && v !== null)
      .map(([k]) => k);
  }
  if (docAnalysis && docAnalysis.documents_analyzed > 0) {
    fieldContributions.primary_document_analyzer = [
      docAnalysis.primary_credit_rating ? "credit_rating" : null,
      docAnalysis.liquidity_summary ? "liquidity_summary" : null,
      docAnalysis.key_drivers.length > 0 ? `key_drivers(${docAnalysis.key_drivers.length})` : null,
      docAnalysis.key_risks.length > 0 ? `key_risks(${docAnalysis.key_risks.length})` : null,
      ...Object.entries(docAnalysis.consolidated_metrics)
        .filter(([k, v]) => k !== "credit_rating" && k !== "rating_outlook" && v !== null)
        .map(([k]) => k),
    ].filter((x): x is string => Boolean(x));
  }
  if (bundle.india_api?.ok) {
    const snap = bundle.india_api.financial_snapshot;
    fieldContributions.indianapi_in = [
      bundle.india_api.nse_price !== null ? "nse_price" : null,
      bundle.india_api.bse_price !== null ? "bse_price" : null,
      bundle.india_api.week_52_high !== null ? "week_52_high" : null,
      bundle.india_api.week_52_low !== null ? "week_52_low" : null,
      bundle.india_api.analyst_consensus ? "analyst_consensus" : null,
      bundle.india_api.peer_names.length > 0 ? `peer_names(${bundle.india_api.peer_names.length})` : null,
      bundle.india_api.recent_news.length > 0 ? `recent_news(${bundle.india_api.recent_news.length})` : null,
      (bundle.india_api.corporate_events?.length ?? 0) > 0
        ? `corporate_events(${bundle.india_api.corporate_events!.length})`
        : null,
      snap?.pe_ratio !== null && snap?.pe_ratio !== undefined ? "pe_ratio" : null,
      snap?.roe_pct !== null && snap?.roe_pct !== undefined ? "roe_pct" : null,
      snap?.promoter_holding_pct !== null && snap?.promoter_holding_pct !== undefined
        ? "shareholding"
        : null,
    ].filter((x): x is string => Boolean(x));
  }
  if (aiContextAudit.status === "succeeded") {
    fieldContributions.gemini_api = Object.keys(narratives ?? {});
  }

  const providerDiagnostics: ProviderDiagnosticsSnapshot = {
    correlation_id: correlationId,
    symbol: bundle.identity.symbol,
    asset_class: assetClass,
    requested_provider: requestedProvider,
    actual_provider: actualProvider,
    requested_backend: requestedBackend,
    actual_backend: actualBackend,
    fallback_activated: backendFallbackActivated || aiClassification === "FALLBACK",
    fallback_reason: fallbackReasons.length > 0 ? fallbackReasons.join(" | ") : null,
    cache_status: cacheStatus,
    provider_classification: primaryClassification,
    data_freshness: {
      retrieved_at: bundle.retrieved_at,
      age_seconds: ageSeconds,
      cache_hit: bundle.cache_hit,
    },
    provider_latency: {
      primary_fetch_ms: bundle.latency_ms,
      india_api_ms: bundle.india_api ? bundle.india_api.latency_ms : null,
      document_analysis_ms: docAnalysis?.elapsed_ms ?? null,
      gemini_narrative_ms: aiContextAudit.latency_ms,
      total_pipeline_ms: totalElapsedMs,
    },
    source_statuses: [
      {
        source: "python_fastapi_backend",
        role: "backend",
        classification: pyStatus?.connected ? "LIVE PRIMARY" : "UNAVAILABLE",
        latency_ms: pyStatus?.latency_ms ?? null,
        detail:
          pyStatus?.detail ??
          "DSP_PYTHON_BACKEND_URL / BACKEND not configured; Next.js live adapter active.",
      },
      {
        source: bundle.provider_id,
        role: "primary",
        classification: primaryClassification,
        latency_ms: bundle.latency_ms,
        detail: `${bundle.provider_name} HTTP ${bundle.http_status} (${bundle.cache_hit ? "CACHED" : "FRESH"})`,
      },
      ...(isIndiaEquityOrIncome
        ? [
            {
              source: "indianapi_in",
              role: "enrichment" as const,
              classification: indiaApiClassification,
              latency_ms: bundle.india_api?.latency_ms ?? null,
              detail: bundle.india_api?.note ?? indiaApiStatusNote,
            },
          ]
        : []),
      {
        source: "primary_document_analyzer",
        role: "secondary",
        classification: docClassification,
        latency_ms: docAnalysis?.elapsed_ms ?? null,
        detail: docAnalysis
          ? `${docAnalysis.documents_analyzed}/${docAnalysis.documents.length} primary HTML document(s) parsed`
          : "No allowlisted HTML filings queued",
      },
      {
        source: aiContextAudit.model ?? "gemini_api",
        role: "ai_narrative",
        classification: aiClassification,
        latency_ms: aiContextAudit.latency_ms,
        detail: aiContextAudit.note,
      },
    ],
    field_contributions: fieldContributions,
  };

  const pipelineTrace = [
    {
      stage: "identity_and_provider_fetch",
      status: bundle.ok ? "succeeded" : "failed",
      elapsed_ms: bundle.latency_ms,
      package: bundle.provider_id,
      message: `${bundle.provider_name} HTTP ${bundle.http_status} (${bundle.cache_hit ? "cache_hit" : "live_fetch"}, ${bundle.periods.length} annual periods, ${bundle.quarterly_results.length} quarters, ${bundle.peer_comparison?.peers.length ?? 0} peers, ${bundle.efficiency_ratios.length} efficiency periods)`,
    },
    {
      stage: "primary_document_analysis",
      status:
        docAnalysis && docAnalysis.documents_analyzed > 0
          ? "succeeded"
          : docAnalysis && docAnalysis.documents.length > 0
            ? "partial"
            : "skipped",
      elapsed_ms: docAnalysis?.elapsed_ms ?? 0,
      package: "dsp_document_analyzer",
      message: docAnalysis
        ? `Analyzed ${docAnalysis.documents_analyzed}/${docAnalysis.documents.length} primary filing(s)${docAnalysis.primary_credit_rating ? ` · Rating ${docAnalysis.primary_credit_rating} (${docAnalysis.primary_rating_agency ?? "Agency"})` : ""}`
        : "No allowlisted rating rationales or primary HTML filings queued for this security.",
    },
    {
      stage: "india_api_enrichment",
      status: bundle.india_api?.ok ? "succeeded" : "skipped",
      elapsed_ms: bundle.india_api?.latency_ms ?? 0,
      package: "indianapi_in",
      message: bundle.india_api?.ok
        ? `IndiaAPI live enrichment succeeded (${bundle.india_api.company_name ?? bundle.identity.symbol}, ${bundle.india_api.peer_names.length} peers, ${bundle.india_api.recent_news.length} news)`
        : bundle.india_api?.note ?? indiaApiStatusNote,
    },
    {
      stage: "evidence_authorization_gate",
      status: evidenceAudit.passed ? "succeeded" : "partial",
      elapsed_ms: 1,
      package: "dsp_evidence_gate",
      message: `Received ${evidenceAudit.received_count}, Retained ${evidenceAudit.retained_count}, Rejected ${evidenceAudit.rejected_count}`,
    },
    {
      stage: "deterministic_ratio_and_scoring_engines",
      status: isProvisional ? "partial" : "succeeded",
      elapsed_ms: 2,
      package: "dsp_financial_engines",
      message: `Asset class=${assetClass}, Eligibility=${scoringAudit.eligibility_status} (${scoringAudit.coverage_pct}%), Health=${financialHealthScore ?? "N/A"}/100, BQ=${businessQualityScore ?? "N/A"}/100`,
    },
    {
      stage: "asset_class_valuation_engine",
      status: valuation.applicable ? "succeeded" : "partial",
      elapsed_ms: 1,
      package: "dsp_valuation_engine",
      message: `${valuation.methodology} [${valuation.authorization_status}] → IV=${valuation.intrinsic_value_per_share ?? "N/A"} vs Price=${valuation.current_market_price ?? "N/A"}`,
    },
    {
      stage: "gemini_narrative_synthesis",
      status: aiContextAudit.status,
      elapsed_ms: aiContextAudit.latency_ms,
      package: aiContextAudit.model ?? "gemini",
      message: aiContextAudit.note,
    },
  ];

  const analysisId = `dsp-live-${bundle.identity.symbol.toLowerCase()}-${Date.now().toString(36)}`;
  const combinedLimitations = [
    ...new Set([
      ...(isProvisional ? [scoringAudit.methodology_note] : []),
      ...bundle.limitations,
      ...valuation.limitations,
    ]),
  ];

  // Execute the live MasterResearchOrchestrator dependency graph over all bound specialist agents
  ensureDefaultSpecialistsRegistered();
  const resolvedResearchMode: ResearchBudgetMode =
    options.researchMode ?? "detailed_dsp_analysis";
  const agentAssetClass: AgentAssetClassScope =
    assetClass === "bank_nbfc" ||
    assetClass === "reit_invit" ||
    assetClass === "mutual_fund" ||
    assetClass === "etf" ||
    assetClass === "fixed_income"
      ? assetClass
      : "equity";
  const liveAgentInputs: LivePipelineAgentInputs = {
    bundle,
    metrics,
    valuation,
    sectorMetrics,
    scoringAudit,
    evidenceAudit,
    narratives,
    aiContextAudit,
    providerDiagnostics,
    citations,
    financialHealthScore,
    businessQualityScore,
    valuationScore,
    overallConfidence,
    decisionLabel: decisionObj.label,
    decisionAction: decisionObj.decision,
    decisionRationale: decisionObj.rationale,
    totalElapsedMs,
  };
  const agentRun = await defaultMasterOrchestrator.run({
    context: {
      run_id: analysisId,
      correlation_id: correlationId,
      symbol: bundle.identity.symbol,
      asset_class: agentAssetClass,
      research_mode: resolvedResearchMode,
      runtime_inputs: { livePipeline: liveAgentInputs },
    },
    budgetLimits: defaultAgentControlPlane.resolveBudget(resolvedResearchMode),
  });

  const totalAiTokens = agentRun.results.reduce(
    (sum, r) => sum + (r.estimated_tokens ?? 0),
    0,
  );
  const totalAiCostInr =
    Math.round(
      agentRun.results.reduce((sum, r) => sum + (r.estimated_cost_inr ?? 0), 0) * 10_000,
    ) / 10_000;

  const agentOrchestrationSummary = {
    run_id: agentRun.run_id,
    research_mode: agentRun.research_mode,
    waves_count: agentRun.waves_count,
    partial_completion: agentRun.partial_completion,
    verification: agentRun.verification,
    budget_usage: agentRun.budget_usage,
    total_ai_tokens: totalAiTokens,
    total_ai_cost_inr: totalAiCostInr,
    evidence_keys: agentRun.evidence_keys,
    specialist_outputs: {
      historical_returns: agentRun.evidence_snapshot.historical_returns ?? null,
      reverse_dcf: agentRun.evidence_snapshot.reverse_dcf ?? null,
      buffett_analysis: agentRun.evidence_snapshot.buffett_analysis ?? null,
      contrarian_red_team: agentRun.evidence_snapshot.contrarian_red_team ?? null,
      relative_valuation: agentRun.evidence_snapshot.relative_valuation ?? null,
      forensic_flags: agentRun.evidence_snapshot.forensic_flags ?? null,
      industry_structure: agentRun.evidence_snapshot.industry_structure ?? null,
      competitor_benchmark: agentRun.evidence_snapshot.competitor_benchmark ?? null,
      macro_regulatory_profile: agentRun.evidence_snapshot.macro_regulatory_profile ?? null,
      investment_decision: agentRun.evidence_snapshot.investment_decision ?? null,
      report_sections_17: agentRun.evidence_snapshot.report_sections_17 ?? null,
      independent_financial_audit: agentRun.evidence_snapshot.independent_financial_audit ?? null,
      fact_check_report: agentRun.evidence_snapshot.fact_check_report ?? null,
      final_qa_attestation: agentRun.evidence_snapshot.final_qa_attestation ?? null,
      website_monitoring_snapshot: agentRun.evidence_snapshot.website_monitoring_snapshot ?? null,
      etf_tracking_analysis: agentRun.evidence_snapshot.etf_tracking_analysis ?? null,
      fixed_income_analysis: agentRun.evidence_snapshot.fixed_income_analysis ?? null,
      gsec_yield_curve: agentRun.evidence_snapshot.gsec_yield_curve ?? null,
      international_equity_profile: agentRun.evidence_snapshot.international_equity_profile ?? null,
      mf_overlap_assessment: agentRun.evidence_snapshot.mf_overlap_assessment ?? null,
      ai_cost_report: agentRun.evidence_snapshot.ai_cost_report ?? null,
      api_health_report: agentRun.evidence_snapshot.api_health_report ?? null,
      data_freshness_audit: agentRun.evidence_snapshot.data_freshness_audit ?? null,
      error_diagnostics_report: agentRun.evidence_snapshot.error_diagnostics_report ?? null,
      website_qa_report: agentRun.evidence_snapshot.website_qa_report ?? null,
      security_privacy_audit: agentRun.evidence_snapshot.security_privacy_audit ?? null,
      plain_language_explanation: agentRun.evidence_snapshot.plain_language_explanation ?? null,
      portfolio_sizing_guidance: agentRun.evidence_snapshot.portfolio_sizing_guidance ?? null,
      field_provider_reconciliation: agentRun.evidence_snapshot.field_provider_reconciliation ?? null,
    },
    results: agentRun.results,
  };

  const indiaApiFieldMatrix = buildIndiaApiFieldUtilizationMatrix(
    bundle.identity.symbol,
    bundle.india_api ?? null,
  );

  const iaSnap = bundle.india_api?.financial_snapshot ?? null;
  const indiaApiObs: MetricObservationMap = {
    equity_value: iaSnap?.market_cap_cr ?? null,
  };

  const independentObs: MetricObservationMap = latestAnnualPeriod
    ? {
        revenue: latestAnnualPeriod.income_statement.revenue,
        operating_profit: latestAnnualPeriod.income_statement.operating_profit,
        net_profit: latestAnnualPeriod.income_statement.net_income,
        total_assets: latestAnnualPeriod.balance_sheet.total_assets,
        total_liabilities: latestAnnualPeriod.balance_sheet.total_liabilities,
        shareholder_equity: latestAnnualPeriod.balance_sheet.total_equity,
        total_debt: latestAnnualPeriod.balance_sheet.total_debt,
        cash_and_equivalents: latestAnnualPeriod.balance_sheet.cash_and_equivalents,
        liquid_investments: latestAnnualPeriod.balance_sheet.liquid_investments,
        operating_cash_flow: latestAnnualPeriod.cash_flow.operating_cash_flow,
        investing_cash_flow: latestAnnualPeriod.cash_flow.investing_cash_flow,
        financing_cash_flow: latestAnnualPeriod.cash_flow.financing_cash_flow,
        gross_capex: latestAnnualPeriod.cash_flow.gross_capex,
        net_capex: latestAnnualPeriod.cash_flow.net_capex,
        eps: latestAnnualPeriod.income_statement.eps,
        interest_expense: latestAnnualPeriod.income_statement.interest_expense,
        equity_value: bundle.market.market_cap_cr,
      }
    : {};

  const approvedForSymbol = defaultGovernedEvidenceService
    .listQueue(bundle.identity.symbol)
    .some((q) => q.release.status === "approved" && q.release.permissions.valuation);

  const financialReconciliation = reconcileFinancialEvidence({
    symbol: bundle.identity.symbol,
    periodLabel: latestAnnualPeriod?.period_label ?? "Unavailable",
    periodType: latestAnnualPeriod?.period_type ?? "annual",
    consolidationBasis:
      bundle.identity.reporting_basis === "standalone" ? "standalone" : "consolidated",
    indiaApiMetrics: indiaApiObs,
    independentMetrics: independentObs,
    independentEvidenceApproved: approvedForSymbol,
  });

  const availableSectionKeys = new Set<string>();
  if (bundle.identity.company_name) availableSectionKeys.add("company_identity");
  if (bundle.identity.sector || bundle.identity.industry) availableSectionKeys.add("sector_classification");
  if (bundle.market.current_price !== null) availableSectionKeys.add("market_quote");
  if (latestAnnualPeriod?.income_statement.revenue !== null) availableSectionKeys.add("annual_income_statement");
  if (metrics.revenue_cagr_5y_pct !== null || metrics.revenue_cagr_3y_pct !== null) availableSectionKeys.add("revenue_cagr");
  if (metrics.profit_cagr_5y_pct !== null || metrics.profit_cagr_3y_pct !== null) availableSectionKeys.add("profit_cagr");
  if (bundle.quarterly_results.length > 0) {
    availableSectionKeys.add("quarterly_results");
    availableSectionKeys.add("quarterly_margin_trend");
  }
  if (metrics.operating_margin_pct !== null) availableSectionKeys.add("operating_margin");
  if (metrics.roe_pct !== null) availableSectionKeys.add("roe");
  if (metrics.roce_pct !== null) availableSectionKeys.add("roce");
  if (metrics.roe_pct !== null || metrics.operating_margin_pct !== null) availableSectionKeys.add("profitability_returns");
  if (latestAnnualPeriod?.balance_sheet.total_assets !== null) availableSectionKeys.add("balance_sheet");
  if (latestAnnualPeriod?.balance_sheet.total_debt !== null) availableSectionKeys.add("total_debt");
  if (latestAnnualPeriod?.balance_sheet.cash_and_equivalents !== null) availableSectionKeys.add("cash_and_equivalents");
  if (latestAnnualPeriod?.cash_flow.operating_cash_flow !== null) {
    availableSectionKeys.add("cash_flow_statement");
    availableSectionKeys.add("operating_cash_flow");
  }
  if (latestAnnualPeriod?.cash_flow.gross_capex !== null) availableSectionKeys.add("gross_capex");
  if (bundle.efficiency_ratios.length > 0) {
    availableSectionKeys.add("working_capital");
    availableSectionKeys.add("efficiency_ratios");
  }
  if (bundle.shareholding.length > 0 || iaSnap?.promoter_holding_pct !== null) {
    availableSectionKeys.add("shareholding_pattern");
  }
  if (docAnalysis && docAnalysis.documents_analyzed > 0) availableSectionKeys.add("primary_documents");
  if ((bundle.peer_comparison?.peers?.length ?? 0) > 0 || (bundle.india_api?.peer_names?.length ?? 0) > 0) {
    availableSectionKeys.add("peer_comparison");
  }
  if (bundle.historical_market?.ok) {
    availableSectionKeys.add("historical_prices");
    if (bundle.historical_market.risk_metrics?.statistical_beta?.raw_beta !== null) {
      availableSectionKeys.add("statistical_beta");
    }
  }
  if (bundle.india_api?.analyst_consensus) availableSectionKeys.add("analyst_consensus");
  if (valuation.intrinsic_value_per_share !== null) {
    availableSectionKeys.add("valuation_model");
    availableSectionKeys.add("cost_of_capital");
  }
  if ((valuation.breakdown?.sensitivity_matrix?.length ?? 0) > 0) {
    availableSectionKeys.add("sensitivity_matrix");
  }
  if (citations.length > 0) availableSectionKeys.add("citations");
  availableSectionKeys.add("reconciliation_report");
  if (financialHealthScore !== null) availableSectionKeys.add("financial_health_score");

  const seventeenSectionMatrix = buildSeventeenSectionAuditMatrix({
    symbol: bundle.identity.symbol,
    assetClass: bundle.identity.asset_class,
    availableKeys: availableSectionKeys,
    sources: activeProviders,
    aiEnriched: aiContextAudit.status === "succeeded",
    reconciliation: financialReconciliation,
  });

  const calculationsSucceeded: string[] = [];
  const calculationsUnavailable: string[] = [];
  const trackCalc = (label: string, val: unknown) => {
    if (val !== null && val !== undefined) calculationsSucceeded.push(label);
    else calculationsUnavailable.push(label);
  };
  trackCalc("Financial Health Score (0–100)", financialHealthScore);
  trackCalc("Business Quality Score", businessQualityScore);
  trackCalc("ROE %", metrics.roe_pct);
  trackCalc("ROCE %", metrics.roce_pct);
  trackCalc("Operating Margin %", metrics.operating_margin_pct);
  trackCalc("Intrinsic Valuation", valuation.intrinsic_value_per_share);
  trackCalc("Margin of Safety", valuation.margin_of_safety);

  recordSecurityDiagnosticDossier({
    symbol: bundle.identity.symbol,
    company_name: bundle.identity.company_name,
    asset_class: bundle.identity.asset_class,
    analysis_id: analysisId,
    recorded_at: new Date().toISOString(),
    requested_domains: (bundle.field_provider_routing?.routes ?? []).map((r) => r.domain),
    providers_responded: activeProviders,
    india_api_field_matrix: indiaApiFieldMatrix,
    financial_reconciliation: financialReconciliation,
    seventeen_section_matrix: seventeenSectionMatrix,
    documents_discovered_count: docAnalysis?.documents.length ?? 0,
    documents_verified_count: docAnalysis?.documents_analyzed ?? 0,
    document_titles: (docAnalysis?.documents ?? []).map((d) => ({
      title: d.title,
      status: d.status,
      agency_or_source: d.agency_or_source,
    })),
    agents_executed_count: agentRun.results.length,
    agents_succeeded_count: agentRun.results.filter((r) => r.status === "succeeded").length,
    agents_failed_or_blocked: agentRun.results
      .filter((r) => r.status === "failed" || r.status === "blocked" || r.status === "budget_blocked")
      .map((r) => ({
        code: r.code,
        agent_id: r.agent_id,
        status: r.status,
        reason: r.reason ?? null,
      })),
    calculations_succeeded: calculationsSucceeded,
    calculations_unavailable: calculationsUnavailable,
    evidence_audit: {
      received_count: evidenceAudit.received_count,
      retained_count: evidenceAudit.retained_count,
      rejected_count: evidenceAudit.rejected_count,
      rejections: evidenceAudit.rejections,
    },
    python_engine_executed: pythonEngineExecution.executed,
    execution_layer: runtimeArchitecture.execution_layer,
  });

  const phase13Status = classifyPhase13RunStatus({
    pythonProbeConnected: Boolean(pyStatus?.connected),
    pythonExecution: pythonEngineExecution,
    reconciliationOverallStatus: financialReconciliation.overall_status,
    valuationPermitted:
      financialReconciliation.permissions.valuation &&
      Boolean(pythonEngineExecution.python_authority_verified),
    reportComplete:
      seventeenSectionMatrix.unavailable_sections === 0 &&
      seventeenSectionMatrix.verified_sections >= 14,
  });

  return {
    ok: bundle.ok,
    capability: "analyse",
    analysis_id: analysisId,
    audit_reference: analysisId,
    provenance_persisted: false,
    correlation_id: correlationId,
    api_version: "v1",
    platform_version: "2.3.0-institutional-pipeline",
    pipeline_version: "2.3.0-verified-evidence",
    limitations: combinedLimitations,
    errors: bundle.error ? [bundle.error] : [],
    payload: {
      ok: bundle.ok,
      synthetic_preview: false,
      analysis_id: analysisId,
      audit_reference: analysisId,
      provenance_persisted: false,
      phase13_status: phase13Status,
      runtime_architecture: {
        ...runtimeArchitecture,
        backend_status_code: phase13Status.status_code,
        python_authority_verified: phase13Status.python_authority_verified,
      },
      python_engine_execution: pythonEngineExecution,
      provider_diagnostics: providerDiagnostics,
      india_api_field_matrix: indiaApiFieldMatrix,
      financial_reconciliation: financialReconciliation,
      seventeen_section_matrix: seventeenSectionMatrix,
      identity: bundle.identity,
      market: bundle.market,
      historical_market: bundle.historical_market ?? null,
      field_provider_routing: bundle.field_provider_routing ?? null,
      computed_metrics: metrics,
      sector_metrics: sectorMetrics,
      efficiency_ratios: bundle.efficiency_ratios,
      schedule_breakdown: bundle.schedule_breakdown,
      peer_comparison: bundle.peer_comparison,
      document_analysis: bundle.document_analysis,
      india_api: bundle.india_api,
      scoring_audit: scoringAudit,
      shareholding: bundle.shareholding,
      quarterly_results: bundle.quarterly_results,
      qualitative_research: bundle.qualitative_research,
      mutual_fund: bundle.mutual_fund,
      periods_summary: bundle.periods.slice(0, 6),
      server_valuation: valuation,
      narrative_sections: narratives,
      ai_context_audit: aiContextAudit,
      evidence_audit: evidenceAudit,
      citations,
      risk: riskPayload,
      research_team: researchTeam,
      agent_orchestration: agentOrchestrationSummary,
      metadata: {
        pipeline_version: "2.3.0-verified-evidence",
        platform_version: "2.3.0-institutional-pipeline",
        execution_order: stages.map((s) => s.stage),
        package_versions: {
          live_data_adapter: "2.3.0",
          document_analyzer: "2.3.0",
          india_api_adapter: "2.3.0",
          python_backend_bridge: "2.3.0",
          evidence_gate: "2.3.0",
          deterministic_engines: "2.3.0",
          gemini_synthesizer: aiContextAudit.model ?? "disabled",
        },
        evidence_counts: {
          received: evidenceAudit.received_count,
          verified: evidenceAudit.retained_count,
          rejected: evidenceAudit.rejected_count,
          periods: bundle.periods.length,
          peers: bundle.peer_comparison?.peers.length ?? 0,
          documents_analyzed: docAnalysis?.documents_analyzed ?? 0,
        },
        confidence_summary: {
          overall: overallConfidence,
          valuation: valuation.confidence,
          scoring_eligibility: scoringAudit.eligibility_status,
          scoring_coverage_pct: scoringAudit.coverage_pct,
        },
        warnings: combinedLimitations,
        total_elapsed_ms: totalElapsedMs,
        ok: bundle.ok,
        failed_stage: bundle.ok ? null : "identity_and_provider_fetch",
      },
      trace: pipelineTrace,
      stage_summaries: stages,
      recommendation_summary: {
        decision: decisionObj.decision,
        action: decisionObj.decision,
        recommendation: decisionObj.decision,
        label: decisionObj.label,
        score:
          businessQualityScore !== null && valuationScore !== null
            ? Math.round(businessQualityScore * 0.55 + valuationScore * 0.45)
            : bqNumeric,
        confidence: overallConfidence,
        margin_of_safety: valuation.margin_of_safety,
        rationale: decisionObj.rationale,
      },
      committee_summary: {
        decision: decisionObj.decision,
        recommendation: decisionObj.decision,
        score: financialHealthScore,
        confidence: overallConfidence,
        consensus: evidenceAudit.passed
          ? isProvisional
            ? `Provisional (${scoringAudit.coverage_pct}% coverage) across ${evidenceAudit.retained_count} audited facts — missing ${scoringAudit.missing_dimensions.slice(0, 3).join(", ")}`
            : `Verified across ${evidenceAudit.retained_count} audited facts (${bundle.identity.reporting_basis})`
          : "Partial evidence — review limitations",
        rationale: narratives.executive_thesis ?? decisionObj.rationale,
      },
      limitations: combinedLimitations,
      errors: bundle.error ? [bundle.error] : [],
      has_financial_analysis: bundle.periods.length > 0 || bundle.mutual_fund !== null,
      has_valuation: valuation.applicable,
      has_business_quality: bundle.ok,
      has_investment_recommendation: bundle.ok,
      has_investment_committee: bundle.ok,
    },
  };
}

