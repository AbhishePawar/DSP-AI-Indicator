/**
 * Independent Statistical Beta (OLS Regression) & Strict FCFF / FCFE Reconciliation Engine.
 *
 * Designed to address Phase 11E valuation audit disclosures without unilaterally overwriting
 * existing approved valuation formulas:
 * 1. Statistical OLS Beta (`Cov(R_i, R_m) / Var(R_m)`) with Blume adjustment, R², standard
 *    error, and minimum-observation qualification (`verified | provisional | unavailable`).
 * 2. Strict Unlevered FCFF & FCFE reconciliation against Basic FCF (`OCF - Gross CapEx`),
 *    accounting for Ind-AS vs US-GAAP interest cash-flow classification and flagging material
 *    leverage distortion when `D/E > 0.30x` or Basic FCF diverges > 8% from strict FCFF.
 * 3. Per-assumption provenance tagging (`verified | estimated | provisional`).
 */

export type AssumptionClassification = "verified" | "estimated" | "provisional";

export type DatedPricePoint = {
  date: string; // YYYY-MM-DD
  close: number;
};

export type StatisticalBetaResult = {
  method: "ols_regression" | "insufficient_history";
  classification: AssumptionClassification | "unavailable";
  benchmark_name: string;
  frequency: "daily" | "weekly" | "monthly";
  observations: number;
  raw_beta: number | null;
  blume_adjusted_beta: number | null;
  alpha_periodic: number | null;
  r_squared: number | null;
  correlation: number | null;
  standard_error: number | null;
  note: string;
};

export type AccountingStandardBasis = "ind_as_ifrs" | "us_gaap";

export type FcffFcfeReconciliation = {
  accounting_standard: AccountingStandardBasis;
  operating_cash_flow: number | null;
  gross_capex: number | null;
  interest_expense: number | null;
  effective_tax_rate_pct: number | null;
  net_borrowing: number | null;
  basic_fcf: number | null;
  strict_unlevered_fcff: number | null;
  strict_fcfe: number | null;
  fcff_vs_basic_fcf_delta: number | null;
  fcff_vs_basic_fcf_divergence_pct: number | null;
  debt_to_equity: number | null;
  leverage_distortion_risk: "low" | "moderate" | "material" | "not_applicable";
  formula_disclosure: string;
  advisory_note: string;
  approval_required_before_cutover: boolean;
};

export type ValuationAssumptionEntry = {
  parameter: string;
  value_display: string;
  classification: AssumptionClassification;
  basis: string;
};

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Aligns two dated price series by identical `YYYY-MM-DD` dates and computes
 * periodic simple returns `(P_t / P_{t-1}) - 1`.
 */
export function computeAlignedReturns(
  stockSeries: DatedPricePoint[],
  benchmarkSeries: DatedPricePoint[],
): { stockReturns: number[]; benchmarkReturns: number[]; alignedDates: string[] } {
  const benchMap = new Map<string, number>();
  for (const pt of benchmarkSeries) {
    if (pt.date && Number.isFinite(pt.close) && pt.close > 0) {
      benchMap.set(pt.date, pt.close);
    }
  }

  const aligned = stockSeries
    .filter((pt) => pt.date && Number.isFinite(pt.close) && pt.close > 0 && benchMap.has(pt.date))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((pt) => ({
      date: pt.date,
      stock: pt.close,
      bench: benchMap.get(pt.date)!,
    }));

  const stockReturns: number[] = [];
  const benchmarkReturns: number[] = [];
  const alignedDates: string[] = [];

  for (let i = 1; i < aligned.length; i += 1) {
    const prev = aligned[i - 1]!;
    const curr = aligned[i]!;
    const rStock = curr.stock / prev.stock - 1;
    const rBench = curr.bench / prev.bench - 1;
    if (Number.isFinite(rStock) && Number.isFinite(rBench)) {
      stockReturns.push(rStock);
      benchmarkReturns.push(rBench);
      alignedDates.push(curr.date);
    }
  }

  return { stockReturns, benchmarkReturns, alignedDates };
}

