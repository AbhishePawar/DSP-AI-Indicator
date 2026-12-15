/** Surface-level Trust Ladder summaries (presentation only; never fabricates scores). */

import type { ConfidenceLevel } from "./labels";

export const DATA_UNAVAILABLE = "Data unavailable.";

export type TrustLayerSummary = {
  id: "observed" | "analysis" | "inference" | "recommendation";
  title: string;
  presence: "available" | "partial" | "unavailable";
  summary: string;
};

export type SurfaceTrustSummary = {
  surface: string;
  confidenceLevel: ConfidenceLevel | "unavailable";
  evidence: {
    label: string;
    missingDataPenalty: string;
  };
  layers: TrustLayerSummary[];
  contradictoryEvidence: string[];
  auditTrail: string[];
};

function parseConfidenceLevel(raw?: string | null): ConfidenceLevel | "unavailable" {
  if (!raw) return "unavailable";
  const normalized = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (
    normalized === "very_high" ||
    normalized === "high" ||
    normalized === "moderate" ||
    normalized === "low" ||
    normalized === "insufficient_evidence"
  ) {
    return normalized;
  }
  const numeric = Number(raw.replace(/%/g, "").trim());
  if (Number.isFinite(numeric)) {
    const pct = numeric <= 1 ? numeric * 100 : numeric;
    if (pct >= 85) return "very_high";
    if (pct >= 70) return "high";
    if (pct >= 50) return "moderate";
    if (pct >= 25) return "low";
    return "insufficient_evidence";
  }
  return "unavailable";
}

export function emptySurfaceTrust(
  surface: string,
  options?: { auditNote?: string; note?: string },
): SurfaceTrustSummary {
  const auditNote =
    options?.auditNote ??
    options?.note ??
    `Audit: ${surface} is awaiting authenticated API data.`;
  return {
    surface,
    confidenceLevel: "unavailable",
    evidence: {
      label: "Evidence: Data unavailable.",
      missingDataPenalty: "Awaiting server payload",
    },
    layers: [
      {
        id: "observed",
        title: "1 · Observed Facts",
        presence: "unavailable",
        summary: DATA_UNAVAILABLE,
      },
      {
        id: "analysis",
        title: "2 · Analysis",
        presence: "unavailable",
        summary: DATA_UNAVAILABLE,
      },
      {
        id: "inference",
        title: "3 · Inference",
        presence: "unavailable",
        summary: DATA_UNAVAILABLE,
      },
      {
        id: "recommendation",
        title: "4 · Recommendation (Research Mode)",
        presence: "unavailable",
        summary: DATA_UNAVAILABLE,
      },
    ],
    contradictoryEvidence: [],
    auditTrail: [auditNote],
  };
}

