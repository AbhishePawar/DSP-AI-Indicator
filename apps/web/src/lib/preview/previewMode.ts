/**
 * Isolated Frontend Preview Mode helpers & clearly labeled synthetic fixtures.
 *
 * Strictly gated by `NEXT_PUBLIC_PREVIEW_MODE=true`. Production builds and
 * deployments leave `NEXT_PUBLIC_PREVIEW_MODE` unset (`false`), preserving all
 * production auth, security, FastAPI/PostgreSQL/Redis/S3 integration, and
 * financial data providers untouched.
 */

import type {
  AnalyseRequest,
  AnalyseResponse,
  ApiResponse,
  AnalyzeCompanyPayload,
  CapabilitiesResponse,
  HealthResponse,
  PlatformInfoResponse,
  ValidateResponse,
  VersionResponse,
} from "@/lib/api/types";
import type {
  CopilotCompleteRequestBody,
  CopilotCompleteResponseBody,
  CopilotProvidersResponseBody,
  CopilotV2RequestBody,
  CopilotV2ResponseBody,
} from "@/lib/api/copilotTypes";
import type { EnterpriseProvidersStatus } from "@/lib/api/enterpriseAuth";
import type { RbacEnvelope, RbacUser } from "@/lib/api/rbacTypes";
import { COOKIE_TOKEN_PLACEHOLDER } from "@/lib/auth/sessionStore";
import type { Session } from "@/lib/auth/types";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import { composeCopilotAnswer } from "@/lib/copilot/placeholderAnswers";
import { SAMPLE_ANALYSE_REQUEST } from "@/lib/intelligence/sampleRequest";
import { seedQuoteForTicker } from "@/lib/market/quoteService";

import { isLoopbackPort8000Url } from "@/lib/env";

export const PREVIEW_LIMITATION =
  "Synthetic preview fixture — test data only. Not live market data, financial filings, investment advice, or production authentication.";

export function isPreviewMode(): boolean {
  return process.env.NEXT_PUBLIC_PREVIEW_MODE === "true";
}

/**
 * Server-side guard for the preview `/api/v1/[...path]` route handler.
 * Active ONLY when `NEXT_PUBLIC_PREVIEW_MODE=true` and no external backend
 * URL (`BACKEND` or non-preview `NEXT_PUBLIC_API_BASE_URL`) is configured.
 *
 * In non-production dev containers where a colliding loopback port-8000 URL
 * is injected into the environment, isolated dev preview safely takes precedence
 * so requests do not collide with container control-plane services or route
 * dev traffic to production. Production builds remain strictly fail-closed.
 */
export function isServerPreviewApiEnabled(): boolean {
  if (!isPreviewMode()) return false;
  const rewriteBackend = (process.env.BACKEND || "").trim();
  if (rewriteBackend) return false;
  const publicBase = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim();
  if (!publicBase || publicBase.startsWith("/")) return true;
  if (process.env.NODE_ENV !== "production" && isLoopbackPort8000Url(publicBase)) {
    return true;
  }
  return false;
}

export function createPreviewSession(): Session {
  return {
    accessToken: COOKIE_TOKEN_PLACEHOLDER,
    refreshToken: null,
    tokenType: "bearer",
    role: "read_only",
    roles: ["read_only", "research_analyst"],
    permissions: ["read_research", "view_portfolio", "use_copilot"],
    subject: "preview-analyst",
    username: "preview-analyst",
    displayName: "Preview Analyst (Synthetic)",
    email: "preview@example.invalid",
    authMethod: "preview",
    sessionId: "preview-session-local",
    issuedAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    rememberMe: false,
  };
}

function findCatalogueCompany(symbolRaw: string) {
  const sym = symbolRaw.trim().toUpperCase();
  return (
    COMPANY_CATALOGUE.find((c) => c.ticker.toUpperCase() === sym) ?? {
      name: sym === "ACM" ? SAMPLE_ANALYSE_REQUEST.company ?? "Acme Research Corp" : `${sym} (Synthetic Preview)`,
      ticker: sym,
      exchange: sym === "ACM" ? "NYSE" : "NSE",
      sector: "Synthetic Preview Sector",
      industry: "Synthetic Preview Industry",
      marketCap: "Large Cap",
      marketCapBucket: "large" as const,
      researchAvailable: true,
      featured: false,
      screening: {
        roe: 0.22,
        roce: 0.24,
        debtToEquity: 0.25,
        revenueGrowth: 0.11,
        profitGrowth: 0.13,
        dividend: true,
        style: "blend" as const,
        quality: "high" as const,
      },
    }
  );
}