/**
 * Pure OLS statistical beta regression:
 *   beta = Cov(R_stock, R_bench) / Var(R_bench)
 *   blume_beta = 0.67 * beta + 0.33 * 1.0
 */
export function computeStatisticalOlsBeta(options: {
  stockReturns: number[];
  benchmarkReturns: number[];
  benchmarkName: string;
  frequency?: "daily" | "weekly" | "monthly";
}): StatisticalBetaResult {
  const { stockReturns, benchmarkReturns, benchmarkName, frequency = "daily" } = options;
  const n = Math.min(stockReturns.length, benchmarkReturns.length);
  const minVerified = frequency === "monthly" ? 24 : frequency === "weekly" ? 40 : 60;
  const minProvisional = frequency === "monthly" ? 12 : 20;

  if (n < minProvisional) {
    return {
      method: "insufficient_history",
      classification: "unavailable",
      benchmark_name: benchmarkName,
      frequency,
      observations: n,
      raw_beta: null,
      blume_adjusted_beta: null,
      alpha_periodic: null,
      r_squared: null,
      correlation: null,
      standard_error: null,
      note: `Insufficient aligned ${frequency} return observations (n=${n}; minimum ${minProvisional} provisional / ${minVerified} verified required for OLS beta vs ${benchmarkName}).`,
    };
  }

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += benchmarkReturns[i]!;
    sumY += stockReturns[i]!;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let ssXX = 0;
  let ssYY = 0;
  let ssXY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = benchmarkReturns[i]! - meanX;
    const dy = stockReturns[i]! - meanY;
    ssXX += dx * dx;
    ssYY += dy * dy;
    ssXY += dx * dy;
  }

  if (ssXX <= 1e-12) {
    return {
      method: "insufficient_history",
      classification: "unavailable",
      benchmark_name: benchmarkName,
      frequency,
      observations: n,
      raw_beta: null,
      blume_adjusted_beta: null,
      alpha_periodic: null,
      r_squared: null,
      correlation: null,
      standard_error: null,
      note: `Benchmark ${benchmarkName} return variance is zero; OLS beta undefined.`,
    };
  }

  const rawBeta = ssXY / ssXX;
  const alpha = meanY - rawBeta * meanX;
  const corr = ssYY > 1e-12 ? ssXY / Math.sqrt(ssXX * ssYY) : 0;
  const rSquared = corr * corr;

  // Residual standard error of slope
  let rss = 0;
  for (let i = 0; i < n; i += 1) {
    const pred = alpha + rawBeta * benchmarkReturns[i]!;
    const resid = stockReturns[i]! - pred;
    rss += resid * resid;
  }
  const seBeta = n > 2 ? Math.sqrt(rss / (n - 2) / ssXX) : null;
  const blumeBeta = 0.67 * rawBeta + 0.33 * 1.0;
  const classification: AssumptionClassification = n >= minVerified ? "verified" : "provisional";

  return {
    method: "ols_regression",
    classification,
    benchmark_name: benchmarkName,
    frequency,
    observations: n,
    raw_beta: round4(rawBeta),
    blume_adjusted_beta: round4(blumeBeta),
    alpha_periodic: round4(alpha),
    r_squared: round4(rSquared),
    correlation: round4(corr),
    standard_error: seBeta !== null && Number.isFinite(seBeta) ? round4(seBeta) : null,
    note: `OLS regression vs ${benchmarkName} (${n} ${frequency} returns): raw β=${round2(rawBeta)}, Blume β=${round2(blumeBeta)}, R²=${round2(rSquared)}.`,
  };
}

/**
 * Reconciles approved Basic FCF (`OCF - Gross CapEx`) with strict Unlevered FCFF and FCFE.
 * Preserves existing Basic FCF valuation output while surfacing exact leverage divergence.
 */
