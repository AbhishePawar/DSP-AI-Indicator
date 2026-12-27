import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { PRODUCT_EDITIONS } from "@/lib/commercial/editions";
import {
  extractInteractionArtifacts,
  getGeminiClient,
  resolveCostAwareChatModel,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";

function hasGeminiApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}
import {
  buildPreviewAuthSession,
  buildPreviewCapabilities,
  buildPreviewCopilotComplete,
  buildPreviewCopilotProviders,
  buildPreviewCopilotV2,
  buildPreviewEnterpriseProviders,
  buildPreviewHealth,
  buildPreviewPlatformInfo,
  buildPreviewPortfolioIntelligence,
  buildPreviewRbacMe,
  buildPreviewValidate,
  buildPreviewVersion,
  createPreviewSession,
  isServerPreviewApiEnabled,
  PREVIEW_LIMITATION,
} from "@/lib/preview/previewMode";
import {
  buildLiveAnalyseResponse,
  buildLiveFinancialStatementsPayload,
  buildLiveMarketQuotePayload,
  computeAssetClassValuation,
  computeDeterministicMetrics,
  type ProviderDiagnosticsSnapshot,
} from "@/lib/server/financialPipeline";
import { getIndiaApiStatus } from "@/lib/server/indiaApiAdapter";
import { fetchLiveFinancialBundle, sanitizeSymbolInput } from "@/lib/server/liveFinancialData";
import {
  DEFAULT_EXECUTION_BUDGET,
  defaultAgentMonitor,
  defaultAgentRegistry,
  defaultProviderRouter,
  RESEARCH_MODE_BUDGETS,
  resolveExecutionBudget,
  TaskDependencyManager,
} from "@/lib/server/agents/foundation";
import { ensureDefaultSpecialistsRegistered } from "@/lib/server/agents/specialists";
import {
  probePythonBackendStatus,
  tryProxyToPythonBackend,
} from "@/lib/server/pythonBackendBridge";

export const dynamic = "force-dynamic";

const MAX_DIAGNOSTICS_LOG = 50;
const recentDiagnosticsLog: ProviderDiagnosticsSnapshot[] = [];

function recordRequestDiagnostics(snapshot: ProviderDiagnosticsSnapshot | undefined) {
  if (!snapshot) return;
  recentDiagnosticsLog.unshift(snapshot);
  if (recentDiagnosticsLog.length > MAX_DIAGNOSTICS_LOG) {
    recentDiagnosticsLog.length = MAX_DIAGNOSTICS_LOG;
  }
}

function resolveCorrelationId(request: NextRequest): string {
  const incoming = request.headers.get("x-correlation-id")?.trim();
  if (incoming && /^[A-Za-z0-9._:-]{4,64}$/.test(incoming)) {
    return incoming;
  }
  return `dsp-${crypto.randomUUID().slice(0, 12)}`;
}

function jsonWithCorrelation(
  data: unknown,
  correlationId: string,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: {
      "X-Correlation-Id": correlationId,
      ...(extraHeaders ?? {}),
    },
  });
}

function disabledResponse() {
  return NextResponse.json(
    {
      ok: false,
      error: "NOT_FOUND",
      detail: "Preview API adapter is disabled outside isolated preview mode.",
      api_version: "v1",
      status_code: 404,
    },
    { status: 404 },
  );
}

function forbiddenAdminResponse(subpath: string) {
  return NextResponse.json(
    {
      ok: false,
      error: "FORBIDDEN",
      detail: `Platform administrator privileges are required to access /api/v1/${subpath}. Preview and standard user sessions are fail-closed.`,
      api_version: "v1",
      status_code: 403,
    },
    { status: 403 },
  );
}

function notImplementedResponse(detail: string) {
  return NextResponse.json(
    {
      ok: false,
      error: "NOT_IMPLEMENTED",
      detail,
      api_version: "v1",
      status_code: 501,
    },
    { status: 501 },
  );
}

function isRestrictedAdminEndpoint(subpath: string): boolean {
  if (subpath === "saas/plans" || subpath === "saas/coupons/validate") {
    return false;
  }
  return (
    subpath === "admin" ||
    subpath.startsWith("admin/") ||
    subpath === "ops" ||
    subpath.startsWith("ops/") ||
    subpath === "saas" ||
    subpath.startsWith("saas/") ||
    subpath === "control-center" ||
    subpath.startsWith("control-center/") ||
    subpath.startsWith("auth/enterprise/admin/")
  );
}

