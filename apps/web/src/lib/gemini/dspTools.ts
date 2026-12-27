/**
 * Deterministic DSP Backend Function-Calling Tools for Gemini Interactions API.
 *
 * Allows Gemini models to query DSP AI Indicator's existing FastAPI backend
 * endpoints (`market/quote`, `analyze/company`, and deterministic multi-asset
 * classification) rather than inventing financial figures, prices, ratios,
 * scores, or valuations.
 *
 * Security & Integrity Rules:
 * - Forwards ONLY the caller's existing Authorization / Cookie / CSRF headers
 *   to DSP's configured FastAPI backend (`env.apiBaseUrl` / `BACKEND`).
 * - Never fabricates missing prices, currencies, or scores; propagates backend
 *   unavailability or unauthenticated responses honestly as tool errors.
 * - Strictly validates ticker symbols via `sanitizeSymbolContext`.
 */

import { buildApiUrl, env } from "@/lib/env";
import { sanitizeSymbolContext } from "@/lib/gemini/serverClient";
import {
  buildDetailedDspStages,
  classifyInstrumentClass,
  type ResearchInstrumentClass,
} from "@/lib/research/researchProgress";

export interface DspFunctionToolDeclaration {
  type: "function";
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export const DSP_FUNCTION_TOOL_DECLARATIONS: DspFunctionToolDeclaration[] = [
  {
    type: "function",
    name: "classify_dsp_instrument",
    description:
      "Deterministically classify a security into its DSP instrument class (equity, bank_nbfc, reit_invit, mutual_fund, etf, or fixed_income) and return the applicable valuation methodology so non-industrial securities never receive industrial DCF.",
    parameters: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Optional ticker symbol, e.g. TCS, HDFCBANK, EMBASSY, NIFTYBEES.",
        },
        companyName: {
          type: "string",
          description: "Full security, fund, REIT, or bond name.",
        },
        sector: {
          type: "string",
          description: "Sector or industry label if known, e.g. Banking, IT Services.",
        },
      },
      required: ["companyName"],
    },
  },
  {
    type: "function",
    name: "get_dsp_market_quote",
    description:
      "Retrieve the verified market quote, currency, exchange, and data provenance for a ticker from DSP AI Indicator's FastAPI market data service. Always use this before citing a live price.",
    parameters: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Ticker symbol (e.g. TCS, INFY, HDFCBANK, AAPL).",
        },
      },
      required: ["symbol"],
    },
  },
  {
    type: "function",
    name: "get_dsp_company_analysis",
    description:
      "Retrieve deterministic DSP AI Indicator company analysis, Financial Health Score, valuation summary, and limitations from DSP's FastAPI analytical backend. Never fabricate ratios or scores if this backend returns unavailable.",
    parameters: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description: "Ticker symbol (e.g. TCS, INFY, HDFCBANK).",
        },
      },
      required: ["symbol"],
    },
  },
];

export interface DspToolExecutionResult {
  ok: boolean;
  tool: string;
  source: "dsp_deterministic_classifier" | "dsp_fastapi_backend";
  syntheticPreview?: boolean;
  verified: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

const METHODOLOGY_BY_CLASS: Record<ResearchInstrumentClass, string> = {
  equity:
    "DSP Financial Health Score (/100), ROE/ROCE, free-cash-flow conversion, forensic accounting, DCF & peer multiples.",
  bank_nbfc:
    "Banking/NBFC framework: NIM, GNPA/NNPA, CASA, CAR, ROA/ROE, P/B & Residual Income (no industrial FCFF DCF or EV/EBITDA).",
  reit_invit:
    "REIT/InvIT framework: NDCF, distribution yield, occupancy, WALE, LTV, and NAV premium/discount (no industrial DCF).",
  mutual_fund:
    "Mutual Fund framework: rolling returns vs benchmark, expense ratio, alpha/Sharpe/Sortino, portfolio overlap & AMC stewardship.",
  etf: "ETF framework: tracking error, expense ratio, NAV vs market price premium/discount, liquidity & index replication.",
  fixed_income:
    "Fixed Income framework: YTM, modified duration, credit rating/covenant quality, spread vs G-Sec benchmark, and reinvestment risk.",
};

function resolveServerFastApiBaseUrl(): string {
  const explicitBackend = (process.env.BACKEND || "").trim();
  if (explicitBackend && /^https?:\/\//i.test(explicitBackend)) {
    return explicitBackend;
  }
  const base = env.apiBaseUrl;
  if (base.startsWith("/")) {
    return `http://127.0.0.1:${process.env.PORT || "3000"}${base}`;
  }
  return base;
}

function forwardCallerAuthHeaders(request: Request): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const auth = request.headers.get("authorization");
  if (auth) headers.Authorization = auth;
  const cookie = request.headers.get("cookie");
  if (cookie) headers.Cookie = cookie;
  const csrf = request.headers.get("x-csrf-token");
  if (csrf) headers["X-CSRF-Token"] = csrf;
  return headers;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 12_000,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let body: Record<string, unknown> | null = null;
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>;
        }
      } catch {
        body = { raw: text.slice(0, 300) };
      }
    }
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

