/**
 * Phase 9 — 17-Section Institutional Report Completeness & Provenance Matrix.
 *
 * Inspects actual verified inputs, provider sources, responsible agents, calculation
 * outputs, AI commentary status, and reconciliation permissions for all 17 DSP AI
 * Indicator sections without inflating incomplete sections as "verified".
 */

import type { FinancialReconciliationReport } from "./financialReconciliation";

export type ReportSectionVerificationStatus =
  | "verified"
  | "provisional"
  | "unavailable"
  | "unsupported";

export type ReportSectionAuditEntry = {
  section_number: number;
  section_key: string;
  section_title: string;
  required_inputs: string[];
  available_inputs: string[];
  missing_inputs: string[];
  actual_data_sources: string[];
  responsible_agents: string[];
  calculations_status: "succeeded" | "partial" | "unavailable" | "not_applicable";
  ai_commentary_status: "enriched" | "deterministic_fallback" | "unavailable";
  verification_status: ReportSectionVerificationStatus;
  customer_display_permitted: boolean;
  valuation_permitted: boolean;
  incomplete_reason: string | null;
};

export type SeventeenSectionAuditMatrix = {
  symbol: string;
  asset_class: string;
  total_sections: 17;
  verified_sections: number;
  provisional_sections: number;
  unavailable_sections: number;
  unsupported_sections: number;
  sections: ReportSectionAuditEntry[];
};

type SectionInputContext = {
  symbol: string;
  assetClass: string;
  availableKeys: Set<string>;
  sources: string[];
  aiEnriched: boolean;
  reconciliation: FinancialReconciliationReport | null;
};

const SEVENTEEN_SECTION_SPECS: ReadonlyArray<{
  number: number;
  key: string;
  title: string;
  required: string[];
  agents: string[];
  isValuation?: boolean;
  unsupportedAssetClasses?: string[];
}> = [
  {
    number: 1,
    key: "business_understanding",
    title: "Business Understanding & Issuer Profile",
    required: ["company_identity", "sector_classification", "market_quote"],
    agents: ["A01", "A02", "A03", "A16"],
  },
  {
    number: 2,
    key: "financial_health_score",
    title: "DSP Financial Health Score (0–100)",
    required: ["annual_income_statement", "balance_sheet", "cash_flow_statement"],
    agents: ["A04", "A07", "A18", "A42"],
  },
  {
    number: 3,
    key: "historical_financial_performance",
    title: "Historical Multi-Year Financial Performance",
    required: ["annual_income_statement", "revenue_cagr", "profit_cagr"],
    agents: ["A04", "A19", "A20"],
  },
  {
    number: 4,
    key: "quarterly_performance",
    title: "Quarterly Momentum & Earnings Trajectory",
    required: ["quarterly_results", "quarterly_margin_trend"],
    agents: ["A04", "A21"],
    unsupportedAssetClasses: ["mutual_fund", "etf", "fixed_income"],
  },
  {
    number: 5,
    key: "profitability_returns",
    title: "Profitability, Margins & Return on Capital",
    required: ["operating_margin", "roe", "roce"],
    agents: ["A18", "A22", "A23"],
  },
  {
    number: 6,
    key: "balance_sheet_strength",
    title: "Balance Sheet Strength, Solvency & Leverage",
    required: ["balance_sheet", "total_debt", "cash_and_equivalents"],
    agents: ["A24", "A25"],
  },
  {
    number: 7,
    key: "cash_flow_quality",
    title: "Cash Flow Quality & Owner Earnings",
    required: ["cash_flow_statement", "operating_cash_flow", "gross_capex"],
    agents: ["A26", "A27", "A55"],
    unsupportedAssetClasses: ["mutual_fund"],
  },
  {
    number: 8,
    key: "working_capital_efficiency",
    title: "Working Capital & Asset Efficiency",
    required: ["working_capital", "efficiency_ratios"],
    agents: ["A28", "A29"],
    unsupportedAssetClasses: ["bank_nbfc", "mutual_fund", "etf", "fixed_income"],
  },
  {
    number: 9,
    key: "management_governance",
    title: "Management Quality, Shareholding & Governance",
    required: ["shareholding_pattern", "primary_documents"],
    agents: ["A12", "A30", "A31"],
  },
  {
    number: 10,
    key: "competitive_advantages_moat",
    title: "Economic Moat & Competitive Positioning",
    required: ["peer_comparison", "profitability_returns", "primary_documents"],
    agents: ["A13", "A32", "A33"],
  },
  {
    number: 11,
    key: "industry_macro_analysis",
    title: "Industry Structure & Macro Sensitivity",
    required: ["sector_classification", "historical_prices"],
    agents: ["A05", "A34", "A35"],
  },
  {
    number: 12,
    key: "future_growth_drivers",
    title: "Future Growth Drivers & CapEx Runway",
    required: ["annual_income_statement", "primary_documents", "analyst_consensus"],
    agents: ["A14", "A36", "A37"],
  },
  {
    number: 13,
    key: "risk_analysis_red_team",
    title: "Risk Profile, Drawdown & Contrarian Red Team",
    required: ["historical_prices", "statistical_beta", "balance_sheet"],
    agents: ["A05", "A38", "A39", "A56"],
  },
  {
    number: 14,
    key: "intrinsic_valuation_mos",
    title: "Asset-Specific Intrinsic Valuation & Margin of Safety",
    required: ["valuation_model", "market_quote", "cost_of_capital"],
    agents: ["A08", "A40", "A41", "A57"],
    isValuation: true,
  },
  {
    number: 15,
    key: "peer_relative_valuation",
    title: "Peer Comparison & Relative Multiples",
    required: ["peer_comparison", "market_quote"],
    agents: ["A13", "A43"],
  },
  {
    number: 16,
    key: "scenario_bull_base_bear",
    title: "Bull, Base & Bear Valuation Scenarios",
    required: ["valuation_model", "sensitivity_matrix"],
    agents: ["A41", "A44", "A45"],
    isValuation: true,
  },
  {
    number: 17,
    key: "investment_thesis_evidence_ledger",
    title: "Investment Thesis, Committee Verdict & Evidence References",
    required: ["citations", "reconciliation_report", "financial_health_score"],
    agents: ["A46", "A47", "A48", "A68"],
  },
];