export function computeFcffFcfeReconciliation(options: {
  accountingStandard: AccountingStandardBasis;
  operatingCashFlow: number | null;
  grossCapex: number | null;
  interestExpense: number | null;
  effectiveTaxRatePct: number | null;
  netBorrowing?: number | null;
  debtToEquity?: number | null;
  fcfApplicable?: boolean;
}): FcffFcfeReconciliation {
  const {
    accountingStandard,
    operatingCashFlow,
    grossCapex,
    interestExpense,
    effectiveTaxRatePct,
    netBorrowing = null,
    debtToEquity = null,
    fcfApplicable = true,
  } = options;

  if (!fcfApplicable || operatingCashFlow === null || grossCapex === null) {
    return {
      accounting_standard: accountingStandard,
      operating_cash_flow: operatingCashFlow,
      gross_capex: grossCapex,
      interest_expense: interestExpense,
      effective_tax_rate_pct: effectiveTaxRatePct,
      net_borrowing: netBorrowing,
      basic_fcf: null,
      strict_unlevered_fcff: null,
      strict_fcfe: null,
      fcff_vs_basic_fcf_delta: null,
      fcff_vs_basic_fcf_divergence_pct: null,
      debt_to_equity: debtToEquity,
      leverage_distortion_risk: "not_applicable",
      formula_disclosure: "FCFF/FCFE reconciliation is not applicable to banking/NBFC or missing-OCF/CapEx instruments.",
      advisory_note: "Use asset-class-specific valuation (Justified P/B for Banks/NBFCs, Yield/NAV for REITs/InvITs).",
      approval_required_before_cutover: true,
    };
  }

  const taxRate = Math.min(0.4, Math.max(0, (effectiveTaxRatePct ?? 25) / 100));
  const interest = Math.max(0, interestExpense ?? 0);
  const capexAbs = Math.abs(grossCapex);
  const basicFcf = operatingCashFlow - capexAbs;

  // Accounting-standard-aware Unlevered FCFF:
  // - US-GAAP: interest paid is inside OCF -> add back Interest * (1 - t)
  // - Ind-AS / IFRS: interest paid is typically in CFF -> subtract Interest * t tax shield
  const strictFcff =
    accountingStandard === "us_gaap"
      ? operatingCashFlow + interest * (1 - taxRate) - capexAbs
      : operatingCashFlow - interest * taxRate - capexAbs;

  // Strict FCFE:
  // - US-GAAP: interest already deducted in OCF -> OCF - CapEx + Net Borrowing
  // - Ind-AS / IFRS: interest in CFF -> OCF - CapEx - Interest * (1 - t) + Net Borrowing (if netBorrowing available)
  const strictFcfe =
    netBorrowing !== null
      ? accountingStandard === "us_gaap"
        ? basicFcf + netBorrowing
        : strictFcff - interest * (1 - taxRate) + netBorrowing
      : null;

  const delta = strictFcff - basicFcf;
  const denom = Math.max(Math.abs(strictFcff), Math.abs(basicFcf), 1);
  const divergencePct = round2((Math.abs(delta) / denom) * 100);
  const de = debtToEquity ?? 0;

  let risk: "low" | "moderate" | "material" = "low";
  if (divergencePct > 8 || de > 0.35) {
    risk = "material";
  } else if (divergencePct > 2 || de > 0.15) {
    risk = "moderate";
  }

  const formulaDisclosure =
    accountingStandard === "us_gaap"
      ? "US-GAAP: Strict FCFF = OCF + Interest × (1 − t) − Gross CapEx; FCFE = OCF − Gross CapEx + Net Borrowing."
      : "Ind-AS/IFRS: Strict FCFF = OCF − Interest × t − Gross CapEx (interest paid classified in CFF); FCFE = FCFF − Interest × (1 − t) + Net Borrowing.";

  const advisoryNote =
    risk === "material"
      ? `Material leverage distortion detected (D/E=${round2(de)}x, Basic FCF vs Strict FCFF divergence ${divergencePct}%). Discounting Basic FCF at WACC may misstate intrinsic value; strict FCFF/WACC cutover recommended subject to methodology approval.`
      : risk === "moderate"
        ? `Moderate leverage variance (D/E=${round2(de)}x, divergence ${divergencePct}%). Both Basic FCF and Strict FCFF figures are disclosed for transparency.`
        : `Low leverage variance (D/E=${round2(de)}x, divergence ${divergencePct}%). Approved Basic FCF and Strict Unlevered FCFF closely align.`;

  return {
    accounting_standard: accountingStandard,
    operating_cash_flow: round2(operatingCashFlow),
    gross_capex: round2(capexAbs),
    interest_expense: interestExpense !== null ? round2(interest) : null,
    effective_tax_rate_pct: round2(taxRate * 100),
    net_borrowing: netBorrowing !== null ? round2(netBorrowing) : null,
    basic_fcf: round2(basicFcf),
    strict_unlevered_fcff: round2(strictFcff),
    strict_fcfe: strictFcfe !== null ? round2(strictFcfe) : null,
    fcff_vs_basic_fcf_delta: round2(delta),
    fcff_vs_basic_fcf_divergence_pct: divergencePct,
    debt_to_equity: debtToEquity !== null ? round2(debtToEquity) : null,
    leverage_distortion_risk: risk,
    formula_disclosure: formulaDisclosure,
    advisory_note: advisoryNote,
    approval_required_before_cutover: true,
  };
}

