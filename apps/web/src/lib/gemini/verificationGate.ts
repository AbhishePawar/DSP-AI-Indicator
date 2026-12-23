export interface EvidenceVerificationSignals {
  hasVerifiableSourceProb: number;
  hasExplicitCurrencyProb: number;
  freeOfFabricatedMetricsProb: number;
  instrumentClass: string;
  instrumentClassConfidence: number;
  evidenceReliabilityScore: number;
}

export type VerificationGateStatus =
  | "verified"
  | "requires_primary_filing"
  | "rejected";

/**
 * Deterministic DSP verification gate over calibrated `gemini-decision-2`
 * probabilities. Financial facts are only eligible for downstream scoring or
 * valuation when source provenance, explicit currency/unit labeling, and
 * non-fabrication all meet strict calibrated thresholds.
 */
export function computeVerificationGate(signals: EvidenceVerificationSignals): {
  gate: VerificationGateStatus;
  reasons: string[];
  eligibleForDspScoring: boolean;
} {
  const reasons: string[] = [];

  if (signals.freeOfFabricatedMetricsProb < 0.5) {
    reasons.push("High risk of unsupported or fabricated financial metrics.");
  }
  if (signals.hasVerifiableSourceProb < 0.75) {
    reasons.push("Lacks verifiable primary-filing or DSP-backend citation.");
  }
  if (signals.hasExplicitCurrencyProb < 0.75) {
    reasons.push("Missing explicit currency or unit scale (fail-closed policy).");
  }
  if (signals.evidenceReliabilityScore < 2.0) {
    reasons.push("Evidence reliability rubric below institutional threshold (2.0/3.0).");
  }

  if (
    signals.freeOfFabricatedMetricsProb < 0.5 ||
    signals.evidenceReliabilityScore < 1.0
  ) {
    return {
      gate: "rejected",
      reasons,
      eligibleForDspScoring: false,
    };
  }

  if (
    signals.hasVerifiableSourceProb >= 0.75 &&
    signals.hasExplicitCurrencyProb >= 0.75 &&
    signals.freeOfFabricatedMetricsProb >= 0.75 &&
    signals.evidenceReliabilityScore >= 2.0
  ) {
    return {
      gate: "verified",
      reasons: [],
      eligibleForDspScoring: true,
    };
  }

  return {
    gate: "requires_primary_filing",
    reasons,
    eligibleForDspScoring: false,
  };
}
