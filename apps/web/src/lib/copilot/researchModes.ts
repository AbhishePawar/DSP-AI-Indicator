/**
 * Capability-aware research modes for the DSP conversational workspace.
 *
 * Maps user-facing research modes strictly to verified existing DSP actions:
 *  - Complete DSP Analysis -> authoritative /analysis?mode=full&intent=dsp_indicator
 *  - Supported chat modes -> existing POST /api/v1/copilot/chat mode contracts
 *  - Capability-gated modes -> enabled ONLY when confirmed by GET /api/v1/capabilities
 *
 * Presentation & orchestration metadata only — zero client-side financial scoring.
 */

import { buildAnalysisUrl } from "@/lib/analysis/intents";
import type { CapabilitiesResponse } from "@/lib/api/compositionTypes";
import type { ResearchCategory } from "./researchRecipes";

export type ResearchModeId =
  | "complete_dsp"
  | "quick"
  | "deep"
  | "buffett"
  | "dcf"
  | "compare"
  | "custom"
  | "technical"
  | "screening"
  | "backtesting";

export type ResearchModeKind = "navigate_analysis" | "copilot" | "capability_gated";

export type ResearchModeDefinition = {
  id: ResearchModeId;
  label: string;
  shortLabel: string;
  description: string;
  kind: ResearchModeKind;
  /** Backend Copilot 2.0 mode parameter sent to POST /api/v1/copilot/chat. */
  copilotMode?: string;
  /** Whether to set buffett_mode=true on the Copilot 2.0 request. */
  buffettMode?: boolean;
  /**
   * Tokens checked (case-insensitive substring match) against
   * CapabilitiesResponse.analytical_modules / platform_capabilities.
   * Modes with tokens listed remain disabled until verified by the backend.
   */
  requiredCapabilities?: readonly string[];
  unavailableReason?: string;
};

export type ResolvedResearchMode = ResearchModeDefinition & {
  available: boolean;
  statusLabel: string | null;
};

export const RESEARCH_MODES: readonly ResearchModeDefinition[] = [
  {
    id: "complete_dsp",
    label: "Complete DSP Analysis",
    shortLabel: "Complete DSP",
    description:
      "Authoritative full DSP protocol: Financial Health, Business Quality, Moat, DCF Valuation, Investment Committee, and verified evidence.",
    kind: "navigate_analysis",
  },
  {
    id: "quick",
    label: "Quick Research",
    shortLabel: "Quick",
    description: "Concise company synthesis grounded in available DSP research packs.",
    kind: "copilot",
    copilotMode: "company",
  },
  {
    id: "deep",
    label: "Deep Research",
    shortLabel: "Deep",
    description: "Structured institutional research memo covering business, financials, and risks.",
    kind: "copilot",
    copilotMode: "memo",
  },
  {
    id: "buffett",
    label: "Buffett Analysis",
    shortLabel: "Buffett",
    description: "DSP Buffett-style moat, management quality, owner earnings, and capital allocation.",
    kind: "copilot",
    copilotMode: "buffett",
    buffettMode: true,
  },
  {
    id: "dcf",
    label: "DCF Valuation",
    shortLabel: "DCF",
    description: "Intrinsic value, margin of safety, assumptions, and valuation eligibility checks.",
    kind: "copilot",
    copilotMode: "valuation",
  },
  {
    id: "compare",
    label: "Company Comparison",
    shortLabel: "Compare",
    description: "Side-by-side comparison across matched periods, currency, and accounting basis.",
    kind: "copilot",
    copilotMode: "comparison",
  },
  {
    id: "custom",
    label: "Custom Research",
    shortLabel: "Custom",
    description: "Open evidence-aware financial question routed through available DSP tools.",
    kind: "copilot",
  },
  {
    id: "technical",
    label: "Technical Analysis",
    shortLabel: "Technical",
    description: "Timestamped price action and indicators kept distinct from fundamental scores.",
    kind: "capability_gated",
    copilotMode: "technical",
    requiredCapabilities: ["technical_analysis", "signal_engine", "technical_indicators"],
    unavailableReason: "Upcoming — requires verified technical analysis capability from backend.",
  },
  {
    id: "screening",
    label: "Financial Screening",
    shortLabel: "Screening",
    description: "Natural-language screening over the verified security universe.",
    kind: "capability_gated",
    copilotMode: "screening",
    requiredCapabilities: ["nl_screening", "conversational_screening", "screener_copilot"],
    unavailableReason: "Upcoming in chat — use Explore → Screening for structured filters.",
  },
  {
    id: "backtesting",
    label: "Backtesting",
    shortLabel: "Backtest",
    description: "Rule-based historical strategy verification with point-in-time bias controls.",
    kind: "capability_gated",
    copilotMode: "backtest",
    requiredCapabilities: ["strategy_backtest", "backtesting_engine", "backtest"],
    unavailableReason: "Upcoming — requires verified point-in-time backtesting engine.",
  },
] as const;

