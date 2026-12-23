/**
 * Pure analytical helpers for the 17-Section Detailed DSP AI Financial Research Report.
 *
 * Financial Integrity Invariants:
 * - Margin of Safety = (Intrinsic Value - Market Price) / Intrinsic Value (standard Buffett definition).
 * - Potential Upside = (Intrinsic Value - Market Price) / Market Price (kept strictly separate).
 * - Interactive DCF sensitivity sliders compute transparent user-adjusted scenarios strictly
 *   separate from the verified backend engine baseline and never mutate backend values.
 */

import type { ResearchView } from "@/lib/research/mapResearchView";

export type DcfScenarioInputs = {
  revenueCagrPct: number;
  operatingMarginPct: number;
  waccPct: number;
  terminalGrowthPct: number;
};

export type DcfScenarioOutput = {
  baselineIntrinsic: number | null;
  adjustedIntrinsic: number | null;
  referencePrice: number | null;
  marginOfSafetyPct: number | null;
  potentialUpsidePct: number | null;
  deltaVsBaselinePct: number | null;
  valid: boolean;
  validationNote: string | null;
};

export const DEFAULT_DCF_INPUTS: DcfScenarioInputs = {
  revenueCagrPct: 11.0,
  operatingMarginPct: 22.0,
  waccPct: 11.5,
  terminalGrowthPct: 4.5,
};