export function buildPreviewHealth(): HealthResponse {
  return {
    status: "preview",
    ready: true,
    api_version: "v1",
    platform_version: "2.0.0-rc.1 (synthetic preview)",
    pipeline_version: "preview-fixture",
    repository_version: "2.0.0-rc.1",
    checks: [
      {
        name: "preview_mode",
        status: "ok",
        message: "Isolated frontend preview active using synthetic fixtures.",
      },
      {
        name: "live_fastapi_backend",
        status: "skipped",
        message:
          "Isolated development preview active; FastAPI traffic is not routed to production.",
      },
    ],
    limitations: [PREVIEW_LIMITATION],
  };
}

export function buildPreviewPlatformInfo(): PlatformInfoResponse {
  return {
    name: "DSP AI Indicator (Synthetic Preview)",
    version: "2.0.0-rc.1",
    status: "preview",
    environment: "preview",
    capabilities: [
      "synthetic_company_analysis",
      "offline_market_quotes",
      "deterministic_copilot",
      "synthetic_portfolio_intelligence",
    ],
    registered_services: ["preview_fixture_adapter"],
    generated_at: new Date().toISOString(),
    notes: [PREVIEW_LIMITATION],
    api_version: "v1",
  };
}

export function buildPreviewVersion(): VersionResponse {
  return {
    api_version: "v1",
    api_package_version: "2.0.0-rc.1-preview",
    platform_version: "2.0.0-rc.1-preview",
    pipeline_version: "preview-fixture",
    docs_version: "2.0.0-rc.1",
    package_versions: {
      preview_fixtures: "1.0.0",
    },
  };
}

export function buildPreviewCapabilities(): CapabilitiesResponse {
  return {
    analytical_modules: [
      "financial_analysis_preview",
      "business_quality_preview",
      "valuation_preview",
      "risk_preview",
    ],
    supported_reports: ["synthetic_decision_pack", "json"],
    pipeline_stages: [
      "financial",
      "business_quality_aggregator",
      "valuation",
      "investment_recommendation",
      "investment_committee",
    ],
    pipeline_version: "preview-fixture",
    platform_version: "2.0.0-rc.1-preview",
    api_version: "v1",
    package_versions: { preview_fixtures: "1.0.0" },
    platform_capabilities: ["synthetic_preview_mode"],
  };
}

export function buildPreviewAuthSession() {
  const session = createPreviewSession();
  return {
    ok: true,
    capability: "auth_session_preview",
    payload: {
      authenticated: true,
      cookie_auth: true,
      preview_mode: true,
      synthetic: true,
      csrf_token: "preview-csrf-token",
      session_id: session.sessionId,
      user: {
        user_id: session.subject,
        username: session.username,
        display_name: session.displayName,
        email: session.email,
        roles: session.roles,
        permissions: session.permissions,
      },
    },
    limitations: [PREVIEW_LIMITATION],
    errors: [],
    api_version: "v1",
    platform_version: "2.0.0-rc.1-preview",
  };
}

export function buildPreviewEnterpriseProviders(): RbacEnvelope<EnterpriseProvidersStatus> {
  return {
    ok: true,
    result: {
      oauth: [],
      sms: {
        provider: "preview",
        available: false,
        status: "unavailable",
        message: "Disabled in synthetic frontend preview mode.",
      },
      magic_link: {
        available: false,
        status: "coming_soon",
        message: "Disabled in synthetic frontend preview mode.",
      },
      mfa: {
        enabled: false,
        totp_available: false,
        webauthn_available: false,
        reserved_routes: [],
        message: "MFA is disabled in synthetic preview mode.",
      },
    },
    message: PREVIEW_LIMITATION,
  };
}

export function buildPreviewRbacMe(): RbacEnvelope<RbacUser> {
  const session = createPreviewSession();
  return {
    ok: true,
    result: {
      user_id: session.subject,
      username: session.username,
      email: session.email ?? "preview@example.invalid",
      display_name: session.displayName,
      status: "active",
      created_at: session.issuedAt,
      updated_at: session.issuedAt,
      last_login: session.issuedAt,
      roles: session.roles,
    },
    message: PREVIEW_LIMITATION,
  };
}

