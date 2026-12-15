import type { AnalyseRequest } from "@/lib/api/compositionTypes";
import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import { SAMPLE_ANALYSE_REQUEST } from "@/lib/intelligence/sampleRequest";

export const ANALYSE_DATA_UNAVAILABLE = "Data unavailable.";

/**
 * Deterministic ACM fixture builder for unit/integration tests only.
 * Never use in production research flows.
 */
export function buildDemoAnalyseRequest(
  ticker: string,
  opts?: {
    company?: string;
    exchange?: string;
    current_market_price?: number;
    intrinsic_value_per_share?: number;
  },
): AnalyseRequest {
  const sym = ticker.trim().toUpperCase() || SAMPLE_ANALYSE_REQUEST.ticker;
  const price =
    opts?.current_market_price ??
    SAMPLE_ANALYSE_REQUEST.valuation_signals?.current_market_price ??
    70;
  const iv =
    opts?.intrinsic_value_per_share ??
    SAMPLE_ANALYSE_REQUEST.valuation_signals?.intrinsic_value_per_share ??
    100;

  return {
    ticker: sym,
    exchange: opts?.exchange ?? SAMPLE_ANALYSE_REQUEST.exchange,
    company: opts?.company ?? SAMPLE_ANALYSE_REQUEST.company,
    financial_statements: structuredClone(
      SAMPLE_ANALYSE_REQUEST.financial_statements,
    ),
    valuation_signals: {
      current_market_price: price,
      intrinsic_value_per_share: iv,
      confidence: SAMPLE_ANALYSE_REQUEST.valuation_signals?.confidence ?? 0.7,
    },
    current_market_price: price,
  };
}

/**
 * Loads authenticated statements/quote checks for the requested ticker without
 * cloning demo ACM financials or injecting client overrides into /api/v1/analyse.
 */
export async function loadAuthenticatedAnalyseRequest(
  ticker: string,
  opts: {
    company?: string;
    exchange?: string;
    loadStatements: () => Promise<FinancialStatementsPayload>;
    loadQuote?: () => Promise<MarketQuotePayload>;
  },
): Promise<AnalyseRequest> {
  const normalized = ticker.trim().toUpperCase();
  if (!normalized) {
    throw new Error(ANALYSE_DATA_UNAVAILABLE);
  }

  const [statementsRes, quoteRes] = await Promise.all([
    opts.loadStatements().catch(() => null),
    opts.loadQuote ? opts.loadQuote().catch(() => null) : Promise.resolve(null),
  ]);

  const resolvedCompany =
    opts.company ||
    statementsRes?.identity?.company_name ||
    undefined;
  const resolvedExchange =
    opts.exchange ||
    statementsRes?.identity?.exchange ||
    quoteRes?.exchange ||
    undefined;

  return {
    ticker: normalized,
    ...(resolvedExchange ? { exchange: resolvedExchange } : {}),
    ...(resolvedCompany ? { company: resolvedCompany } : {}),
  };
}