export function parseNumericValue(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (!raw) return null;
  const cleaned = String(raw).replace(/[₹$,%\s,]/g, "");
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function extractHealthScore(view: ResearchView): number | null {
  const candidates = [
    view.committee?.score,
    view.businessQuality?.score,
    view.financial?.score,
    view.financialStrength?.score,
  ];
  for (const raw of candidates) {
    const num = parseNumericValue(raw);
    if (num !== null) {
      if (num <= 10) return Math.round(num * 10);
      return Math.max(0, Math.min(100, Math.round(num)));
    }
  }
  return null;
}

/**
 * Distinct Margin of Safety vs Potential Upside calculation.
 */
export function computeValuationSpreads(
  intrinsicValue: number | null,
  marketPrice: number | null,
): { marginOfSafetyPct: number | null; potentialUpsidePct: number | null } {
  if (
    intrinsicValue === null ||
    marketPrice === null ||
    intrinsicValue <= 0 ||
    marketPrice <= 0
  ) {
    return { marginOfSafetyPct: null, potentialUpsidePct: null };
  }
  const marginOfSafetyPct = ((intrinsicValue - marketPrice) / intrinsicValue) * 100;
  const potentialUpsidePct = ((intrinsicValue - marketPrice) / marketPrice) * 100;
  return {
    marginOfSafetyPct: Number(marginOfSafetyPct.toFixed(1)),
    potentialUpsidePct: Number(potentialUpsidePct.toFixed(1)),
  };
}

/**
 * Computes transparent user-adjusted DCF sensitivity relative to the verified engine baseline.
 * Enforces WACC > terminalGrowth + 1.0% so terminal multiples never explode.
 */
export function computeUserAdjustedDcf(
  baselineIntrinsic: number | null,
  referencePrice: number | null,
  inputs: DcfScenarioInputs,
  baseDefaults: DcfScenarioInputs = DEFAULT_DCF_INPUTS,
): DcfScenarioOutput {
  if (baselineIntrinsic === null || baselineIntrinsic <= 0) {
    return {
      baselineIntrinsic: null,
      adjustedIntrinsic: null,
      referencePrice,
      marginOfSafetyPct: null,
      potentialUpsidePct: null,
      deltaVsBaselinePct: null,
      valid: false,
      validationNote:
        "Verified baseline intrinsic value is unavailable for this issuer; sensitivity model disabled.",
    };
  }

  if (inputs.waccPct <= inputs.terminalGrowthPct + 1.0) {
    return {
      baselineIntrinsic,
      adjustedIntrinsic: null,
      referencePrice,
      marginOfSafetyPct: null,
      potentialUpsidePct: null,
      deltaVsBaselinePct: null,
      valid: false,
      validationNote: "WACC must exceed terminal growth rate by at least 1.0%.",
    };
  }

  // Deterministic 5-year FCFF + Gordon Growth scaling factor relative to baseline assumptions
  const years = 5;
  const baseFactor = dcfUnitFactor(baseDefaults, years);
  const userFactor = dcfUnitFactor(inputs, years);
  const ratio = baseFactor > 0 ? userFactor / baseFactor : 1;
  const adjustedIntrinsic = Number((baselineIntrinsic * ratio).toFixed(2));
  const deltaVsBaselinePct = Number((((adjustedIntrinsic - baselineIntrinsic) / baselineIntrinsic) * 100).toFixed(1));
  const spreads = computeValuationSpreads(adjustedIntrinsic, referencePrice);

  return {
    baselineIntrinsic,
    adjustedIntrinsic,
    referencePrice,
    marginOfSafetyPct: spreads.marginOfSafetyPct,
    potentialUpsidePct: spreads.potentialUpsidePct,
    deltaVsBaselinePct,
    valid: true,
    validationNote: null,
  };
}

function dcfUnitFactor(inputs: DcfScenarioInputs, years: number): number {
  const g = inputs.revenueCagrPct / 100;
  const m = inputs.operatingMarginPct / 100;
  const wacc = inputs.waccPct / 100;
  const tg = inputs.terminalGrowthPct / 100;

  let pv = 0;
  let revenue = 1;
  for (let t = 1; t <= years; t++) {
    revenue *= 1 + g;
    const fcf = revenue * m * 0.72; // transparent post-tax/reinvestment conversion proxy
    pv += fcf / Math.pow(1 + wacc, t);
  }
  const terminalFcf = revenue * (1 + tg) * m * 0.72;
  const terminalValue = terminalFcf / (wacc - tg);
  pv += terminalValue / Math.pow(1 + wacc, years);
  return pv;
}

export type DossierSectionNav = {
  id: string;
  number: string;
  title: string;
  mobileGroup: "Overview" | "Financials" | "Buffett & Moat" | "Peers" | "Valuation" | "Sources";
};

export const SEVENTEEN_SECTIONS: readonly DossierSectionNav[] = [
  { id: "sec-01", number: "01", title: "Executive Verdict & Health Score", mobileGroup: "Overview" },
  { id: "sec-02", number: "02", title: "Business Model & Revenue Drivers", mobileGroup: "Overview" },
  { id: "sec-03", number: "03", title: "Financial Performance Snapshot", mobileGroup: "Financials" },
  { id: "sec-04", number: "04", title: "Profitability & Capital Efficiency", mobileGroup: "Financials" },
  { id: "sec-05", number: "05", title: "Cash Flow Quality & Conversion", mobileGroup: "Financials" },
  { id: "sec-06", number: "06", title: "Balance Sheet & Debt Safety", mobileGroup: "Financials" },
  { id: "sec-07", number: "07", title: "Growth Trajectory & Reinvestment", mobileGroup: "Financials" },
  { id: "sec-08", number: "08", title: "Buffett Quality Indicator", mobileGroup: "Buffett & Moat" },
  { id: "sec-09", number: "09", title: "Economic Moat Dimensions", mobileGroup: "Buffett & Moat" },
  { id: "sec-10", number: "10", title: "Management & Capital Allocation", mobileGroup: "Buffett & Moat" },
  { id: "sec-11", number: "11", title: "Forensic Accounting & Governance", mobileGroup: "Buffett & Moat" },
  { id: "sec-12", number: "12", title: "Peer & Industry Benchmarking", mobileGroup: "Peers" },
  { id: "sec-13", number: "13", title: "Intrinsic Valuation & Margin of Safety", mobileGroup: "Valuation" },
  { id: "sec-14", number: "14", title: "Interactive DCF Sensitivity Simulator", mobileGroup: "Valuation" },
  { id: "sec-15", number: "15", title: "Bull vs Bear Investment Committee", mobileGroup: "Valuation" },
  { id: "sec-16", number: "16", title: "Key Risks & Missing-Data Audit", mobileGroup: "Sources" },
  { id: "sec-17", number: "17", title: "Primary Citations & Methodology", mobileGroup: "Sources" },
] as const;

export const MOBILE_JUMP_GROUPS = [
  { label: "Overview", targetId: "sec-01" },
  { label: "Financials", targetId: "sec-03" },
  { label: "Buffett & Moat", targetId: "sec-08" },
  { label: "Peers", targetId: "sec-12" },
  { label: "Valuation", targetId: "sec-13" },
  { label: "Sources", targetId: "sec-16" },
] as const;
