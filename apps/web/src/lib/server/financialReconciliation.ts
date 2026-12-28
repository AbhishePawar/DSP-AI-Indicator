/**
 * Phase 7 — Independent Financial Reconciliation Engine.
 *
 * Compares IndiaAPI financial figures against independently verified financial
 * evidence (Screener audited filings, approved official IR/rating/SEC documents)
 * across all 20+ institutional metrics while strictly preserving accounting distinctions:
 *
 * 1. Net profit vs Profit attributable to owners
 * 2. Cash and cash equivalents vs Liquid investments
 * 3. Gross CapEx vs Net CapEx
 * 4. Weighted average diluted shares vs Ending outstanding shares
 * 5. Total borrowings/debt vs Total liabilities
 * 6. Enterprise value vs Equity value (Market Cap)
 *
 * Never silently resolves material conflicts. Never converts missing values into zero.
 * Produces separate 5-way permissions for internal research, calculation, customer display,
 * valuation, and investment recommendation.
 */

export type ReconciliationStatus =
  | "VERIFIED"
  | "PARTIALLY_VERIFIED"
  | "CONFLICTING"
  | "MISSING"
  | "STALE"
  | "REJECTED"
  | "REVIEW_REQUIRED"
  | "UNSUPPORTED";

export type CanonicalFinancialMetricKey =
  | "revenue"
  | "operating_profit"
  | "net_profit"
  | "profit_attributable_to_owners"
  | "total_assets"
  | "total_liabilities"
  | "shareholder_equity"
  | "total_debt"
  | "cash_and_equivalents"
  | "liquid_investments"
  | "operating_cash_flow"
  | "investing_cash_flow"
  | "financing_cash_flow"
  | "gross_capex"
  | "net_capex"
  | "outstanding_shares"
  | "diluted_weighted_average_shares"
  | "eps"
  | "dividends"
  | "working_capital"
  | "interest_expense"
  | "tax_expense"
  | "enterprise_value"
  | "equity_value";

export const CANONICAL_RECONCILIATION_METRICS: ReadonlyArray<{
  key: CanonicalFinancialMetricKey;
  label: string;
  distinction_group?: string;
  material_tolerance_pct: number;
}> = [
  { key: "revenue", label: "Revenue / Sales", material_tolerance_pct: 2.0 },
  { key: "operating_profit", label: "Operating Profit (EBIT / Operating Income)", material_tolerance_pct: 3.0 },
  { key: "net_profit", label: "Consolidated Net Profit (Total PAT)", distinction_group: "profit_attribution", material_tolerance_pct: 2.5 },
  { key: "profit_attributable_to_owners", label: "Profit Attributable to Owners of Parent", distinction_group: "profit_attribution", material_tolerance_pct: 2.5 },
  { key: "total_assets", label: "Total Assets", material_tolerance_pct: 2.0 },
  { key: "total_liabilities", label: "Total Liabilities", distinction_group: "debt_vs_liabilities", material_tolerance_pct: 2.5 },
  { key: "shareholder_equity", label: "Shareholders' Equity / Net Worth", material_tolerance_pct: 2.0 },
  { key: "total_debt", label: "Total Borrowings / Debt", distinction_group: "debt_vs_liabilities", material_tolerance_pct: 3.0 },
  { key: "cash_and_equivalents", label: "Cash & Cash Equivalents", distinction_group: "cash_vs_investments", material_tolerance_pct: 3.0 },
  { key: "liquid_investments", label: "Liquid / Marketable Investments", distinction_group: "cash_vs_investments", material_tolerance_pct: 3.0 },
  { key: "operating_cash_flow", label: "Operating Cash Flow (OCF)", material_tolerance_pct: 3.0 },
  { key: "investing_cash_flow", label: "Investing Cash Flow (ICF)", material_tolerance_pct: 4.0 },
  { key: "financing_cash_flow", label: "Financing Cash Flow (FCF-Fin)", material_tolerance_pct: 4.0 },
  { key: "gross_capex", label: "Gross Capital Expenditure", distinction_group: "capex_basis", material_tolerance_pct: 5.0 },
  { key: "net_capex", label: "Net Capital Expenditure (Gross - Disposals)", distinction_group: "capex_basis", material_tolerance_pct: 5.0 },
  { key: "outstanding_shares", label: "Ending Outstanding Shares", distinction_group: "share_count_basis", material_tolerance_pct: 1.5 },
  { key: "diluted_weighted_average_shares", label: "Diluted Weighted Average Shares", distinction_group: "share_count_basis", material_tolerance_pct: 1.5 },
  { key: "eps", label: "Earnings Per Share (Diluted EPS)", material_tolerance_pct: 2.5 },
  { key: "dividends", label: "Dividends Paid / Declared", material_tolerance_pct: 3.0 },
  { key: "working_capital", label: "Net Working Capital", material_tolerance_pct: 5.0 },
  { key: "interest_expense", label: "Finance Costs / Interest Expense", material_tolerance_pct: 3.0 },
  { key: "tax_expense", label: "Income Tax Expense", material_tolerance_pct: 3.0 },
  { key: "enterprise_value", label: "Enterprise Value (EV)", distinction_group: "ev_vs_equity", material_tolerance_pct: 3.0 },
  { key: "equity_value", label: "Equity Value (Market Cap)", distinction_group: "ev_vs_equity", material_tolerance_pct: 2.0 },
];

