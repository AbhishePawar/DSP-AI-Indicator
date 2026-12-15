/** User-facing terminology mapping for DSP Research Mode surfaces. */

const FIELD_LABELS: Record<string, string> = {
  recommendation: "Research Conclusion",
  recommendationConfidence: "Conclusion Confidence",
  marginOfSafety: "Margin of Safety",
  intrinsicValue: "Intrinsic Value Estimate",
  currentPrice: "Current Market Price",
  businessQuality: "Business Quality",
  financialStrength: "Financial Strength",
  earningsQuality: "Earnings Quality",
  growthQuality: "Growth Quality",
  managementQuality: "Management Quality",
  economicMoat: "Economic Moat",
  committeeDecision: "AI Committee View",
  committeeConsensus: "Committee Consensus",
  valuation: "Valuation",
  buy: "Favorable",
  sell: "Unfavorable",
  hold: "Neutral",
  action: "Research Stance",
  score: "Rating Score",
  confidence: "Confidence",
  evidence: "Supporting Evidence",
  risks: "Key Risks",
  limitations: "Limitations",
};

export function presentFieldLabel(key: string): string {
  const normalized = key.trim();
  if (!normalized) return "Field";
  if (FIELD_LABELS[normalized]) return FIELD_LABELS[normalized];
  const lower = normalized.toLowerCase();
  for (const [k, label] of Object.entries(FIELD_LABELS)) {
    if (k.toLowerCase() === lower) return label;
  }
  return normalized
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const ACTION_LABELS: Record<string, string> = {
  strong_buy: "Strong Favorable (Research)",
  buy: "Favorable (Research)",
  accumulate: "Accumulate Watch",
  hold: "Neutral / Hold",
  watch: "Watchlist",
  reduce: "Caution / Reduce",
  sell: "Unfavorable (Research)",
  strong_sell: "Strong Unfavorable (Research)",
  avoid: "Avoid",
  unavailable: "Data unavailable.",
};

export function presentAction(action: string | null | undefined): string {
  if (!action || !action.trim()) return "Data unavailable.";
  const cleaned = action.trim();
  const key = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
  if (key === "data_unavailable." || key === "data_unavailable") {
    return "Data unavailable.";
  }
  return ACTION_LABELS[key] ?? cleaned;
}