export function buildSeventeenSectionAuditMatrix(
  ctx: SectionInputContext,
): SeventeenSectionAuditMatrix {
  const recon = ctx.reconciliation;
  const displayPermitted = recon ? recon.permissions.customer_display : true;
  const valuationPermitted = recon ? recon.permissions.valuation : false;

  const sections: ReportSectionAuditEntry[] = SEVENTEEN_SECTION_SPECS.map((spec) => {
    const unsupported = Boolean(spec.unsupportedAssetClasses?.includes(ctx.assetClass));
    const available = spec.required.filter((k) => ctx.availableKeys.has(k));
    const missing = spec.required.filter((k) => !ctx.availableKeys.has(k));

    let verificationStatus: ReportSectionVerificationStatus;
    let calcStatus: ReportSectionAuditEntry["calculations_status"];
    let incompleteReason: string | null = null;

    if (unsupported) {
      verificationStatus = "unsupported";
      calcStatus = "not_applicable";
      incompleteReason = `Section not applicable to asset class '${ctx.assetClass}' (methodology integrity preserved).`;
    } else if (available.length === 0) {
      verificationStatus = "unavailable";
      calcStatus = "unavailable";
      incompleteReason = `Required verified inputs missing: ${missing.join(", ")}.`;
    } else if (spec.isValuation && !valuationPermitted) {
      verificationStatus = "provisional";
      calcStatus = missing.length === 0 ? "succeeded" : "partial";
      incompleteReason =
        "Independent governed evidence approval is pending; valuation is displayed as provisional research only.";
    } else if (missing.length > 0) {
      verificationStatus = "provisional";
      calcStatus = "partial";
      incompleteReason = `Partial evidence coverage; missing: ${missing.join(", ")}.`;
    } else if (recon && recon.overall_status === "CONFLICTING") {
      verificationStatus = "provisional";
      calcStatus = "partial";
      incompleteReason = `Reconciliation detected ${recon.material_conflicts.length} material conflict(s) awaiting manual review.`;
    } else if (recon && !recon.has_independent_governed_approval) {
      verificationStatus = "provisional";
      calcStatus = "succeeded";
      incompleteReason =
        "Calculated from live provider evidence; independent governed filing approval pending.";
    } else {
      verificationStatus = "verified";
      calcStatus = "succeeded";
    }

    return {
      section_number: spec.number,
      section_key: spec.key,
      section_title: spec.title,
      required_inputs: [...spec.required],
      available_inputs: available,
      missing_inputs: missing,
      actual_data_sources: ctx.sources,
      responsible_agents: [...spec.agents],
      calculations_status: calcStatus,
      ai_commentary_status: ctx.aiEnriched ? "enriched" : "deterministic_fallback",
      verification_status: verificationStatus,
      customer_display_permitted: displayPermitted && !unsupported,
      valuation_permitted: spec.isValuation ? valuationPermitted : false,
      incomplete_reason: incompleteReason,
    };
  });

  return {
    symbol: ctx.symbol,
    asset_class: ctx.assetClass,
    total_sections: 17,
    verified_sections: sections.filter((s) => s.verification_status === "verified").length,
    provisional_sections: sections.filter((s) => s.verification_status === "provisional").length,
    unavailable_sections: sections.filter((s) => s.verification_status === "unavailable").length,
    unsupported_sections: sections.filter((s) => s.verification_status === "unsupported").length,
    sections,
  };
}