/**
 * Provider-to-canonical metric name mapping that resolves naming mismatches WITHOUT
 * collapsing semantically distinct accounting pairs.
 */
const METRIC_ALIAS_MAP: Readonly<Record<string, CanonicalFinancialMetricKey>> = {
  totalrevenue: "revenue",
  sales: "revenue",
  revenue: "revenue",
  operatingincome: "operating_profit",
  operatingprofit: "operating_profit",
  ebit: "operating_profit",
  netincome: "net_profit",
  netprofit: "net_profit",
  pat: "net_profit",
  profitattributabletoowners: "profit_attributable_to_owners",
  netincomeattributabletoparent: "profit_attributable_to_owners",
  totalassets: "total_assets",
  totalliabilities: "total_liabilities",
  totalequity: "shareholder_equity",
  shareholderequity: "shareholder_equity",
  networth: "shareholder_equity",
  totaldebt: "total_debt",
  borrowings: "total_debt",
  cashandequivalents: "cash_and_equivalents",
  cashandcashequivalents: "cash_and_equivalents",
  liquidinvestments: "liquid_investments",
  marketableinvestments: "liquid_investments",
  operatingcashflow: "operating_cash_flow",
  cashfromoperatingactivity: "operating_cash_flow",
  investingcashflow: "investing_cash_flow",
  cashfrominvestingactivity: "investing_cash_flow",
  financingcashflow: "financing_cash_flow",
  cashfromfinancingactivity: "financing_cash_flow",
  grosscapex: "gross_capex",
  capitalexpenditure: "gross_capex",
  fixedassetspurchased: "gross_capex",
  netcapex: "net_capex",
  outstandingshares: "outstanding_shares",
  dilutedweightedaverageshares: "diluted_weighted_average_shares",
  dilutedeps: "eps",
  eps: "eps",
  dividendspaid: "dividends",
  dividends: "dividends",
  workingcapital: "working_capital",
  interestexpense: "interest_expense",
  financecosts: "interest_expense",
  taxexpense: "tax_expense",
  incometax: "tax_expense",
  enterprisevalue: "enterprise_value",
  equityvalue: "equity_value",
  marketcap: "equity_value",
};

export function canonicalizeFinancialMetricName(rawName: string): CanonicalFinancialMetricKey | null {
  const norm = rawName.toLowerCase().replace(/[^a-z0-9]/g, "");
  return METRIC_ALIAS_MAP[norm] ?? null;
}