export function researchWorkspaceSurfaceTrust(input: {
  ticker?: string | null;
  analyseOk?: boolean | null;
  stagesCount?: number;
  recommendation?: string | null;
  confidenceDisplay?: string | null;
  opposingNotes?: string[];
  analysedAt?: string | null;
}): SurfaceTrustSummary {
  const ticker = input.ticker?.trim().toUpperCase() || null;
  if (!ticker || input.analyseOk == null) {
    return emptySurfaceTrust("research_workspace", {
      auditNote: ticker
        ? `Audit: ${ticker} has no loaded analyse payload yet.`
        : "Audit: select a ticker and load /api/v1/analyse.",
    });
  }
  const stages = input.stagesCount ?? 0;
  const rec = input.recommendation?.trim() || DATA_UNAVAILABLE;
  const confidenceLevel = parseConfidenceLevel(input.confidenceDisplay);
  return {
    surface: "research_workspace",
    confidenceLevel,
    evidence: {
      label: `Evidence: ${stages} pipeline stage(s) returned for ${ticker}`,
      missingDataPenalty: input.analyseOk ? "none" : "Partial stage coverage",
    },
    layers: [
      {
        id: "observed",
        title: "1 · Observed Facts",
        presence: input.analyseOk ? "available" : "partial",
        summary: `${ticker} analysed payload (${stages} stage(s)).`,
      },
      {
        id: "analysis",
        title: "2 · Analysis",
        presence: stages > 0 ? "available" : "unavailable",
        summary:
          stages > 0
            ? `Deterministic stage outputs returned (${stages} stages).`
            : DATA_UNAVAILABLE,
      },
      {
        id: "inference",
        title: "3 · Inference",
        presence: confidenceLevel === "unavailable" ? "partial" : "available",
        summary: `Confidence: ${input.confidenceDisplay ?? DATA_UNAVAILABLE}`,
      },
      {
        id: "recommendation",
        title: "4 · Recommendation (Research Mode)",
        presence: rec === DATA_UNAVAILABLE ? "unavailable" : "available",
        summary: `${rec} (Research Mode — educational only).`,
      },
    ],
    contradictoryEvidence: (input.opposingNotes ?? []).filter(Boolean),
    auditTrail: [
      `Ticker: ${ticker}`,
      `Pipeline status: ${input.analyseOk ? "succeeded" : "partial / failed"}`,
      `Analysed at: ${input.analysedAt ?? DATA_UNAVAILABLE}`,
    ],
  };
}

export function irdSurfaceTrust(input: {
  ticker?: string | null;
  loaded?: boolean;
  priceDisplay?: string | null;
  mosDisplay?: string | null;
  confidenceDisplay?: string | null;
  recommendationDisplay?: string | null;
  unavailableFieldCount?: number;
  opposingNotes?: string[];
  reportTimestamp?: string | null;
}): SurfaceTrustSummary {
  if (!input.loaded) {
    return emptySurfaceTrust("institutional_research_dashboard", {
      auditNote: input.ticker
        ? `Audit: ${input.ticker} awaiting RS-001…RS-010 load.`
        : "Audit: enter a ticker to inspect /api/v1/analyse.",
    });
  }
  const missing = input.unavailableFieldCount ?? 0;
  const confidenceLevel = parseConfidenceLevel(input.confidenceDisplay);
  return {
    surface: "institutional_research_dashboard",
    confidenceLevel,
    evidence: {
      label: `Evidence: ${Math.max(0, 5 - missing)}/5 executive fields populated`,
      missingDataPenalty:
        missing > 0 ? `${missing} core field(s) unavailable` : "none",
    },
    layers: [
      {
        id: "observed",
        title: "1 · Observed Facts",
        presence: input.priceDisplay && input.priceDisplay !== DATA_UNAVAILABLE ? "available" : "partial",
        summary: `Market price: ${input.priceDisplay ?? DATA_UNAVAILABLE}`,
      },
      {
        id: "analysis",
        title: "2 · Analysis",
        presence: input.mosDisplay && input.mosDisplay !== DATA_UNAVAILABLE ? "available" : "partial",
        summary: `Margin of safety: ${input.mosDisplay ?? DATA_UNAVAILABLE}`,
      },
      {
        id: "inference",
        title: "3 · Inference",
        presence: confidenceLevel === "unavailable" ? "partial" : "available",
        summary: `Confidence: ${input.confidenceDisplay ?? DATA_UNAVAILABLE}`,
      },
      {
        id: "recommendation",
        title: "4 · Recommendation (Research Mode)",
        presence:
          input.recommendationDisplay &&
          input.recommendationDisplay !== DATA_UNAVAILABLE
            ? "available"
            : "unavailable",
        summary: input.recommendationDisplay ?? DATA_UNAVAILABLE,
      },
    ],
    contradictoryEvidence: (input.opposingNotes ?? []).filter(Boolean),
    auditTrail: [
      `Surface: Institutional Research Dashboard (${input.ticker ?? "none"})`,
      `Unavailable executive fields: ${missing}`,
      ...(input.reportTimestamp ? [`Report timestamp: ${input.reportTimestamp}`] : []),
    ],
  };
}