async function readJsonBody(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function extractTickerFromCopilotBody(body: Record<string, unknown>): string | null {
  const direct = body.ticker ?? body.symbol;
  if (typeof direct === "string" && direct.trim()) {
    return sanitizeSymbolInput(direct);
  }
  const msg = String(body.message ?? body.question ?? "");
  const knownMatch = msg.match(
    /\b(TCS|INFY|HDFCBANK|BAJFINANCE|VBL|ASIANPAINT|KPIGREEN|PGINVIT|MINDSPACE|RELIANCE|ICICIBANK|TITAN|NESTLEIND|HINDUNILVR|AAPL|MSFT|GOOGL|NVDA|120716|NIFTY50)\b/i,
  );
  return knownMatch ? sanitizeSymbolInput(knownMatch[1]!) : null;
}

async function handleLiveCopilot(
  body: Record<string, unknown>,
  correlationId: string,
): Promise<NextResponse> {
  const ticker = extractTickerFromCopilotBody(body);
  const message = String(body.message ?? body.question ?? "").trim();
  if (!ticker) {
    return jsonWithCorrelation(
      buildPreviewCopilotV2(body as Parameters<typeof buildPreviewCopilotV2>[0]),
      correlationId,
    );
  }

  const bundle = await fetchLiveFinancialBundle(ticker);
  if (!bundle.ok) {
    return jsonWithCorrelation(
      {
        ok: true,
        conversation_id: `live-conv-${ticker.toLowerCase()}`,
        correlation_id: correlationId,
        answer: `Unable to retrieve live verified financial data for ${ticker}: ${bundle.error ?? "source unavailable"}. No figures were fabricated.`,
        intent: "company_research",
        provider: "dsp_live_pipeline",
        citations: [],
        limitations: bundle.limitations,
        unavailable: true,
        api_version: "v1",
      },
      correlationId,
    );
  }

  const metrics = computeDeterministicMetrics(bundle);
  const valuation = computeAssetClassValuation(bundle, metrics);
  const citations = bundle.source_url ? [bundle.source_url] : [];

  if (hasGeminiApiKey() && message) {
    try {
      const modelId = resolveCostAwareChatModel("gemini-helium");
      const client = getGeminiClient();
      const verifiedContext = JSON.stringify({
        identity: bundle.identity,
        market: bundle.market,
        computed_metrics: metrics,
        valuation,
        mutual_fund: bundle.mutual_fund,
        limitations: bundle.limitations,
      });
      const prompt = [
        "Answer the user's financial research question concisely and accurately using ONLY the verified data provided below.",
        "Never invent numbers or apply industrial DCF to Banks/NBFCs, REITs/InvITs, or Mutual Funds.",
        `USER_QUESTION: ${message}`,
        `VERIFIED_DATA: ${verifiedContext}`,
      ].join("\n");
      const interaction = await withGeminiTimeout(
        client.interactions.create({
          model: modelId,
          input: prompt,
          generation_config: { thinking_level: "low" },
          store: false,
        }),
        20_000,
        "DSP Copilot live answer",
      );
      const text = extractInteractionArtifacts(
        interaction.steps,
        interaction.output_text,
      ).text.trim();
      if (text) {
        return jsonWithCorrelation(
          {
            ok: true,
            conversation_id: `live-conv-${ticker.toLowerCase()}`,
            correlation_id: correlationId,
            answer: text,
            intent: "company_research",
            provider: modelId,
            citations,
            limitations: [...bundle.limitations, ...valuation.limitations],
            unavailable: false,
            api_version: "v1",
          },
          correlationId,
        );
      }
    } catch {
      // Fall back to deterministic verified summary below
    }
  }

  const summaryLines = [
    `${bundle.identity.company_name} (${bundle.identity.symbol}, ${bundle.identity.exchange}, ${bundle.identity.asset_class})`,
    bundle.market.current_price !== null
      ? `• Reference Price / NAV: ${bundle.identity.currency} ${bundle.market.current_price.toLocaleString("en-IN")}`
      : null,
    metrics.roe_pct !== null ? `• ROE: ${metrics.roe_pct.toFixed(1)}%` : null,
    metrics.roce_pct !== null && bundle.identity.asset_class !== "bank_nbfc"
      ? `• ROCE: ${metrics.roce_pct.toFixed(1)}%`
      : null,
    metrics.revenue_cagr_5y_pct !== null
      ? `• 5Y Revenue CAGR: ${metrics.revenue_cagr_5y_pct.toFixed(1)}%`
      : null,
    valuation.intrinsic_value_per_share !== null
      ? `• ${valuation.methodology}: ${bundle.identity.currency} ${valuation.intrinsic_value_per_share.toLocaleString("en-IN")} (MoS ${valuation.margin_of_safety !== null ? `${(valuation.margin_of_safety * 100).toFixed(1)}%` : "N/A"})`
      : `• Valuation: ${valuation.methodology}`,
  ].filter(Boolean);

  return jsonWithCorrelation(
    {
      ok: true,
      conversation_id: `live-conv-${ticker.toLowerCase()}`,
      correlation_id: correlationId,
      answer: summaryLines.join("\n"),
      intent: "company_research",
      provider: "dsp_live_deterministic",
      citations,
      limitations: [...bundle.limitations, ...valuation.limitations],
      unavailable: false,
      api_version: "v1",
    },
    correlationId,
  );
}

async function handleGet(subpath: string, request: NextRequest, correlationId: string) {
  if (isRestrictedAdminEndpoint(subpath)) {
    return forbiddenAdminResponse(subpath);
  }

  const search = request.nextUrl.searchParams;

  switch (subpath) {
    case "health": {
      const [pythonBackend, indiaApi] = await Promise.all([
        probePythonBackendStatus(),
        Promise.resolve(getIndiaApiStatus()),
      ]);
      const baseHealth = buildPreviewHealth();
      return jsonWithCorrelation(
        {
          ...baseHealth,
          status: pythonBackend.connected ? "python_fastapi_connected" : "live_adapter_active",
          platform_version: "2.3.0-institutional-pipeline",
          pipeline_version: "2.3.0-verified-evidence",
          synthetic_preview: false,
          execution_layer: pythonBackend.execution_layer,
          checks: [
            {
              name: "live_financial_adapter",
              status: "ok",
              message:
                "Live Next.js financial pipeline active (Screener.in, AMFI MFAPI, SEC EDGAR, Primary Document Analyzer).",
            },
            {
              name: "live_fastapi_backend",
              status: pythonBackend.connected ? "ok" : "unavailable",
              message: pythonBackend.detail,
            },
            {
              name: "india_api_provider",
              status: indiaApi.configured ? (indiaApi.cooldown_active ? "degraded" : "ok") : "not_configured",
              message: indiaApi.configured
                ? `IndiaAPI configured (${indiaApi.base_url})`
                : "INDIANAPI_API_KEY not configured; IndiaAPI implemented but not activated.",
            },
          ],
          limitations: [
            ...(pythonBackend.connected
              ? []
              : ["Python FastAPI backend not connected; executing Next.js live financial pipeline."]),
            ...(indiaApi.configured
              ? []
              : ["INDIANAPI_API_KEY not configured; IndiaAPI secondary enrichment inactive."]),
          ],
          python_backend: pythonBackend,
          india_api: indiaApi,
          live_data_providers: [
            "screener_in",
            "mfapi_amfi",
            "sec_edgar",
            "primary_document_analyzer",
            ...(indiaApi.configured ? ["indianapi_in"] : []),
            ...(hasGeminiApiKey() ? ["gemini_api"] : []),
          ],
          correlation_id: correlationId,
        },
        correlationId,
      );
    }
    case "diagnostics/requests":
      return jsonWithCorrelation(
        {
          ok: true,
          count: recentDiagnosticsLog.length,
          max_retained: MAX_DIAGNOSTICS_LOG,
          requests: recentDiagnosticsLog,
          api_version: "v1",
          correlation_id: correlationId,
        },
        correlationId,
      );
    case "diagnostics/agents": {
      ensureDefaultSpecialistsRegistered();
      const [pythonBackend, indiaApi] = await Promise.all([
        probePythonBackendStatus(),
        Promise.resolve(getIndiaApiStatus()),
      ]);
      const allDescriptors = defaultAgentRegistry.listDescriptors();
      const dag = new TaskDependencyManager().buildExecutionWaves(allDescriptors);
      return jsonWithCorrelation(
        {
          ok: true,
          architecture: "dsp_multi_agent_foundation_v1",
          registry_summary: defaultAgentRegistry.getSummary(),
          dag_validation: {
            acyclic: dag.ok,
            waves_count: dag.waves.length,
            cycle_nodes: dag.cycle_nodes,
          },
          execution_budget: DEFAULT_EXECUTION_BUDGET,
          research_mode_budgets: RESEARCH_MODE_BUDGETS,
          monitoring: defaultAgentMonitor.getSummary(),
          provider_routing_matrix: {
            indian_equity: defaultProviderRouter.route({
              assetClass: "equity",
              exchange: "NSE",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
            us_equity: defaultProviderRouter.route({
              assetClass: "equity",
              exchange: "NASDAQ",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
            bank_nbfc: defaultProviderRouter.route({
              assetClass: "bank_nbfc",
              exchange: "NSE",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
            reit_invit: defaultProviderRouter.route({
              assetClass: "reit_invit",
              exchange: "NSE",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
            mutual_fund: defaultProviderRouter.route({
              assetClass: "mutual_fund",
              exchange: "AMFI",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
          },
          agents: allDescriptors,
          api_version: "v1",
          correlation_id: correlationId,
        },
        correlationId,
      );
    }
    case "platform":
      return jsonWithCorrelation(buildPreviewPlatformInfo(), correlationId);
    case "version":
      return jsonWithCorrelation(buildPreviewVersion(), correlationId);
    case "capabilities":
      return jsonWithCorrelation(buildPreviewCapabilities(), correlationId);

    case "saas/plans":
      return jsonWithCorrelation(
        {
          ok: true,
          source: "authoritative_editions",
          plans: PRODUCT_EDITIONS.map((edition) => ({
            id: edition.id,
            name: edition.name,
            tagline: edition.tagline,
            audience: edition.audience,
            monthlyPriceInr: edition.monthlyPriceInr,
            annualPriceInr: edition.annualPriceInr,
            monthlyPriceUsd: edition.monthlyPriceUsd,
            annualPriceUsd: edition.annualPriceUsd,
            trialDays: edition.trialDays,
            seatsIncluded: edition.seatsIncluded,
            analysesPerMonth: edition.analysesPerMonth,
            exportsPerMonth: edition.exportsPerMonth,
            features: edition.features,
          })),
          api_version: "v1",
        },
        correlationId,
      );

    case "auth/session":
      return jsonWithCorrelation(buildPreviewAuthSession(), correlationId);
    case "auth/enterprise/providers":
      return jsonWithCorrelation(buildPreviewEnterpriseProviders(), correlationId);
    case "auth/rbac/me":
    case "auth/me":
      return jsonWithCorrelation(buildPreviewRbacMe(), correlationId);
    case "auth/me/devices":
      return jsonWithCorrelation(
        {
          ok: true,
          result: { devices: [] },
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );

    case "market/quote": {
      const symbol = search.get("symbol") || search.get("ticker") || "";
      const exchange = search.get("exchange");
      if (!symbol.trim()) {
        return jsonWithCorrelation(
          { ok: false, available: false, error: "symbol query parameter is required." },
          correlationId,
          400,
        );
      }
      const bundle = await fetchLiveFinancialBundle(symbol, { exchange });
      return jsonWithCorrelation(
        buildLiveMarketQuotePayload(bundle, correlationId),
        correlationId,
        200,
        bundle.ok
          ? { "Cache-Control": "private, max-age=60, stale-while-revalidate=300" }
          : undefined,
      );
    }

    case "fundamentals/statements": {
      const symbol = search.get("symbol") || search.get("ticker") || "";
      const exchange = search.get("exchange");
      const rawLimit = Number(search.get("limit") ?? "10");
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 15) : 10;
      if (!symbol.trim()) {
        return jsonWithCorrelation(
          { ok: false, available: false, error: "symbol query parameter is required." },
          correlationId,
          400,
        );
      }
      const bundle = await fetchLiveFinancialBundle(symbol, { exchange });
      return jsonWithCorrelation(
        buildLiveFinancialStatementsPayload(bundle, correlationId, limit),
        correlationId,
        200,
        bundle.ok
          ? { "Cache-Control": "private, max-age=60, stale-while-revalidate=300" }
          : undefined,
      );
    }

    case "ownership": {
      const symbol = search.get("symbol") || search.get("ticker") || "";
      if (!symbol.trim()) {
        return jsonWithCorrelation(
          { ok: false, available: false, error: "symbol query parameter is required." },
          correlationId,
          400,
        );
      }
      const bundle = await fetchLiveFinancialBundle(symbol);
      return jsonWithCorrelation(
        {
          ok: bundle.ok,
          available: bundle.shareholding.length > 0,
          authenticated: bundle.ok && bundle.shareholding.length > 0,
          symbol: bundle.identity.symbol,
          shareholding: bundle.shareholding,
          provenance: {
            provider_id: bundle.provider_id,
            provider_name: bundle.provider_name,
            source_url: bundle.source_url,
            retrieved_at: bundle.retrieved_at,
          },
          limitations: bundle.limitations,
          correlation_id: correlationId,
        },
        correlationId,
      );
    }

    case "data/bundle": {
      const symbol = search.get("symbol") || search.get("ticker") || "";
      const exchange = search.get("exchange");
      if (!symbol.trim()) {
        return jsonWithCorrelation(
          { ok: false, available: false, error: "symbol query parameter is required." },
          correlationId,
          400,
        );
      }
      const bundle = await fetchLiveFinancialBundle(symbol, { exchange });
      return jsonWithCorrelation(
        {
          ok: bundle.ok,
          symbol: bundle.identity.symbol,
          correlation_id: correlationId,
          market_quote: buildLiveMarketQuotePayload(bundle, correlationId),
          financial_statements: buildLiveFinancialStatementsPayload(bundle, correlationId, 10),
          shareholding: bundle.shareholding,
          mutual_fund: bundle.mutual_fund,
        },
        correlationId,
      );
    }

    case "market/health":
    case "fundamentals/health":
    case "data/health":
    case "ownership/health": {
      const [pythonBackend, indiaApi] = await Promise.all([
        probePythonBackendStatus(),
        Promise.resolve(getIndiaApiStatus()),
      ]);
      return jsonWithCorrelation(
        {
          ok: true,
          available: true,
          status: "live",
          authenticated: true,
          synthetic_preview: false,
          providers: [
            "screener_in",
            "mfapi_amfi",
            "sec_edgar",
            "primary_document_analyzer",
            ...(indiaApi.configured ? ["indianapi_in"] : []),
          ],
          india_api: indiaApi,
          python_backend: pythonBackend,
          correlation_id: correlationId,
        },
        correlationId,
      );
    }

    case "historical/health":
    case "news/health":
    case "filings/health":
    case "esg/health":
    case "transcripts/health":
      return jsonWithCorrelation(
        {
          ok: true,
          available: false,
          status: "provider_not_configured",
          authenticated: false,
          synthetic_preview: false,
          message:
            "This specialized feed requires an external licensed API key or the Python FastAPI backend (not configured in this runtime).",
          correlation_id: correlationId,
        },
        correlationId,
      );

    case "copilot/providers":
      return jsonWithCorrelation(buildPreviewCopilotProviders(), correlationId);
    case "copilot/history":
      return jsonWithCorrelation(
        {
          ok: true,
          conversations: [],
          items: [],
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );

    case "portfolio/intelligence/schema":
      return jsonWithCorrelation(
        {
          ok: true,
          schema: { version: "1.0-preview", synthetic: true },
        },
        correlationId,
      );

    case "research/intelligence/schema":
      return jsonWithCorrelation(
        {
          ok: true,
          schema: { version: "1.0-preview", windows_supported: [3, 6, 12, 24] },
        },
        correlationId,
      );
    case "research/intelligence/snapshots":
      return jsonWithCorrelation(
        {
          ok: true,
          total: 0,
          snapshots: [],
          windows_supported: [3, 6, 12, 24],
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );
    case "research/intelligence/timeline":
      return jsonWithCorrelation(
        {
          ok: true,
          total: 0,
          timeline: [],
          provenance: { preview_mode: true, synthetic: true, note: PREVIEW_LIMITATION },
        },
        correlationId,
      );

    case "dashboards/schema":
      return jsonWithCorrelation(
        {
          ok: true,
          result: {
            preview_mode: true,
            synthetic: true,
            status: "preview",
            note: PREVIEW_LIMITATION,
          },
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );

    default: {
      if (subpath.startsWith("dashboards/")) {
        return jsonWithCorrelation(
          {
            ok: true,
            role: subpath.slice("dashboards/".length) || "analyst",
            sections: [],
            message: PREVIEW_LIMITATION,
          },
          correlationId,
        );
      }
      if (subpath.startsWith("report/")) {
        const reportId = subpath.slice("report/".length);
        return jsonWithCorrelation(
          {
            report_id: reportId,
            format: "json",
            report: {
              preview_mode: true,
              synthetic: true,
              note: PREVIEW_LIMITATION,
            },
            api_version: "v1",
            limitations: [PREVIEW_LIMITATION],
          },
          correlationId,
        );
      }
      return jsonWithCorrelation(
        {
          ok: false,
          available: false,
          error: "ENDPOINT_NOT_AVAILABLE",
          message: `GET /api/v1/${subpath} is not implemented in the Next.js live adapter (requires live Python FastAPI backend).`,
          limitations: [PREVIEW_LIMITATION],
          api_version: "v1",
          correlation_id: correlationId,
        },
        correlationId,
      );
    }
  }
}

async function handlePost(subpath: string, request: NextRequest, correlationId: string) {
  if (isRestrictedAdminEndpoint(subpath)) {
    return forbiddenAdminResponse(subpath);
  }

  const body = await readJsonBody(request);

  switch (subpath) {
    case "saas/coupons/validate":
      return notImplementedResponse(
        "Promo code validation requires a live billing backend. No promotional codes are fabricated in isolated preview mode.",
      );

    case "auth/me/preferences":
      return notImplementedResponse(
        "Server-side preference persistence requires the live FastAPI backend. Preferences are stored locally in this preview session.",
      );

    case "auth/enterprise/access-requests":
      return notImplementedResponse(
        "Enterprise access request submission requires the live FastAPI backend. Please configure the production API endpoint.",
      );

    case "validate":
      return jsonWithCorrelation(
        buildPreviewValidate(body as Parameters<typeof buildPreviewValidate>[0]),
        correlationId,
      );

    case "analyse": {
      const ticker = String(body.ticker ?? body.symbol ?? "").trim();
      const exchange = typeof body.exchange === "string" ? body.exchange : null;
      if (!ticker) {
        return jsonWithCorrelation(
          {
            ok: false,
            error: "VALIDATION_ERROR",
            message: "ticker is required.",
            correlation_id: correlationId,
          },
          correlationId,
          400,
        );
      }
      const includeGeminiNarrative =
        body.include_narrative !== false && body.include_ai_narrative !== false;
      const bypassCache = body.bypass_cache === true;
      const researchMode = resolveExecutionBudget(
        typeof body.research_mode === "string" ? body.research_mode : null,
      ).mode;
      const tFetch = Date.now();
      const [bundle, pythonBackendStatus] = await Promise.all([
        fetchLiveFinancialBundle(ticker, { exchange, bypassCache }),
        probePythonBackendStatus(),
      ]);
      const fetchMs = Date.now() - tFetch;
      const tPipe = Date.now();
      const analyseResponse = await buildLiveAnalyseResponse(bundle, {
        correlationId,
        includeGeminiNarrative,
        pythonBackendStatus,
        researchMode,
      });
      const pipeMs = Date.now() - tPipe;
      const diag = (analyseResponse.payload as { provider_diagnostics?: ProviderDiagnosticsSnapshot })
        ?.provider_diagnostics;
      recordRequestDiagnostics(diag);
      return jsonWithCorrelation(analyseResponse, correlationId, 200, {
        "Server-Timing": `fetch;dur=${fetchMs}, pipeline;dur=${pipeMs}, total;dur=${fetchMs + pipeMs}`,
        "X-DSP-Execution-Layer": pythonBackendStatus.execution_layer,
        ...(diag ? { "X-DSP-Cache-Status": diag.cache_status } : {}),
      });
    }

    case "analyze/company": {
      const symbol = String(body.symbol ?? body.ticker ?? "").trim();
      if (!symbol) {
        return jsonWithCorrelation(
          { ok: false, error: "symbol is required.", correlation_id: correlationId },
          correlationId,
          400,
        );
      }
      const bundle = await fetchLiveFinancialBundle(symbol);
      const analyseResponse = await buildLiveAnalyseResponse(bundle, {
        correlationId,
        includeGeminiNarrative: false,
      });
      return jsonWithCorrelation(
        {
          ok: bundle.ok,
          symbol: bundle.identity.symbol,
          synthetic_preview: false,
          correlation_id: correlationId,
          identity: bundle.identity,
          market: bundle.market,
          analysis: analyseResponse.payload,
          limitations: analyseResponse.limitations,
          api_version: "v1",
        },
        correlationId,
      );
    }

    case "copilot/complete":
      return jsonWithCorrelation(
        buildPreviewCopilotComplete(
          body as Parameters<typeof buildPreviewCopilotComplete>[0],
        ),
        correlationId,
      );

    case "copilot/chat":
    case "copilot/company":
    case "copilot/portfolio":
    case "copilot/valuation":
    case "copilot/comparison":
    case "copilot/document":
      return handleLiveCopilot(body, correlationId);

    case "portfolio/intelligence":
      return jsonWithCorrelation(buildPreviewPortfolioIntelligence(body), correlationId);

    case "auth/logout":
    case "auth/rbac/logout":
      return jsonWithCorrelation(
        {
          ok: true,
          result: { ok: true, preview_mode: true },
          message: "Preview session ended.",
        },
        correlationId,
      );

    case "auth/rbac/evaluate": {
      const session = createPreviewSession();
      return jsonWithCorrelation(
        {
          ok: true,
          result: {
            allowed: true,
            permissions: session.permissions,
            preview_mode: true,
          },
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );
    }

    case "research/intelligence/performance":
      return jsonWithCorrelation(
        {
          ok: true,
          dashboard: {
            message: "Data unavailable.",
            preview_mode: true,
            synthetic: true,
            note: PREVIEW_LIMITATION,
          },
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );

    case "research/intelligence/calibration":
      return jsonWithCorrelation(
        {
          ok: true,
          calibration: {
            message: "Data unavailable.",
            preview_mode: true,
            synthetic: true,
            note: PREVIEW_LIMITATION,
          },
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );

    case "research/intelligence/insights":
      return jsonWithCorrelation(
        {
          ok: true,
          insights: {
            message: "Data unavailable.",
            preview_mode: true,
            synthetic: true,
            note: PREVIEW_LIMITATION,
          },
          message: PREVIEW_LIMITATION,
        },
        correlationId,
      );

    default:
      return jsonWithCorrelation(
        {
          ok: false,
          error: "ENDPOINT_NOT_AVAILABLE",
          message: `POST /api/v1/${subpath} requires the live Python FastAPI backend.`,
          limitations: [PREVIEW_LIMITATION],
          api_version: "v1",
          correlation_id: correlationId,
        },
        correlationId,
      );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!isServerPreviewApiEnabled()) return disabledResponse();
  const { path } = await context.params;
  const subpath = path.join("/");
  const correlationId = resolveCorrelationId(request);
  if (!isRestrictedAdminEndpoint(subpath)) {
    const proxied = await tryProxyToPythonBackend(subpath, request, correlationId);
    if (proxied) return proxied;
  }
  return handleGet(subpath, request, correlationId);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!isServerPreviewApiEnabled()) return disabledResponse();
  const { path } = await context.params;
  const subpath = path.join("/");
  const correlationId = resolveCorrelationId(request);
  if (!isRestrictedAdminEndpoint(subpath)) {
    const proxied = await tryProxyToPythonBackend(subpath, request, correlationId);
    if (proxied) return proxied;
  }
  return handlePost(subpath, request, correlationId);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!isServerPreviewApiEnabled()) return disabledResponse();
  const { path } = await context.params;
  const subpath = path.join("/");
  const correlationId = resolveCorrelationId(request);
  if (isRestrictedAdminEndpoint(subpath)) {
    return forbiddenAdminResponse(subpath);
  }
  const proxied = await tryProxyToPythonBackend(subpath, request, correlationId);
  if (proxied) return proxied;
  if (subpath === "auth/me/preferences") {
    return notImplementedResponse(
      "Server-side preference persistence requires the live FastAPI backend. Preferences are stored locally in this preview session.",
    );
  }
  return notImplementedResponse(
    `PATCH /api/v1/${subpath} is not available in isolated preview mode.`,
  );
}