export type MetricReconciliationRow = {
  metric_key: CanonicalFinancialMetricKey;
  label: string;
  distinction_group: string | null;
  india_api_value: number | null;
  independent_value: number | null;
  absolute_difference: number | null;
  percentage_difference: number | null;
  tolerance_pct: number;
  status: ReconciliationStatus;
  explanation: string;
};

export type ReconciliationPermissions = {
  internal_research: boolean;
  financial_calculation: boolean;
  customer_display: boolean;
  valuation: boolean;
  investment_recommendation: boolean;
};

export type FinancialReconciliationReport = {
  symbol: string;
  period_label: string;
  period_type: "annual" | "quarterly" | "ttm";
  consolidation_basis: "consolidated" | "standalone";
  reconciled_at: string;
  overall_status: ReconciliationStatus;
  has_independent_governed_approval: boolean;
  status_counts: Record<ReconciliationStatus, number>;
  material_conflicts: MetricReconciliationRow[];
  permissions: ReconciliationPermissions;
  accounting_distinctions_preserved: string[];
  rows: MetricReconciliationRow[];
};

export type MetricObservationMap = Partial<Record<CanonicalFinancialMetricKey, number | null>>;

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function reconcileFinancialEvidence(input: {
  symbol: string;
  periodLabel: string;
  periodType: "annual" | "quarterly" | "ttm";
  consolidationBasis: "consolidated" | "standalone";
  indiaApiMetrics: MetricObservationMap;
  independentMetrics: MetricObservationMap;
  independentEvidenceApproved: boolean;
  observationAgeHours?: number | null;
  staleThresholdHours?: number;
  unsupportedMetrics?: CanonicalFinancialMetricKey[];
}): FinancialReconciliationReport {
  const staleThreshold = input.staleThresholdHours ?? 24 * 120; // 120 days for annual/quarterly filing cycle
  const isStale =
    typeof input.observationAgeHours === "number" && input.observationAgeHours > staleThreshold;
  const unsupportedSet = new Set(input.unsupportedMetrics ?? []);

  const counts: Record<ReconciliationStatus, number> = {
    VERIFIED: 0,
    PARTIALLY_VERIFIED: 0,
    CONFLICTING: 0,
    MISSING: 0,
    STALE: 0,
    REJECTED: 0,
    REVIEW_REQUIRED: 0,
    UNSUPPORTED: 0,
  };

  const rows: MetricReconciliationRow[] = CANONICAL_RECONCILIATION_METRICS.map((spec) => {
    const iaRaw = input.indiaApiMetrics[spec.key];
    const indRaw = input.independentMetrics[spec.key];
    const iaVal = typeof iaRaw === "number" && Number.isFinite(iaRaw) ? iaRaw : null;
    const indVal = typeof indRaw === "number" && Number.isFinite(indRaw) ? indRaw : null;

    let status: ReconciliationStatus;
    let absDiff: number | null = null;
    let pctDiff: number | null = null;
    let explanation: string;

    if (unsupportedSet.has(spec.key)) {
      status = "UNSUPPORTED";
      explanation = `Metric '${spec.label}' is not applicable to this asset class.`;
    } else if (iaVal === null && indVal === null) {
      status = "MISSING";
      explanation = "Absent from both IndiaAPI and independent verified evidence; preserved as null.";
    } else if (isStale) {
      status = "STALE";
      explanation = `Underlying filing age (${Math.round((input.observationAgeHours ?? 0) / 24)}d) exceeds freshness threshold.`;
    } else if (iaVal !== null && indVal !== null) {
      absDiff = round4(iaVal - indVal);
      const denom = Math.max(Math.abs(indVal), 1e-6);
      pctDiff = round4((Math.abs(absDiff) / denom) * 100);
      if (pctDiff <= spec.material_tolerance_pct) {
        status = input.independentEvidenceApproved ? "VERIFIED" : "PARTIALLY_VERIFIED";
        explanation = input.independentEvidenceApproved
          ? `IndiaAPI and governed independent evidence agree within ${spec.material_tolerance_pct}% tolerance (Δ=${pctDiff}%).`
          : `IndiaAPI and secondary provider agree within ${spec.material_tolerance_pct}% (Δ=${pctDiff}%), awaiting governed independent approval.`;
      } else {
        status = "CONFLICTING";
        explanation = `Material conflict detected: IndiaAPI=${iaVal} vs Independent=${indVal} (Δ=${pctDiff}%, exceeds ${spec.material_tolerance_pct}% threshold). Requires manual review; never silently resolved.`;
      }
    } else if (indVal !== null && iaVal === null) {
      status = input.independentEvidenceApproved ? "VERIFIED" : "PARTIALLY_VERIFIED";
      explanation = input.independentEvidenceApproved
        ? "Supplied by governed independent evidence; absent in IndiaAPI response."
        : "Supplied by independent/secondary source only; IndiaAPI did not return this metric.";
    } else {
      status = "REVIEW_REQUIRED";
      explanation =
        "Supplied by IndiaAPI only without independent verification; requires independent filing confirmation before valuation authorization.";
    }

    counts[status] += 1;

    return {
      metric_key: spec.key,
      label: spec.label,
      distinction_group: spec.distinction_group ?? null,
      india_api_value: iaVal,
      independent_value: indVal,
      absolute_difference: absDiff,
      percentage_difference: pctDiff,
      tolerance_pct: spec.material_tolerance_pct,
      status,
      explanation,
    };
  });

  const materialConflicts = rows.filter((r) => r.status === "CONFLICTING");
  const coreKeys: CanonicalFinancialMetricKey[] = [
    "revenue",
    "net_profit",
    "shareholder_equity",
    "operating_cash_flow",
  ];
  const coreRows = rows.filter((r) => coreKeys.includes(r.metric_key));
  const coreAllVerified = coreRows.every((r) => r.status === "VERIFIED");
  const coreAnyPresent = coreRows.some(
    (r) => r.india_api_value !== null || r.independent_value !== null,
  );

  let overallStatus: ReconciliationStatus;
  if (materialConflicts.length > 0) {
    overallStatus = "CONFLICTING";
  } else if (isStale) {
    overallStatus = "STALE";
  } else if (coreAllVerified && input.independentEvidenceApproved) {
    overallStatus = "VERIFIED";
  } else if (counts.PARTIALLY_VERIFIED > 0 || counts.VERIFIED > 0) {
    overallStatus = "PARTIALLY_VERIFIED";
  } else if (counts.REVIEW_REQUIRED > 0) {
    overallStatus = "REVIEW_REQUIRED";
  } else {
    overallStatus = "MISSING";
  }

  const permissions: ReconciliationPermissions = {
    internal_research: coreAnyPresent,
    financial_calculation: coreAnyPresent && materialConflicts.length === 0,
    customer_display: coreAnyPresent && counts.REJECTED === 0,
    valuation:
      input.independentEvidenceApproved &&
      coreAllVerified &&
      materialConflicts.length === 0 &&
      !isStale,
    investment_recommendation:
      input.independentEvidenceApproved &&
      coreAllVerified &&
      materialConflicts.length === 0 &&
      !isStale,
  };

  return {
    symbol: input.symbol.trim().toUpperCase(),
    period_label: input.periodLabel,
    period_type: input.periodType,
    consolidation_basis: input.consolidationBasis,
    reconciled_at: new Date().toISOString(),
    overall_status: overallStatus,
    has_independent_governed_approval: input.independentEvidenceApproved,
    status_counts: counts,
    material_conflicts: materialConflicts,
    permissions,
    accounting_distinctions_preserved: [
      "net_profit vs profit_attributable_to_owners",
      "cash_and_equivalents vs liquid_investments",
      "gross_capex vs net_capex",
      "outstanding_shares vs diluted_weighted_average_shares",
      "total_debt vs total_liabilities",
      "enterprise_value vs equity_value",
    ],
    rows,
  };
}