export function buildPreviewAnalyzeCompany(
  symbolRaw: string,
  start?: string,
  end?: string,
): ApiResponse<AnalyzeCompanyPayload> {
  const symbol = (symbolRaw || SAMPLE_ANALYSE_REQUEST.ticker).trim().toUpperCase();
  const company = findCatalogueCompany(symbol);
  const quote = seedQuoteForTicker(symbol);
  const now = new Date().toISOString();
  const reportId = `preview-${symbol.toLowerCase()}-${start || "1y"}-${end || "now"}`;

  return {
    ok: true,
    capability: "analyze_company (synthetic preview)",
    payload: {
      report_id: reportId,
      result: {
        symbol,
        action: "hold",
        conviction: 0.68,
        generated_at: now,
        time_horizon: "Long-term (Synthetic Preview)",
        margin_of_safety: "6.0% (synthetic fixture)",
        valuation_summary:
          "Synthetic preview valuation placeholder. Connect FastAPI backend for live DCF & peer multiples.",
        rationale: `Synthetic test fixture for ${company.name} (${symbol}). Offline quote seed ${quote.currency} ${quote.currentPrice}; ROE ${(company.screening.roe * 100).toFixed(1)}%, ROCE ${(company.screening.roce * 100).toFixed(1)}%. Connect the FastAPI backend for live verified filings and analysis.`,
        instrument: {
          symbol,
          name: company.name,
          sector: company.sector,
          industry: company.industry,
          exchange: company.exchange,
        },
        market: {
          current_price: quote.currentPrice,
          previous_close: quote.previousClose,
          market_cap: quote.marketCap,
          week_52_high: quote.week52High,
          week_52_low: quote.week52Low,
          currency: quote.currency,
          source: "offline",
          synthetic_preview: true,
        },
      },
    },
    limitations: [PREVIEW_LIMITATION],
    errors: [],
    api_version: "v1",
    platform_version: "2.0.0-rc.1-preview",
  };
}

export function buildPreviewAnalyseResponse(body: Partial<AnalyseRequest>): AnalyseResponse {
  const ticker = (body.ticker || SAMPLE_ANALYSE_REQUEST.ticker).trim().toUpperCase();
  const company = findCatalogueCompany(ticker);
  const quote = seedQuoteForTicker(ticker);
  const analysisId = `preview-analysis-${ticker.toLowerCase()}`;

  return {
    ok: true,
    capability: "analyse (synthetic preview)",
    api_version: "v1",
    platform_version: "2.0.0-rc.1-preview",
    pipeline_version: "preview-fixture",
    correlation_id: `preview-corr-${ticker.toLowerCase()}`,
    analysis_id: analysisId,
    audit_reference: `PREVIEW-${ticker}-SYNTHETIC`,
    provenance_persisted: false,
    limitations: [PREVIEW_LIMITATION],
    errors: [],
    payload: {
      ok: true,
      has_financial_analysis: true,
      has_valuation: true,
      has_business_quality: true,
      has_investment_recommendation: false,
      has_investment_committee: true,
      metadata: {
        pipeline_version: "preview-fixture",
        platform_version: "2.0.0-rc.1-preview",
        ok: true,
        evidence_counts: {
          synthetic_fixtures: 3,
          filings: 0,
          market_data: 1,
        },
        confidence_summary: { overall: 0.68 },
        warnings: [PREVIEW_LIMITATION],
        total_elapsed_ms: 12,
      },
      stage_summaries: [
        {
          stage: "financial",
          status: "ok",
          has_result: true,
          score: 7.4,
          label: "Synthetic Fixture",
          decision: "Research Only (Preview)",
          confidence: 0.68,
          warnings: [PREVIEW_LIMITATION],
        },
        {
          stage: "business_quality_aggregator",
          status: "ok",
          has_result: true,
          score: 7.6,
          label: "Synthetic Fixture",
          decision: company.screening.quality === "high" ? "High quality (fixture)" : "Moderate (fixture)",
          confidence: 0.7,
        },
        {
          stage: "valuation",
          status: "ok",
          has_result: true,
          score: 6.5,
          label: "Synthetic Fixture",
          decision: `Seed price ${quote.currency} ${quote.currentPrice}`,
          confidence: 0.62,
        },
        {
          stage: "investment_committee",
          status: "ok",
          has_result: true,
          score: 7.0,
          label: "Synthetic Fixture",
          decision: "Hold (Preview Fixture)",
          confidence: 0.68,
        },
      ],
      recommendation_summary: {
        decision: "Hold (Synthetic Preview)",
        recommendation: "Hold",
        confidence: 0.68,
        score: 7.2,
        label: "Synthetic Preview Fixture",
        margin_of_safety: 0.06,
        rationale: `Synthetic test fixture for ${company.name} (${ticker}) — connect FastAPI backend for live analysis.`,
      },
      committee_summary: {
        decision: "Hold (Synthetic Preview)",
        consensus: "Synthetic preview consensus fixture",
        confidence: 0.68,
        rationale: PREVIEW_LIMITATION,
      },
      limitations: [PREVIEW_LIMITATION],
      errors: [],
    },
  };
}

export function buildPreviewValidate(body: Partial<AnalyseRequest>): ValidateResponse {
  const ticker = (body.ticker || "").trim();
  return {
    ok: Boolean(ticker),
    valid: Boolean(ticker),
    errors: ticker ? [] : ["Ticker is required"],
    warnings: [PREVIEW_LIMITATION],
    api_version: "v1",
  };
}