export function portfolioSurfaceTrust(input: {
  holdingsCount: number;
  researchCovered?: number;
  researchTotal?: number;
  intelStatus?: string;
  confidenceDisplay?: string | null;
  opposingNotes?: string[];
}): SurfaceTrustSummary {
  const total = input.researchTotal ?? input.holdingsCount;
  const covered = input.researchCovered ?? 0;
  const hasHoldings = input.holdingsCount > 0;
  const confidenceLevel = parseConfidenceLevel(input.confidenceDisplay);
  return {
    surface: "portfolio_intelligence",
    confidenceLevel,
    evidence: {
      label: hasHoldings
        ? `Session holdings: ${input.holdingsCount} · Research linked: ${covered}/${total}`
        : "No holdings in current session",
      missingDataPenalty: hasHoldings && covered < total ? "Incomplete research coverage" : "none",
    },
    layers: [
      {
        id: "observed",
        title: "1 · Observed Facts",
        presence: hasHoldings ? "available" : "unavailable",
        summary: hasHoldings
          ? `${input.holdingsCount} holding(s) in browser session.`
          : DATA_UNAVAILABLE,
      },
      {
        id: "analysis",
        title: "2 · Analysis",
        presence: input.intelStatus === "ready" ? "available" : hasHoldings ? "partial" : "unavailable",
        summary:
          input.intelStatus === "ready"
            ? "Backed by /api/v1/portfolio/intelligence."
            : "Session breakdown only — live market returns unavailable.",
      },
      {
        id: "inference",
        title: "3 · Inference",
        presence: confidenceLevel === "unavailable" ? "unavailable" : "partial",
        summary: input.confidenceDisplay ?? DATA_UNAVAILABLE,
      },
      {
        id: "recommendation",
        title: "4 · Recommendation (Research Mode)",
        presence: "unavailable",
        summary: "Portfolio surface does not issue trade orders.",
      },
    ],
    contradictoryEvidence: (input.opposingNotes ?? []).filter(Boolean),
    auditTrail: [
      `Holdings: ${input.holdingsCount}`,
      `Intelligence feed: ${input.intelStatus ?? "idle"}`,
    ],
  };
}

export function dashboardSurfaceTrust(input: {
  widgetCount?: number;
  note?: string;
  confidenceDisplay?: string | null;
  opposingNotes?: string[];
  [key: string]: unknown;
}): SurfaceTrustSummary {
  const count = input.widgetCount ?? 0;
  const confidenceLevel = parseConfidenceLevel(input.confidenceDisplay);
  return {
    surface: "dashboard",
    confidenceLevel,
    evidence: {
      label: `Dashboard widgets active: ${count}`,
      missingDataPenalty: count > 0 ? "none" : "Awaiting authenticated feeds",
    },
    layers: [
      {
        id: "observed",
        title: "1 · Observed Facts",
        presence: count > 0 ? "available" : "partial",
        summary: input.note ?? `${count} surface item(s) loaded from /api/v1.`,
      },
      {
        id: "analysis",
        title: "2 · Analysis",
        presence: count > 0 ? "partial" : "unavailable",
        summary: count > 0 ? "Aggregated server read-models only." : DATA_UNAVAILABLE,
      },
      {
        id: "inference",
        title: "3 · Inference",
        presence: confidenceLevel === "unavailable" ? "unavailable" : "available",
        summary: input.confidenceDisplay ?? DATA_UNAVAILABLE,
      },
      {
        id: "recommendation",
        title: "4 · Recommendation (Research Mode)",
        presence: "unavailable",
        summary: "Open Company Analysis or Research for security-level Research Mode conclusions.",
      },
    ],
    contradictoryEvidence: (input.opposingNotes ?? []).filter(Boolean),
    auditTrail: [
      input.note ?? `Widgets loaded: ${count}`,
    ],
  };
}
