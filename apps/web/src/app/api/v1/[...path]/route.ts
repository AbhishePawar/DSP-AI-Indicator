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
import { buildCompleteAgentInventory } from "@/lib/server/agentInventory";
import {
  defaultGovernedEvidenceService,
  type GovernedReviewer,
} from "@/lib/server/documentIntelligence";
import {
  buildLiveAnalyseResponse,
  buildLiveFinancialStatementsPayload,
  buildLiveMarketQuotePayload,
  computeAssetClassValuation,
  computeDeterministicMetrics,
  getSecurityDiagnosticDossier,
  listRecentSecurityDiagnostics,
  type ProviderDiagnosticsSnapshot,
} from "@/lib/server/financialPipeline";
import { getIndiaApiStatus } from "@/lib/server/indiaApiAdapter";
import { fetchLiveFinancialBundle, sanitizeSymbolInput } from "@/lib/server/liveFinancialData";
import {
  DEFAULT_EXECUTION_BUDGET,
  defaultAgentControlPlane,
  defaultAgentMonitor,
  defaultAgentRegistry,
  defaultProviderRouter,
  inferAgentActivityClass,
  MANDATORY_AGENT_IDS,
  resolveExecutionBudget,
  TaskDependencyManager,
} from "@/lib/server/agents/foundation";
import type { ResearchBudgetMode } from "@/lib/server/agents/contracts";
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

const VERIFIED_ADMIN_ROLES = new Set([
  "admin",
  "platform_admin",
  "super_admin",
  "system_admin",
]);

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Fail-closed server-side platform administrator authorization check.
 * - Rejects unauthenticated requests, preview tokens, and standard user sessions.
 * - Accepts ONLY:
 *   1) Constant-time match against server-side `DSP_ADMIN_API_TOKEN` (>= 16 chars), OR
 *   2) HS256-verified JWT signed with `DSP_JWT_SECRET` carrying an explicit admin role and unexpired `exp`.
 */
function hasAuthenticatedAdminRequest(request: NextRequest): boolean {
  const authHeader = request.headers.get("authorization")?.trim() ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 12 || /^preview/i.test(token)) return false;

  const adminToken = process.env.DSP_ADMIN_API_TOKEN?.trim() ?? "";
  if (adminToken.length >= 16 && constantTimeTokenMatch(token, adminToken)) {
    return true;
  }

  const jwtSecret = process.env.DSP_JWT_SECRET?.trim() ?? "";
  if (jwtSecret.length >= 16) {
    const parts = token.split(".");
    if (parts.length === 3) {
      const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
      try {
        const expectedSig = crypto
          .createHmac("sha256", jwtSecret)
          .update(`${headerB64}.${payloadB64}`)
          .digest("base64url");
        if (!constantTimeTokenMatch(sigB64, expectedSig)) return false;
        const payload = JSON.parse(
          Buffer.from(payloadB64, "base64url").toString("utf8"),
        ) as Record<string, unknown>;
        if (payload.auth_method === "preview") return false;
        const exp = typeof payload.exp === "number" ? payload.exp : 0;
        if (exp > 0 && exp * 1000 <= Date.now()) return false;
        const roleCandidates = [
          typeof payload.role === "string" ? payload.role : "",
          ...(Array.isArray(payload.roles)
            ? payload.roles.filter((r): r is string => typeof r === "string")
            : []),
        ].map((r) => r.trim().toLowerCase());
        if (roleCandidates.some((r) => VERIFIED_ADMIN_ROLES.has(r))) {
          return true;
        }
      } catch {
        return false;
      }
    }
  }

  return false;
}