export function buildPreviewMarketQuote(tickerRaw: string) {
  const ticker = (tickerRaw || "AAPL").trim().toUpperCase();
  const quote = seedQuoteForTicker(ticker);
  const company = findCatalogueCompany(ticker);
  return {
    ok: true,
    available: true,
    authenticated: true,
    synthetic_preview: true,
    symbol: quote.ticker,
    identity: {
      symbol: quote.ticker,
      exchange: company.exchange,
      company_name: company.name,
      currency: quote.currency,
    },
    fields: {
      current_price: quote.currentPrice,
      previous_close: quote.previousClose,
      market_cap: quote.marketCap,
      volume: quote.volume,
      week_52_high: quote.week52High,
      week_52_low: quote.week52Low,
      currency: quote.currency,
      as_of: quote.lastUpdated,
      source: "offline",
    },
    provenance: {
      provider_id: "offline_preview_seed",
      provider_name: "Offline Preview Quote Fixture (Synthetic)",
      source_type: "synthetic_fixture",
      retrieved_at: quote.lastUpdated,
      as_of: quote.lastUpdated,
      cache_hit: false,
      auth_mode: "preview",
    },
    message: PREVIEW_LIMITATION,
  };
}

export function buildPreviewCopilotComplete(
  body: CopilotCompleteRequestBody,
): CopilotCompleteResponseBody {
  const composed = composeCopilotAnswer(body.question_id, {
    request: body.request,
    response: body.response,
    freeform: body.freeform,
    secondaryRequest: body.secondary_request ?? null,
    secondaryResponse: body.secondary_response ?? null,
    lastIntent: body.last_intent ?? undefined,
  });

  return {
    content: composed.content,
    citations: composed.citations,
    intent: composed.intent,
    unavailable: composed.unavailable,
    provider_id: "deterministic-preview",
    limitations: [PREVIEW_LIMITATION],
  };
}

export function buildPreviewCopilotV2(body: CopilotV2RequestBody): CopilotV2ResponseBody {
  const symbol = (body.symbol || "TCS").trim().toUpperCase();
  const question = body.message || body.user_text || `Overview for ${symbol}`;
  const previewAnalyse = buildPreviewAnalyseResponse({ ticker: symbol });
  const composed = composeCopilotAnswer("freeform", {
    request: { ...SAMPLE_ANALYSE_REQUEST, ticker: symbol },
    response: previewAnalyse,
    freeform: question,
  });

  return {
    ok: true,
    result: {
      response_id: `preview-copilot-${Date.now()}`,
      conversation_id: body.conversation_id || "preview-conv-1",
      created_at: new Date().toISOString(),
      intent: composed.intent,
      answer: `${composed.content}\n\n[Notice: ${PREVIEW_LIMITATION}]`,
      unavailable: false,
      sources: [
        {
          engine: "deterministic_preview",
          detail: `Synthetic preview response for ${symbol}`,
          note: PREVIEW_LIMITATION,
        },
      ],
      suggested_questions: [
        { id: "explain_risk", label: "Explain the key risks" },
        { id: "explain_valuation", label: "Show valuation assumptions" },
      ],
      provenance: {
        preview_mode: true,
        synthetic: true,
      },
    },
    message: PREVIEW_LIMITATION,
  };
}

export function buildPreviewCopilotProviders(): CopilotProvidersResponseBody {
  return {
    providers: [
      {
        id: "deterministic",
        model: "deterministic-template-preview",
        configured: true,
        capabilities: ["chat", "compare"],
      },
      {
        id: "mock",
        model: "mock-preview",
        configured: true,
        capabilities: ["chat", "compare", "streaming"],
      },
    ],
    active_provider: "deterministic",
  };
}

export function buildPreviewPortfolioIntelligence(body: Record<string, unknown>) {
  const portfolio = (body.portfolio ?? {}) as { holdings?: Array<Record<string, unknown>> };
  const holdings = Array.isArray(portfolio.holdings) ? portfolio.holdings : [];
  return {
    ok: true,
    result: {
      preview_mode: true,
      synthetic: true,
      holdings_count: holdings.length,
      coverage_ratio: holdings.length > 0 ? 1 : 0,
      summary:
        holdings.length > 0
          ? `Synthetic portfolio summary for ${holdings.length} session holding(s). ${PREVIEW_LIMITATION}`
          : `No holdings loaded yet. Load demo holdings or add tickers to inspect synthetic portfolio layout. ${PREVIEW_LIMITATION}`,
      warnings: [PREVIEW_LIMITATION],
      risk_concentration: "Synthetic preview fixture — unavailable without live holdings & market feeds.",
    },
    message: PREVIEW_LIMITATION,
  };
}
