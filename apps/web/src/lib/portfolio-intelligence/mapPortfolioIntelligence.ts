import type { PortfolioHolding } from "@/lib/portfolio/model";

const UNAVAILABLE = "Data unavailable.";

export type PortfolioIntelligenceView = {
  schemaVersion: string;
  resultId: string;
  linkedResearchCount: string;
  missingResearchCount: string;
  missingResearch: Array<{ symbol: string; message: string }>;
  uniqueSectorCount: number | undefined;
  topHoldings: Array<{ symbol: string; detail: string }>;
  mosAvailableCount: string;
  mosUnavailableCount: string;
  mosPositions: Array<{ symbol: string; marginOfSafety: string }>;
  mosNote: string | null;
  qualityAvailableCount: string;
  qualityUnavailableCount: string;
  qualityPositions: Array<{ symbol: string; detail: string }>;
  qualityNote: string | null;
  riskAvailableCount: string;
  riskPositions: Array<{ symbol: string; detail: string }>;
  riskNote: string | null;
  concentrationNote: string | null;
  rawNotes: string[];
};

export function buildPortfolioIntelligenceRequest(args: {
  portfolioId: string;
  holdings: PortfolioHolding[];
  watchlist: string[];
}) {
  return {
    portfolio: {
      portfolio_id: args.portfolioId,
      holdings: args.holdings.map((h) => ({
        symbol: h.ticker,
        company: h.company,
        sector: h.sector,
        weight: h.allocationPercent,
        research_available: h.researchAvailable,
      })),
    },
    watchlist: {
      symbols: args.watchlist,
    },
    result_id: `pi-${args.portfolioId}-${Date.now()}`,
    created_at: new Date().toISOString(),
  };
}

function asStr(value: unknown, fallback = UNAVAILABLE): string {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
}

export function mapPortfolioIntelligenceResult(response: {
  ok: boolean;
  result?: Record<string, unknown>;
  message?: string | null;
  error?: string;
}): PortfolioIntelligenceView {
  const res = (response.result ?? {}) as Record<string, unknown>;

  const missingRaw = Array.isArray(res.missing_research)
    ? (res.missing_research as Array<Record<string, unknown>>)
    : [];
  const topRaw = Array.isArray(res.top_holdings)
    ? (res.top_holdings as Array<Record<string, unknown>>)
    : [];
  const mosRaw = Array.isArray(res.mos_positions)
    ? (res.mos_positions as Array<Record<string, unknown>>)
    : [];
  const qualityRaw = Array.isArray(res.quality_positions)
    ? (res.quality_positions as Array<Record<string, unknown>>)
    : [];
  const riskRaw = Array.isArray(res.risk_positions)
    ? (res.risk_positions as Array<Record<string, unknown>>)
    : [];
  const notesRaw = Array.isArray(res.notes)
    ? (res.notes as unknown[]).map((n) => String(n))
    : [];

  return {
    schemaVersion: asStr(res.schema_version, "1.0"),
    resultId: asStr(res.result_id),
    linkedResearchCount:
      res.linked_research_count != null
        ? String(res.linked_research_count)
        : UNAVAILABLE,
    missingResearchCount:
      res.missing_research_count != null
        ? String(res.missing_research_count)
        : UNAVAILABLE,
    missingResearch: missingRaw.map((m) => ({
      symbol: asStr(m.symbol ?? m.ticker, "—"),
      message: asStr(m.message ?? m.reason, UNAVAILABLE),
    })),
    uniqueSectorCount:
      typeof res.unique_sector_count === "number"
        ? res.unique_sector_count
        : undefined,
    topHoldings: topRaw.map((h) => ({
      symbol: asStr(h.symbol ?? h.ticker, "—"),
      detail: asStr(
        h.detail ??
          (h.weight != null ? `Weight ${h.weight}%` : undefined),
      ),
    })),
    mosAvailableCount:
      res.mos_available_count != null
        ? String(res.mos_available_count)
        : UNAVAILABLE,
    mosUnavailableCount:
      res.mos_unavailable_count != null
        ? String(res.mos_unavailable_count)
        : UNAVAILABLE,
    mosPositions: mosRaw.map((p) => ({
      symbol: asStr(p.symbol, "—"),
      marginOfSafety: asStr(p.margin_of_safety ?? p.marginOfSafety),
    })),
    mosNote: res.mos_note != null ? String(res.mos_note) : null,
    qualityAvailableCount:
      res.quality_available_count != null
        ? String(res.quality_available_count)
        : UNAVAILABLE,
    qualityUnavailableCount:
      res.quality_unavailable_count != null
        ? String(res.quality_unavailable_count)
        : UNAVAILABLE,
    qualityPositions: qualityRaw.map((p) => ({
      symbol: asStr(p.symbol, "—"),
      detail: asStr(p.detail ?? p.label ?? p.score),
    })),
    qualityNote: res.quality_note != null ? String(res.quality_note) : null,
    riskAvailableCount:
      res.risk_available_count != null
        ? String(res.risk_available_count)
        : UNAVAILABLE,
    riskPositions: riskRaw.map((p) => ({
      symbol: asStr(p.symbol, "—"),
      detail: asStr(p.detail ?? p.level ?? p.risk),
    })),
    riskNote: res.risk_note != null ? String(res.risk_note) : null,
    concentrationNote:
      res.concentration_note != null
        ? String(res.concentration_note)
        : response.message ?? null,
    rawNotes: notesRaw,
  };
}