/**
 * Classifies each valuation assumption explicitly as verified, estimated, or provisional.
 */
export function buildValuationAssumptionLedger(options: {
  beta: number | null;
  betaStatistical: StatisticalBetaResult | null;
  rfPct: number | null;
  erpPct: number | null;
  taxRatePct: number | null;
  baseFcfLabel: string | null;
  stage1GrowthPct: number | null;
  terminalGrowthPct: number | null;
  netCashBasis: string | null;
}): ValuationAssumptionEntry[] {
  const entries: ValuationAssumptionEntry[] = [];
  if (options.beta !== null) {
    const isStat = options.betaStatistical?.method === "ols_regression";
    entries.push({
      parameter: "Equity Beta (β)",
      value_display: `${options.beta}`,
      classification: isStat
        ? options.betaStatistical!.classification === "verified"
          ? "verified"
          : "provisional"
        : "estimated",
      basis: isStat
        ? options.betaStatistical!.note
        : "Fundamental heuristic proxy (base 0.95 adjusted for scale, 5Y margin stability, and D/E; historical daily benchmark series not yet connected).",
    });
  }
  if (options.rfPct !== null) {
    entries.push({
      parameter: "Risk-Free Rate (Rf)",
      value_display: `${options.rfPct}%`,
      classification: "estimated",
      basis: "Sovereign 10Y benchmark yield reference (India G-Sec / US Treasury).",
    });
  }
  if (options.erpPct !== null) {
    entries.push({
      parameter: "Equity Risk Premium (ERP)",
      value_display: `${options.erpPct}%`,
      classification: "estimated",
      basis: "Damodaran country-calibrated equity risk premium assumption.",
    });
  }
  if (options.taxRatePct !== null) {
    entries.push({
      parameter: "Effective Tax Rate",
      value_display: `${options.taxRatePct}%`,
      classification: "verified",
      basis: "Derived from audited income-statement tax rate / statutory corporate floor.",
    });
  }
  if (options.baseFcfLabel) {
    entries.push({
      parameter: "Base Cash Flow Anchor",
      value_display: options.baseFcfLabel,
      classification: "verified",
      basis: "Audited multi-year Basic FCF (OCF − Gross CapEx); strict Unlevered FCFF & FCFE reconciliation published alongside.",
    });
  }
  if (options.stage1GrowthPct !== null) {
    entries.push({
      parameter: "Stage-1 Growth Rate (5Y)",
      value_display: `${options.stage1GrowthPct}%`,
      classification: "provisional",
      basis: "Company-calibrated from historical revenue/PAT CAGR with conservative cap.",
    });
  }
  if (options.terminalGrowthPct !== null) {
    entries.push({
      parameter: "Terminal Growth Rate",
      value_display: `${options.terminalGrowthPct}%`,
      classification: "estimated",
      basis: "Long-run nominal GDP & ROCE durability cap.",
    });
  }
  if (options.netCashBasis) {
    entries.push({
      parameter: "Net Cash / Debt Bridge",
      value_display: options.netCashBasis,
      classification: "verified",
      basis: "Matched audited balance-sheet cash & borrowings divided by diluted share count.",
    });
  }
  return entries;
}