async function buildAdminAgentsOverviewPayload(correlationId: string) {
  ensureDefaultSpecialistsRegistered();
  const [pythonBackend, indiaApi] = await Promise.all([
    probePythonBackendStatus(),
    Promise.resolve(getIndiaApiStatus()),
  ]);
  const descriptors = defaultAgentRegistry.listDescriptors();
  const monitoring = defaultAgentMonitor.getSummary();
  const disabledSet = new Set(defaultAgentControlPlane.getDisabledAgents());

  let totalTokens = 0;
  let totalCostInr = 0;
  let activeVerifiedCount = 0;
  let blockedAgentCount = 0;

  const agents = descriptors.map((desc) => {
    const stats = defaultAgentControlPlane.getAgentStats(desc.id);
    const mandatory = Boolean(desc.mandatory || MANDATORY_AGENT_IDS.has(desc.id));
    const enabled = mandatory || !disabledSet.has(desc.id);
    const totalExec = stats?.total_executions ?? 0;
    const succeeded = stats?.succeeded ?? 0;
    const successRatePct =
      totalExec > 0 ? Math.round((succeeded / totalExec) * 1000) / 10 : null;
    const avgElapsedMs =
      totalExec > 0 ? Math.round(((stats?.total_elapsed_ms ?? 0) / totalExec) * 10) / 10 : null;
    const avgUpstreamMs =
      totalExec > 0 ? Math.round(((stats?.total_upstream_ms ?? 0) / totalExec) * 10) / 10 : null;
    totalTokens += stats?.total_tokens ?? 0;
    totalCostInr += stats?.total_cost_inr ?? 0;
    if (stats && stats.succeeded > 0) activeVerifiedCount += 1;
    if (
      desc.implementation_status === "ready_slot" ||
      stats?.last_status === "blocked" ||
      stats?.last_status === "budget_blocked"
    ) {
      blockedAgentCount += 1;
    }
    return {
      code: desc.code,
      id: desc.id,
      name: desc.name,
      domain: desc.domain,
      responsibility: desc.responsibility,
      execution_mode: desc.execution_mode,
      implementation_status: desc.implementation_status,
      activity_class: inferAgentActivityClass(desc),
      mandatory,
      enabled,
      uses_llm: desc.uses_llm,
      actual_data_provider: desc.actual_data_provider,
      backing_module: desc.backing_module,
      asset_classes: desc.asset_classes,
      produced_evidence_keys: desc.produced_evidence_keys,
      stats: {
        total_executions: totalExec,
        succeeded,
        blocked: stats?.blocked ?? 0,
        failed: stats?.failed ?? 0,
        skipped: stats?.skipped ?? 0,
        success_rate_pct: successRatePct,
        avg_elapsed_ms: avgElapsedMs,
        avg_upstream_ms: avgUpstreamMs,
        total_tokens: stats?.total_tokens ?? 0,
        total_cost_inr: stats?.total_cost_inr ?? 0,
        evidence_keys_produced: stats?.evidence_keys_produced ?? 0,
        last_status: stats?.last_status ?? "never_run",
        last_provider: stats?.last_provider ?? desc.actual_data_provider,
        last_success_at: stats?.last_success_at ?? null,
        last_reason: stats?.last_reason ?? null,
      },
    };
  });

  const missingCredentials: Array<{
    env_var: string;
    provider: string;
    affected_agents: string[];
    impact: string;
  }> = [];
  if (!indiaApi.configured) {
    missingCredentials.push({
      env_var: "INDIANAPI_API_KEY",
      provider: "IndiaAPI (Primary Subscribed Indian Financial Data Provider)",
      affected_agents: ["A03", "A06", "A14", "A15"],
      impact:
        "IndiaAPI primary routing falls back to Screener.in + Yahoo Finance v8; live corporate events, real-time Indian quotes, and analyst consensus remain unavailable.",
    });
  }
  if (!pythonBackend.configured) {
    missingCredentials.push({
      env_var: "DSP_PYTHON_BACKEND_URL",
      provider: "Python FastAPI Institutional Analytics Engine",
      affected_agents: ["A08"],
      impact:
        "Executing Next.js live deterministic pipeline directly; Python FastAPI microservice proxy is inactive.",
    });
  }
  if (!hasGeminiApiKey()) {
    missingCredentials.push({
      env_var: "GEMINI_API_KEY",
      provider: "Google Gemini Narrative & Copilot API",
      affected_agents: ["A47"],
      impact:
        "Batched AI narrative synthesis disabled; deterministic evidence-based narratives are used instead.",
    });
  }

  const providers = [
    {
      id: "indianapi_in",
      name: `IndiaAPI (${indiaApi.plan_tier.toUpperCase()} Plan · stock.indianapi.in)`,
      priority: "primary_indian",
      status: indiaApi.configured
        ? indiaApi.quota_exhausted
          ? "quota_exhausted"
          : indiaApi.live_verified
            ? "live_verified"
            : indiaApi.cooldown_active
              ? "degraded_cooldown"
              : "configured_unverified"
        : "not_configured",
      detail: indiaApi.configured
        ? `Plan=${indiaApi.plan_tier} (${indiaApi.base_url}) · ${indiaApi.usage.requests_made_today}/${indiaApi.usage.daily_credit_limit} daily & ${indiaApi.usage.requests_made_month}/${indiaApi.usage.monthly_credit_limit} monthly credits used · ${indiaApi.usage.credits_saved_estimate} saved via cache/coalescing/conservation (auto-upgrade disabled).`
        : `Plan=${indiaApi.plan_tier} configured (${indiaApi.base_url}); INDIANAPI_API_KEY not configured in runtime. Fallback to Screener.in + Yahoo Finance v8 active.`,
    },
    {
      id: "screener_in",
      name: "Screener.in Verified Statements",
      priority: "secondary_fallback",
      status: "live_active",
      detail: "10Y audited P&L, Balance Sheet, Cash Flow, Quarterly Results, Peers & BSE/CARE PDF links.",
    },
    {
      id: "yahoo_finance_v8",
      name: "Yahoo Finance v8 Adjusted Historical Chart API",
      priority: "secondary_fallback",
      status: "live_active",
      detail: "Corporate-action-adjusted daily equity/ETF closes & NIFTY 50 / S&P 500 benchmark series for OLS beta & risk analytics.",
    },
    {
      id: "mfapi_amfi",
      name: "AMFI / MFAPI Mutual Fund NAV",
      priority: "primary_mf",
      status: "live_active",
      detail: "Official Indian mutual fund & gilt scheme daily NAV series and rolling CAGR/drawdown.",
    },
    {
      id: "sec_edgar",
      name: "SEC EDGAR XBRL Company Facts",
      priority: "primary_us",
      status: "live_active",
      detail: "Official US-GAAP 10-K/10-Q financial statements for US equities (e.g., AAPL).",
    },
    {
      id: "primary_document_analyzer",
      name: "Primary Filing PDF Extractor (CARE/ICRA/BSE/CRISIL)",
      priority: "primary_docs",
      status: "live_active",
      detail: "Bounded FlateDecode + CMap PDF text extraction with page-level citations for Annual Reports, PPTs, Transcripts & Credit Ratings.",
    },
    {
      id: "python_fastapi",
      name: "Python FastAPI Backend",
      priority: "backend_engine",
      status: pythonBackend.connected
        ? "connected"
        : pythonBackend.configured
          ? "unreachable"
          : "not_configured",
      detail: pythonBackend.detail,
    },
    {
      id: "gemini_api",
      name: "Google Gemini Batched Narrative Synthesizer",
      priority: "llm_narrative",
      status: hasGeminiApiKey() ? "live_active" : "not_configured",
      detail: hasGeminiApiKey()
        ? `Active (routed model: ${defaultAgentControlPlane.getModelRouting().narrative_model}, strictly batched 1 LLM call/report).`
        : "GEMINI_API_KEY not configured.",
    },
  ];

  const incompleteResearch = monitoring.recent_runs.filter(
    (r) => r.is_partial || r.agents_failed > 0 || r.agents_blocked > 0,
  );

  return {
    ok: true,
    api_version: "v1",
    correlation_id: correlationId,
    summary: {
      total_agents: agents.length,
      active_verified_agents: activeVerifiedCount,
      blocked_agents: blockedAgentCount,
      mandatory_locked_agents: agents.filter((a) => a.mandatory).length,
      disabled_optional_agents: disabledSet.size,
      total_runs_recorded: monitoring.total_runs_recorded,
      incomplete_runs_count: incompleteResearch.length,
      total_ai_tokens: totalTokens,
      total_ai_cost_inr: Math.round(totalCostInr * 10_000) / 10_000,
    },
    model_routing: defaultAgentControlPlane.getModelRouting(),
    allowed_models: [
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.5-pro",
      "gemini-2.0-flash",
    ],
    research_mode_budgets: defaultAgentControlPlane.getAllBudgets(),
    providers,
    india_api_usage: indiaApi.usage,
    missing_credentials: missingCredentials,
    agents,
    recent_traces: defaultAgentControlPlane.getRecentTraces(50),
    incomplete_research: incompleteResearch,
    recent_fallbacks: recentDiagnosticsLog
      .filter((d) => d.fallback_activated || d.fallback_reason)
      .slice(0, 20),
  };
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
    if (!hasAuthenticatedAdminRequest(request)) {
      return forbiddenAdminResponse(subpath);
    }
    if (subpath === "admin/agents/overview") {
      return jsonWithCorrelation(
        await buildAdminAgentsOverviewPayload(correlationId),
        correlationId,
      );
    }
    if (subpath === "admin/control-plane/registry") {
      const pythonBackend = await probePythonBackendStatus();
      const inventory = buildCompleteAgentInventory({
        pythonBackend,
        geminiConfigured: hasGeminiApiKey(),
      });
      return jsonWithCorrelation(
        {
          ok: true,
          correlation_id: correlationId,
          ...inventory,
        },
        correlationId,
      );
    }
    if (subpath === "admin/control-plane/governance") {
      const [pythonBackend, indiaApi] = await Promise.all([
        probePythonBackendStatus(),
        Promise.resolve(getIndiaApiStatus()),
      ]);
      const queue = defaultGovernedEvidenceService.listQueue();
      const auditHistory = defaultGovernedEvidenceService.getAuditHistory();
      const recentSecurities = listRecentSecurityDiagnostics();
      const totalRecent = recentSecurities.length;
      const indiaApiHits = recentSecurities.filter((s) =>
        s.providers_responded.includes("indianapi_in"),
      ).length;
      const screenerHits = recentSecurities.filter((s) =>
        s.providers_responded.includes("screener_in"),
      ).length;
      const docHits = recentSecurities.filter((s) => s.documents_verified_count > 0).length;

      return jsonWithCorrelation(
        {
          ok: true,
          correlation_id: correlationId,
          generated_at: new Date().toISOString(),
          python_backend: pythonBackend,
          india_api: indiaApi,
          database_and_storage: {
            postgres_configured: Boolean(process.env.DSP_DATABASE_URL?.trim()),
            object_storage_configured: Boolean(process.env.DSP_OBJECT_STORAGE_BUCKET?.trim()),
            temporary_cache_max_hours: 24,
            durable_migration_ready: true,
            durable_tables_defined: 17,
            migration_file: "db/migrations/0001_durable_financial_evidence.sql",
            india_api_cached_symbols: indiaApi.usage.cached_symbols_count,
          },
          source_utilization_pct: {
            sample_size: totalRecent,
            indianapi_in_pct: totalRecent > 0 ? Math.round((indiaApiHits / totalRecent) * 100) : 0,
            screener_in_pct: totalRecent > 0 ? Math.round((screenerHits / totalRecent) * 100) : 0,
            verified_documents_pct: totalRecent > 0 ? Math.round((docHits / totalRecent) * 100) : 0,
          },
          last_successful_analysis: recentSecurities[0] ?? null,
          recent_securities: recentSecurities.map((s) => ({
            symbol: s.symbol,
            company_name: s.company_name,
            asset_class: s.asset_class,
            recorded_at: s.recorded_at,
            overall_reconciliation: s.financial_reconciliation.overall_status,
            verified_sections: s.seventeen_section_matrix.verified_sections,
            provisional_sections: s.seventeen_section_matrix.provisional_sections,
            unavailable_sections: s.seventeen_section_matrix.unavailable_sections,
            providers_responded: s.providers_responded,
          })),
          review_queue: queue,
          audit_history: auditHistory.slice(0, 50),
        },
        correlationId,
      );
    }
    if (subpath === "admin/control-plane/security-diagnostic") {
      const rawSym = request.nextUrl.searchParams.get("symbol") ?? "";
      const symbol = sanitizeSymbolInput(rawSym);
      if (!symbol) {
        return jsonWithCorrelation(
          { ok: false, error: "symbol query parameter is required.", correlation_id: correlationId },
          correlationId,
          400,
        );
      }
      const dossier = getSecurityDiagnosticDossier(symbol);
      const queueItems = defaultGovernedEvidenceService.listQueue(symbol);
      const auditEntries = defaultGovernedEvidenceService.getAuditHistory(symbol);
      return jsonWithCorrelation(
        {
          ok: true,
          correlation_id: correlationId,
          symbol,
          found_in_cache: Boolean(dossier),
          dossier,
          review_queue: queueItems,
          audit_history: auditEntries,
          note: dossier
            ? "Served from recent runtime diagnostic dossier (0 IndiaAPI credits consumed)."
            : `No recent runtime analysis cached for '${symbol}'. Run a research analysis first to populate full field, document, reconciliation, and 17-section diagnostics without unintended credit spend.`,
        },
        correlationId,
      );
    }
    return notImplementedResponse(
      `Admin endpoint GET /api/v1/${subpath} requires the live Python FastAPI backend.`,
    );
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
                "Live Next.js financial pipeline active (IndiaAPI primary when configured, Screener.in, Yahoo Finance v8 historical, AMFI MFAPI, SEC EDGAR, Primary PDF Extractor).",
            },
            {
              name: "live_fastapi_backend",
              status: pythonBackend.connected ? "ok" : "unavailable",
              message: pythonBackend.detail,
            },
            {
              name: "india_api_provider",
              status: indiaApi.configured
                ? indiaApi.quota_exhausted
                  ? "quota_exhausted"
                  : indiaApi.live_verified
                    ? "ok"
                    : indiaApi.cooldown_active
                      ? "degraded"
                      : "configured_unverified"
                : "not_configured",
              message: indiaApi.configured
                ? `IndiaAPI (${indiaApi.plan_tier} plan, ${indiaApi.base_url}): ${indiaApi.usage.remaining_daily_credits}/${indiaApi.usage.daily_credit_limit} daily credits remaining, ${indiaApi.usage.credits_saved_estimate} credits saved.`
                : `INDIANAPI_API_KEY not configured; IndiaAPI (${indiaApi.plan_tier} plan, ${indiaApi.base_url}) ready for key activation.`,
            },
          ],
          limitations: [
            ...(pythonBackend.connected
              ? []
              : ["Python FastAPI backend not connected; executing Next.js live financial pipeline."]),
            ...(indiaApi.configured
              ? indiaApi.quota_exhausted
                ? [`IndiaAPI ${indiaApi.plan_tier} plan quota exhausted; Screener.in + Yahoo Finance v8 fallback active (auto-upgrade disabled).`]
                : []
              : ["INDIANAPI_API_KEY not configured; IndiaAPI primary Indian feed inactive (Screener.in + Yahoo v8 fallback active)."]),
          ],
          python_backend: pythonBackend,
          india_api: indiaApi,
          live_data_providers: [
            ...(indiaApi.configured ? ["indianapi_in"] : []),
            "screener_in",
            "yahoo_finance_v8",
            "mfapi_amfi",
            "sec_edgar",
            "primary_document_analyzer",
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
      const adminOverview = await buildAdminAgentsOverviewPayload(correlationId);
      return jsonWithCorrelation(
        {
          ok: true,
          architecture: "dsp_multi_agent_foundation_v2",
          registry_summary: defaultAgentRegistry.getSummary(),
          dag_validation: {
            acyclic: dag.ok,
            waves_count: dag.waves.length,
            cycle_nodes: dag.cycle_nodes,
          },
          execution_budget: DEFAULT_EXECUTION_BUDGET,
          research_mode_budgets: defaultAgentControlPlane.getAllBudgets(),
          model_routing: defaultAgentControlPlane.getModelRouting(),
          monitoring: defaultAgentMonitor.getSummary(),
          control_plane_summary: adminOverview.summary,
          providers: adminOverview.providers,
          india_api_usage: adminOverview.india_api_usage,
          missing_credentials: adminOverview.missing_credentials,
          recent_traces: adminOverview.recent_traces.slice(0, 25),
          incomplete_research: adminOverview.incomplete_research,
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
            etf: defaultProviderRouter.route({
              assetClass: "etf",
              exchange: "NSE",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
            fixed_income: defaultProviderRouter.route({
              assetClass: "fixed_income",
              exchange: "NSE",
              pythonBackendConnected: pythonBackend.connected,
              indiaApiConfigured: indiaApi.configured,
            }),
          },
          agents: adminOverview.agents,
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
    if (!hasAuthenticatedAdminRequest(request)) {
      return forbiddenAdminResponse(subpath);
    }
    const adminBody = await readJsonBody(request);
    ensureDefaultSpecialistsRegistered();

    if (subpath === "admin/agents/config") {
      const action = String(adminBody.action ?? "");
      if (action === "toggle_agent") {
        const agentId = String(adminBody.agent_id ?? "").trim();
        const enabled = Boolean(adminBody.enabled);
        const res = defaultAgentControlPlane.setAgentEnabled(
          agentId,
          enabled,
          defaultAgentRegistry,
        );
        if (!res.ok) {
          return jsonWithCorrelation(
            { ok: false, error: "INVALID_CONFIG", detail: res.error, correlation_id: correlationId },
            correlationId,
            400,
          );
        }
        return jsonWithCorrelation(
          {
            ok: true,
            agent_id: agentId,
            enabled: res.enabled,
            disabled_optional_agents: defaultAgentControlPlane.getDisabledAgents(),
            correlation_id: correlationId,
          },
          correlationId,
        );
      }
      if (action === "update_model_routing") {
        const res = defaultAgentControlPlane.updateModelRouting({
          narrative_model:
            typeof adminBody.narrative_model === "string"
              ? adminBody.narrative_model
              : undefined,
          copilot_model:
            typeof adminBody.copilot_model === "string"
              ? adminBody.copilot_model
              : undefined,
          thinking_level:
            adminBody.thinking_level === "low" || adminBody.thinking_level === "medium"
              ? adminBody.thinking_level
              : undefined,
        });
        if (!res.ok) {
          return jsonWithCorrelation(
            { ok: false, error: "INVALID_CONFIG", detail: res.error, correlation_id: correlationId },
            correlationId,
            400,
          );
        }
        return jsonWithCorrelation(
          { ok: true, model_routing: res.config, correlation_id: correlationId },
          correlationId,
        );
      }
      if (action === "update_budget") {
        const mode = String(adminBody.mode ?? "") as ResearchBudgetMode;
        const res = defaultAgentControlPlane.updateBudgetOverride(mode, {
          max_wall_clock_ms:
            typeof adminBody.max_wall_clock_ms === "number"
              ? adminBody.max_wall_clock_ms
              : undefined,
          max_llm_calls:
            typeof adminBody.max_llm_calls === "number"
              ? adminBody.max_llm_calls
              : undefined,
          max_http_calls:
            typeof adminBody.max_http_calls === "number"
              ? adminBody.max_http_calls
              : undefined,
          max_pdf_bytes:
            typeof adminBody.max_pdf_bytes === "number"
              ? adminBody.max_pdf_bytes
              : undefined,
        });
        if (!res.ok) {
          return jsonWithCorrelation(
            { ok: false, error: "INVALID_CONFIG", detail: res.error, correlation_id: correlationId },
            correlationId,
            400,
          );
        }
        return jsonWithCorrelation(
          { ok: true, mode, limits: res.limits, correlation_id: correlationId },
          correlationId,
        );
      }
      return jsonWithCorrelation(
        {
          ok: false,
          error: "INVALID_ACTION",
          detail: "Supported actions: toggle_agent, update_model_routing, update_budget.",
          correlation_id: correlationId,
        },
        correlationId,
        400,
      );
    }

    if (subpath === "admin/agents/test") {
      const agentId = String(adminBody.agent_id ?? "").trim();
      const ticker = sanitizeSymbolInput(String(adminBody.ticker ?? "TCS"));
      const desc = defaultAgentRegistry.getDescriptor(agentId);
      if (!desc) {
        return jsonWithCorrelation(
          {
            ok: false,
            error: "UNKNOWN_AGENT",
            detail: `Agent '${agentId}' is not registered in the institutional agent catalogue.`,
            correlation_id: correlationId,
          },
          correlationId,
          404,
        );
      }
      const [bundle, pythonBackendStatus] = await Promise.all([
        fetchLiveFinancialBundle(ticker, { bypassCache: adminBody.bypass_cache === true }),
        probePythonBackendStatus(),
      ]);
      const analyseResponse = await buildLiveAnalyseResponse(bundle, {
        correlationId,
        includeGeminiNarrative: desc.uses_llm,
        pythonBackendStatus,
        researchMode: "detailed_dsp_analysis",
      });
      const orch = (
        analyseResponse.payload as {
          agent_orchestration?: {
            run_id: string;
            results: Array<{
              agent_id: string;
              code: string;
              name: string;
              status: string;
              elapsed_ms: number;
              upstream_stage_ms?: number;
              provider_used?: string | null;
              produced_keys: string[];
              warnings: string[];
              reason?: string;
              estimated_tokens?: number;
              estimated_cost_inr?: number;
            }>;
            specialist_outputs: Record<string, unknown>;
          };
        }
      )?.agent_orchestration;
      const agentResult = orch?.results.find((r) => r.agent_id === agentId) ?? null;
      return jsonWithCorrelation(
        {
          ok: true,
          tested_agent: {
            code: desc.code,
            id: desc.id,
            name: desc.name,
            activity_class: inferAgentActivityClass(desc),
            mandatory: Boolean(desc.mandatory || MANDATORY_AGENT_IDS.has(desc.id)),
          },
          ticker: bundle.identity.symbol,
          asset_class: bundle.identity.asset_class,
          run_id: orch?.run_id ?? correlationId,
          result: agentResult ?? {
            agent_id: desc.id,
            code: desc.code,
            name: desc.name,
            status: "not_applicable",
            reason: `Agent ${desc.code} is scoped to asset classes [${desc.asset_classes.join(", ")}] and did not run for ${bundle.identity.symbol} (${bundle.identity.asset_class}).`,
          },
          produced_evidence_preview: Object.fromEntries(
            desc.produced_evidence_keys
              .filter((k) => orch?.specialist_outputs && k in orch.specialist_outputs)
              .map((k) => [k, orch!.specialist_outputs[k]]),
          ),
          correlation_id: correlationId,
        },
        correlationId,
      );
    }

    if (subpath === "admin/evidence/review") {
      const body = await readJsonBody(request);
      const queueId = typeof body.queue_id === "string" ? body.queue_id.trim() : "";
      const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
      const rationale = typeof body.rationale === "string" ? body.rationale.trim() : "";
      const reviewerId = typeof body.reviewer_id === "string" ? body.reviewer_id.trim() : "";
      const reviewerEmail =
        typeof body.reviewer_email === "string" ? body.reviewer_email.trim() : "";

      if (!queueId || !rationale || !reviewerId || !["approve", "reject", "revoke"].includes(action)) {
        return jsonWithCorrelation(
          {
            ok: false,
            error: "queue_id, action (approve|reject|revoke), reviewer_id, and rationale are required.",
            correlation_id: correlationId,
          },
          correlationId,
          400,
        );
      }

      const reviewer: GovernedReviewer = {
        reviewer_id: reviewerId,
        reviewer_email: reviewerEmail || `${reviewerId}@admin.local`,
        role: "platform_admin",
        verified_at: new Date().toISOString(),
      };

      try {
        const updated =
          action === "approve"
            ? defaultGovernedEvidenceService.approveEvidence({
                queueId,
                reviewer,
                rationale,
                authorizeValuation: body.authorize_valuation !== false,
              })
            : action === "reject"
              ? defaultGovernedEvidenceService.rejectEvidence({
                  queueId,
                  reviewer,
                  rationale,
                })
              : defaultGovernedEvidenceService.revokeApproval({
                  queueId,
                  reviewer,
                  rationale,
                });

        return jsonWithCorrelation(
          {
            ok: true,
            correlation_id: correlationId,
            item: updated,
            audit_history: defaultGovernedEvidenceService.getAuditHistory(updated.filing.symbol).slice(0, 20),
          },
          correlationId,
        );
      } catch (err) {
        return jsonWithCorrelation(
          {
            ok: false,
            error: err instanceof Error ? err.message : "Evidence review action failed.",
            correlation_id: correlationId,
          },
          correlationId,
          422,
        );
      }
    }

    return notImplementedResponse(
      `Admin endpoint POST /api/v1/${subpath} requires the live Python FastAPI backend.`,
    );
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