export async function executeDspFunctionTool(
  toolName: string,
  args: Record<string, unknown> | undefined,
  request: Request,
): Promise<DspToolExecutionResult> {
  const safeArgs = args && typeof args === "object" ? args : {};

  if (toolName === "classify_dsp_instrument") {
    const symbol = sanitizeSymbolContext(safeArgs.symbol);
    const companyName =
      typeof safeArgs.companyName === "string"
        ? safeArgs.companyName.trim().slice(0, 160)
        : undefined;
    const sector =
      typeof safeArgs.sector === "string"
        ? safeArgs.sector.trim().slice(0, 100)
        : undefined;

    const instrumentClass = classifyInstrumentClass({
      symbol: symbol ?? undefined,
      companyName,
      sector,
    });
    const stages = buildDetailedDspStages({
      status: "completed",
      symbol: symbol ?? undefined,
      companyName,
      sector,
    }).map((s) => ({ id: s.id, label: s.label, detail: s.detail }));

    return {
      ok: true,
      tool: toolName,
      source: "dsp_deterministic_classifier",
      verified: true,
      data: {
        symbol,
        companyName: companyName ?? null,
        instrumentClass,
        applicableMethodology: METHODOLOGY_BY_CLASS[instrumentClass],
        industrialDcfApplicable: instrumentClass === "equity",
        stages,
      },
    };
  }

  if (toolName === "get_dsp_market_quote") {
    const symbol = sanitizeSymbolContext(safeArgs.symbol);
    if (!symbol) {
      return {
        ok: false,
        tool: toolName,
        source: "dsp_fastapi_backend",
        verified: false,
        error: "Invalid or missing ticker symbol.",
      };
    }

    const url = buildApiUrl(
      `/market/quote?symbol=${encodeURIComponent(symbol)}`,
      resolveServerFastApiBaseUrl(),
    );
    try {
      const { status, body } = await fetchJsonWithTimeout(url, {
        method: "GET",
        headers: forwardCallerAuthHeaders(request),
      });
      if (status < 200 || status >= 300 || !body) {
        return {
          ok: false,
          tool: toolName,
          source: "dsp_fastapi_backend",
          verified: false,
          error: `DSP market quote endpoint returned HTTP ${status}. Do not fabricate prices.`,
        };
      }
      const syntheticPreview = Boolean(body.synthetic_preview);
      const fields =
        body.fields && typeof body.fields === "object"
          ? (body.fields as Record<string, unknown>)
          : {};
      const identity =
        body.identity && typeof body.identity === "object"
          ? (body.identity as Record<string, unknown>)
          : {};
      const rawCurrency =
        (typeof body.currency === "string" && body.currency.trim()) ||
        (typeof identity.currency === "string" && identity.currency.trim()) ||
        (typeof fields.currency === "string" && fields.currency.trim()) ||
        "";
      const currency = rawCurrency ? rawCurrency.toUpperCase() : "(currency unverified)";
      return {
        ok: true,
        tool: toolName,
        source: "dsp_fastapi_backend",
        syntheticPreview,
        verified: !syntheticPreview && Boolean(body.available),
        data: {
          symbol,
          currency,
          fields,
          provenance: body.provenance ?? null,
          warning: syntheticPreview
            ? "Isolated synthetic preview fixture — NOT live market data."
            : undefined,
        },
      };
    } catch (err) {
      return {
        ok: false,
        tool: toolName,
        source: "dsp_fastapi_backend",
        verified: false,
        error:
          err instanceof Error
            ? `DSP market quote unavailable: ${err.message}`
            : "DSP market quote service unavailable.",
      };
    }
  }

  if (toolName === "get_dsp_company_analysis") {
    const symbol = sanitizeSymbolContext(safeArgs.symbol);
    if (!symbol) {
      return {
        ok: false,
        tool: toolName,
        source: "dsp_fastapi_backend",
        verified: false,
        error: "Invalid or missing ticker symbol.",
      };
    }

    const url = buildApiUrl("/analyze/company", resolveServerFastApiBaseUrl());
    try {
      const { status, body } = await fetchJsonWithTimeout(url, {
        method: "POST",
        headers: forwardCallerAuthHeaders(request),
        body: JSON.stringify({ symbol }),
      });
      if (status < 200 || status >= 300 || !body) {
        return {
          ok: false,
          tool: toolName,
          source: "dsp_fastapi_backend",
          verified: false,
          error: `DSP company analysis endpoint returned HTTP ${status}. Do not fabricate scores or valuations.`,
        };
      }
      const capability = String(body.capability ?? "");
      const syntheticPreview =
        Boolean(body.synthetic_preview) ||
        capability.toLowerCase().includes("synthetic preview") ||
        String(body.platform_version ?? "").toLowerCase().includes("preview");
      return {
        ok: true,
        tool: toolName,
        source: "dsp_fastapi_backend",
        syntheticPreview,
        verified: !syntheticPreview && Boolean(body.ok),
        data: {
          symbol,
          identity: body.identity ?? null,
          market: body.market ?? null,
          payload: body.payload ?? body.analysis ?? null,
          limitations: Array.isArray(body.limitations) ? body.limitations : [],
          warning: syntheticPreview
            ? "Isolated synthetic preview fixture — connect live FastAPI backend for verified DSP scoring."
            : undefined,
        },
      };
    } catch (err) {
      return {
        ok: false,
        tool: toolName,
        source: "dsp_fastapi_backend",
        verified: false,
        error:
          err instanceof Error
            ? `DSP company analysis unavailable: ${err.message}`
            : "DSP company analysis service unavailable.",
      };
    }
  }

  return {
    ok: false,
    tool: toolName,
    source: "dsp_fastapi_backend",
    verified: false,
    error: `Unknown or unauthorized tool: ${toolName}`,
  };
}