function collectCapabilityTokens(
  capabilities?: Partial<CapabilitiesResponse> | null,
): string[] {
  if (!capabilities) return [];
  return [
    ...(capabilities.analytical_modules ?? []),
    ...(capabilities.platform_capabilities ?? []),
    ...(capabilities.pipeline_stages ?? []),
    ...(capabilities.supported_reports ?? []),
  ]
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim().toLowerCase());
}

/**
 * Resolve availability for every research mode strictly from verified backend
 * capability metadata. Never enables unverified modes decoratively.
 */
export function resolveResearchModes(
  capabilities?: Partial<CapabilitiesResponse> | null,
): ResolvedResearchMode[] {
  const tokens = collectCapabilityTokens(capabilities);

  return RESEARCH_MODES.map((mode) => {
    if (mode.kind !== "capability_gated" || !mode.requiredCapabilities?.length) {
      return {
        ...mode,
        available: true,
        statusLabel: null,
      };
    }

    const supported = mode.requiredCapabilities.some((req) => {
      const needle = req.toLowerCase();
      return tokens.some((tok) => tok === needle || tok.includes(needle));
    });

    return {
      ...mode,
      available: supported,
      statusLabel: supported ? null : "Upcoming",
    };
  });
}

export function getResearchMode(id: ResearchModeId): ResearchModeDefinition {
  return RESEARCH_MODES.find((m) => m.id === id) ?? RESEARCH_MODES[6]!;
}

/**
 * Canonical navigation helper for the flagship Complete DSP Analysis entry point.
 * Always delegates to the authoritative /analysis full DSP protocol route.
 */
export function resolveCompleteDspUrl(symbol?: string | null): string {
  const cleaned = symbol?.trim() ? symbol.trim().toUpperCase() : null;
  return buildAnalysisUrl({ symbol: cleaned, mode: "full" });
}

/** Map a prompt recipe category to the best matching verified conversational mode. */
export function modeForRecipeCategory(category: ResearchCategory): ResearchModeId {
  switch (category) {
    case "Companies":
      return "deep";
    case "Compare":
      return "compare";
    case "Valuation":
      return "dcf";
    default:
      return "custom";
  }
}

const STOP_WORDS = new Set([
  "DSP",
  "DCF",
  "ROE",
  "ROCE",
  "ROA",
  "PAT",
  "FCF",
  "NIM",
  "NPA",
  "GNPA",
  "NNPA",
  "CAGR",
  "EBITDA",
  "PBDIT",
  "INR",
  "USD",
  "NSE",
  "BSE",
  "SEBI",
  "ETF",
  "REIT",
  "INVIT",
  "ISIN",
  "NAV",
  "RSI",
  "MACD",
  "NBFC",
  "AND",
  "FOR",
  "THE",
  "WITH",
  "FROM",
  "INTO",
  "OVER",
  "SHOW",
  "WHAT",
  "WHY",
  "HOW",
]);

/**
 * Conservatively extract a clearly formatted ticker token (e.g. "INFY", "TCS.NS",
 * "HDFCBANK") from a short ticker input or prompt when no session symbol is loaded.
 * Returns null rather than guessing when ambiguous.
 */
export function extractCandidateSymbol(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9&._-]{2,15}$/.test(trimmed) && !STOP_WORDS.has(trimmed.toUpperCase())) {
    return trimmed.toUpperCase();
  }

  const explicitExchange = trimmed.match(/\b([A-Z0-9&-]{2,12}\.(?:NS|BO))\b/);
  if (explicitExchange?.[1]) {
    return explicitExchange[1].toUpperCase();
  }

  const tokens = trimmed.match(/\b[A-Z]{2,12}\b/g) ?? [];
  for (const token of tokens) {
    if (!STOP_WORDS.has(token)) {
      return token;
    }
  }
  return null;
}
