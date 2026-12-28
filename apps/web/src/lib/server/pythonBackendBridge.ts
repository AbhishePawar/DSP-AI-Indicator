/**
 * Runtime Python FastAPI Backend Connectivity Bridge.
 *
 * Aligned directly to the original DSP-AI-Indicator FastAPI contract in
 * `https://github.com/AbhishePawar/DSP-AI-Indicator`:
 * - Entry point: `api_platform.api.app:app` (`uvicorn api_platform.api.app:app`)
 * - Health probes: `GET /api/v1/health` and `GET /health/ready`
 * - Metadata probes: `GET /api/v1/version` (`VersionResponse`) & `GET /api/v1/capabilities`
 *   (`CapabilitiesResponse`: `analytical_modules`, `pipeline_stages`, `supported_reports`,
 *   `package_versions`, `platform_capabilities`)
 * - Composition engine: `POST /api/v1/analyse` (`AnalyseRequest` with `ConfigDict(extra="forbid")`),
 *   reusing already-verified IndiaAPI/Screener shared financial evidence without duplicate fetches.
 */

import { NextRequest, NextResponse } from "next/server";

export type Phase13BackendStatus =
  | "PYTHON_BACKEND_CONNECTED"
  | "PYTHON_BACKEND_UNAVAILABLE"
  | "AUTHENTICATION_FAILED"
  | "EVIDENCE_INCOMPLETE"
  | "VALUATION_BLOCKED"
  | "RESEARCH_ONLY"
  | "REPORT_COMPLETE";

export type PythonBackendProbeStatus = {
  configured: boolean;
  connected: boolean;
  status_code?: Phase13BackendStatus;
  target_origin: string | null;
  execution_layer: "python_fastapi" | "nextjs_live_adapter";
  last_checked_at: string | null;
  latency_ms: number | null;
  health_http_status: number | null;
  health_endpoint_used: string | null;
  version_verified: boolean;
  platform_version: string | null;
  pipeline_version: string | null;
  capabilities_verified: boolean;
  capabilities_count: number | null;
  analytical_modules: string[];
  pipeline_stages: string[];
  supported_reports: string[];
  package_versions: Record<string, string>;
  platform_capabilities: string[];
  detail: string;
};

export type StrictPythonAnalyseRequest = {
  ticker: string;
  exchange: string | null;
  company: string;
  mode?: "simple" | "buffett" | "full";
  financial_statements?: {
    period: {
      period_type: "annual" | "quarterly" | "ttm" | "half_year" | "custom";
      period_end: string;
      fiscal_year: number | null;
      fiscal_quarter: number | null;
      currency: string;
    };
    income_statement: Record<string, number | null>;
    balance_sheet: Record<string, number | null>;
    cash_flow: Record<string, number | null>;
    statement_metadata: Record<string, unknown>;
  } | null;
  valuation_signals?: {
    intrinsic_value_per_share: number | null;
    current_market_price: number | null;
    margin_of_safety: number | null;
    premium_discount: number | null;
    confidence: number;
  } | null;
  current_market_price?: number | null;
  stop_on_stage_failure: boolean;
};

export type InternalResearchCaseRequest = {
  symbol: string;
  exchange: string;
  isin: string;
  currency: string;
  asset_class: "equity" | "fund" | "etf" | "fixed_income";
  subtype?: "bank" | "nbfc" | "reit" | "invit" | null;
  period_end: string;
  period_start?: string | null;
  accounting_basis: "consolidated" | "standalone" | "instrument";
};

export type PythonEngineExecutionResult = {
  attempted: boolean;
  executed: boolean;
  status_code?: Phase13BackendStatus;
  python_authority_verified?: boolean;
  attempts?: number;
  correlation_id?: string;
  error_classification?:
    | "NONE"
    | "UNCONFIGURED"
    | "UNREACHABLE"
    | "AUTHENTICATION_FAILED"
    | "VALIDATION_ERROR"
    | "VALUATION_BLOCKED"
    | "UPSTREAM_ERROR";
  target_origin: string | null;
  http_status: number | null;
  latency_ms: number | null;
  shared_evidence_reused: boolean;
  analysis_id: string | null;
  audit_reference?: string | null;
  provenance_persisted?: boolean;
  pipeline_version: string | null;
  stages_executed: string[];
  stage_summaries: Array<Record<string, unknown>>;
  recommendation_summary: Record<string, unknown> | null;
  committee_summary: Record<string, unknown> | null;
  buffett_authority: Record<string, unknown> | null;
  server_valuation: Record<string, unknown> | null;
  limitations: string[];
  note: string;
};

const HEALTH_CACHE_TTL_MS = 30_000;
const PROBE_TIMEOUT_MS = 2_500;
const PROXY_TIMEOUT_MS = 28_000;
const ENGINE_TIMEOUT_MS = 18_000;

let cachedProbe: { expiresAt: number; status: PythonBackendProbeStatus } | null = null;

export function resetPythonBackendProbeForTests(): void {
  cachedProbe = null;
}

export function resolveConfiguredPythonBackendOrigin(rawInput?: string | null): {
  origin: string | null;
  reason: string;
} {
  const raw = (
    rawInput ??
    process.env.DSP_PYTHON_BACKEND_URL ??
    process.env.BACKEND ??
    ""
  ).trim();
  if (!raw) {
    return {
      origin: null,
      reason: "DSP_PYTHON_BACKEND_URL / BACKEND not configured; running Next.js live financial adapter.",
    };
  }
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { origin: null, reason: "Rejected non-HTTP(S) Python backend URL." };
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "169.254.169.254" || host === "metadata.google.internal") {
      return { origin: null, reason: "Blocked metadata host in backend URL." };
    }
    if ((host === "localhost" || host === "127.0.0.1") && parsed.port === "8000") {
      return {
        origin: null,
        reason: "Port 8000 on loopback is reserved by the container control-plane; configure a dedicated Python FastAPI port/URL.",
      };
    }
    const cleanPath = parsed.pathname.replace(/\/api\/v1\/?$/i, "").replace(/\/+$/, "");
    return {
      origin: `${parsed.origin}${cleanPath}`,
      reason: `Configured Python FastAPI target: ${parsed.origin}${cleanPath}`,
    };
  } catch {
    return { origin: null, reason: "Invalid DSP_PYTHON_BACKEND_URL format." };
  }
}

function resolveBackendAuthHeader(explicitAuthHeader?: string | null): string | null {
  if (explicitAuthHeader && explicitAuthHeader.trim().length > 0) {
    return explicitAuthHeader.trim();
  }
  const token = (process.env.DSP_PYTHON_BACKEND_TOKEN ?? "").trim();
  if (!token) return null;
  return token.toLowerCase().startsWith("bearer ") ? token : `Bearer ${token}`;
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
  authHeader?: string | null,
): Promise<{ status: number; json: Record<string, unknown> | null } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    const resolvedAuth = resolveBackendAuthHeader(authHeader);
    if (resolvedAuth) headers.Authorization = resolvedAuth;
    const res = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(text);
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
    return { status: res.status, json: parsed };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function classifyPhase13RunStatus(input: {
  pythonProbeConnected: boolean;
  pythonExecution: PythonEngineExecutionResult;
  reconciliationOverallStatus: string;
  valuationPermitted: boolean;
  reportComplete: boolean;
}): {
  status_code: Phase13BackendStatus;
  python_authority_verified: boolean;
  fallback_bypasses_python_authority: false;
} {
  if (input.pythonExecution.error_classification === "AUTHENTICATION_FAILED") {
    return {
      status_code: "AUTHENTICATION_FAILED",
      python_authority_verified: false,
      fallback_bypasses_python_authority: false,
    };
  }
  if (!input.pythonProbeConnected || !input.pythonExecution.executed) {
    if (input.pythonExecution.error_classification === "VALUATION_BLOCKED") {
      return {
        status_code: "VALUATION_BLOCKED",
        python_authority_verified: false,
        fallback_bypasses_python_authority: false,
      };
    }
    return {
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      python_authority_verified: false,
      fallback_bypasses_python_authority: false,
    };
  }
  if (
    input.reconciliationOverallStatus === "MISSING" ||
    input.reconciliationOverallStatus === "CONFLICTING" ||
    input.reconciliationOverallStatus === "PARTIALLY_VERIFIED"
  ) {
    return {
      status_code: "EVIDENCE_INCOMPLETE",
      python_authority_verified: false,
      fallback_bypasses_python_authority: false,
    };
  }
  if (!input.valuationPermitted) {
    return {
      status_code: "VALUATION_BLOCKED",
      python_authority_verified: false,
      fallback_bypasses_python_authority: false,
    };
  }
  if (!input.reportComplete) {
    return {
      status_code: "RESEARCH_ONLY",
      python_authority_verified: Boolean(input.pythonExecution.python_authority_verified),
      fallback_bypasses_python_authority: false,
    };
  }
  return {
    status_code: "REPORT_COMPLETE",
    python_authority_verified: Boolean(input.pythonExecution.python_authority_verified),
    fallback_bypasses_python_authority: false,
  };
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    : [];
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

export async function probePythonBackendStatus(
  forceRefresh = false,
): Promise<PythonBackendProbeStatus> {
  const now = Date.now();
  if (!forceRefresh && cachedProbe && cachedProbe.expiresAt > now) {
    return cachedProbe.status;
  }

  const { origin, reason } = resolveConfiguredPythonBackendOrigin();
  if (!origin) {
    const status: PythonBackendProbeStatus = {
      configured: false,
      connected: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      target_origin: null,
      execution_layer: "nextjs_live_adapter",
      last_checked_at: new Date().toISOString(),
      latency_ms: null,
      health_http_status: null,
      health_endpoint_used: null,
      version_verified: false,
      platform_version: null,
      pipeline_version: null,
      capabilities_verified: false,
      capabilities_count: null,
      analytical_modules: [],
      pipeline_stages: [],
      supported_reports: [],
      package_versions: {},
      platform_capabilities: [],
      detail: reason,
    };
    cachedProbe = { expiresAt: now + HEALTH_CACHE_TTL_MS, status };
    return status;
  }

  const t0 = Date.now();
  let healthEndpointUsed = "/api/v1/health";
  let healthRes = await fetchJsonWithTimeout(`${origin}/api/v1/health`, PROBE_TIMEOUT_MS);
  if (!healthRes || healthRes.status === 404) {
    const readyRes = await fetchJsonWithTimeout(`${origin}/health/ready`, PROBE_TIMEOUT_MS);
    if (readyRes && readyRes.status >= 200 && readyRes.status < 300) {
      healthRes = readyRes;
      healthEndpointUsed = "/health/ready";
    }
  }
  const latencyMs = Date.now() - t0;

  if (!healthRes) {
    const status: PythonBackendProbeStatus = {
      configured: true,
      connected: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      target_origin: origin,
      execution_layer: "nextjs_live_adapter",
      last_checked_at: new Date().toISOString(),
      latency_ms: latencyMs,
      health_http_status: null,
      health_endpoint_used: healthEndpointUsed,
      version_verified: false,
      platform_version: null,
      pipeline_version: null,
      capabilities_verified: false,
      capabilities_count: null,
      analytical_modules: [],
      pipeline_stages: [],
      supported_reports: [],
      package_versions: {},
      platform_capabilities: [],
      detail: `Python FastAPI backend unreachable at ${origin} (timeout/network error); falling back to Next.js live adapter.`,
    };
    cachedProbe = { expiresAt: Date.now() + HEALTH_CACHE_TTL_MS, status };
    return status;
  }

  const ok = healthRes.status >= 200 && healthRes.status < 300;
  let versionVerified = false;
  let platformVersion: string | null = null;
  let pipelineVersion: string | null = null;
  let capabilitiesVerified = false;
  let capabilitiesCount: number | null = null;
  let analyticalModules: string[] = [];
  let pipelineStages: string[] = [];
  let supportedReports: string[] = [];
  let packageVersions: Record<string, string> = {};
  let platformCapabilities: string[] = [];

  if (ok) {
    const [verRes, capRes] = await Promise.all([
      fetchJsonWithTimeout(`${origin}/api/v1/version`, PROBE_TIMEOUT_MS),
      fetchJsonWithTimeout(`${origin}/api/v1/capabilities`, PROBE_TIMEOUT_MS),
    ]);
    if (verRes && verRes.status >= 200 && verRes.status < 300 && verRes.json) {
      versionVerified = true;
      const vPayload = (verRes.json.payload ?? verRes.json) as Record<string, unknown>;
      platformVersion =
        typeof vPayload.platform_version === "string"
          ? vPayload.platform_version
          : typeof verRes.json.platform_version === "string"
            ? verRes.json.platform_version
            : null;
      pipelineVersion =
        typeof vPayload.pipeline_version === "string"
          ? vPayload.pipeline_version
          : typeof verRes.json.pipeline_version === "string"
            ? verRes.json.pipeline_version
            : null;
      packageVersions = asStringRecord(vPayload.package_versions ?? verRes.json.package_versions);
    }
    if (capRes && capRes.status >= 200 && capRes.status < 300 && capRes.json) {
      capabilitiesVerified = true;
      const cPayload = (capRes.json.payload ?? capRes.json) as Record<string, unknown>;
      analyticalModules = asStringArray(cPayload.analytical_modules);
      pipelineStages = asStringArray(cPayload.pipeline_stages);
      supportedReports = asStringArray(cPayload.supported_reports);
      platformCapabilities = asStringArray(cPayload.platform_capabilities);
      const capPkgVersions = asStringRecord(cPayload.package_versions);
      if (Object.keys(capPkgVersions).length > 0) {
        packageVersions = { ...packageVersions, ...capPkgVersions };
      }
      if (analyticalModules.length > 0) {
        capabilitiesCount = analyticalModules.length;
      } else if (pipelineStages.length > 0) {
        capabilitiesCount = pipelineStages.length;
      } else if (platformCapabilities.length > 0) {
        capabilitiesCount = platformCapabilities.length;
      } else {
        const legacyCaps = cPayload.capabilities ?? cPayload.engines ?? cPayload.stages;
        if (Array.isArray(legacyCaps)) {
          capabilitiesCount = legacyCaps.length;
        } else if (legacyCaps && typeof legacyCaps === "object") {
          capabilitiesCount = Object.keys(legacyCaps).length;
        }
      }
    }
  }

  const status: PythonBackendProbeStatus = {
    configured: true,
    connected: ok,
    status_code: ok
      ? "PYTHON_BACKEND_CONNECTED"
      : healthRes.status === 401 || healthRes.status === 403
        ? "AUTHENTICATION_FAILED"
        : "PYTHON_BACKEND_UNAVAILABLE",
    target_origin: origin,
    execution_layer: ok ? "python_fastapi" : "nextjs_live_adapter",
    last_checked_at: new Date().toISOString(),
    latency_ms: latencyMs,
    health_http_status: healthRes.status,
    health_endpoint_used: healthEndpointUsed,
    version_verified: versionVerified,
    platform_version: platformVersion,
    pipeline_version: pipelineVersion,
    capabilities_verified: capabilitiesVerified,
    capabilities_count: capabilitiesCount,
    analytical_modules: analyticalModules,
    pipeline_stages: pipelineStages,
    supported_reports: supportedReports,
    package_versions: packageVersions,
    platform_capabilities: platformCapabilities,
    detail: ok
      ? `Connected to live Python FastAPI backend at ${origin} (${healthEndpointUsed} HTTP ${healthRes.status}, ${latencyMs}ms; version=${platformVersion ?? "unreported"}, modules=${capabilitiesCount ?? "unreported"}).`
      : `Python FastAPI health probe returned HTTP ${healthRes.status}; falling back to Next.js live adapter.`,
  };
  cachedProbe = { expiresAt: Date.now() + HEALTH_CACHE_TTL_MS, status };
  return status;
}

export function buildStrictPythonAnalyseRequest(input: {
  ticker: string;
  exchange: string | null;
  companyName: string;
  currency: string;
  currentPrice: number | null;
  latestAnnual?: {
    period: string;
    revenue: number | null;
    operating_profit: number | null;
    net_profit: number | null;
    eps: number | null;
    equity: number | null;
    borrowings: number | null;
    total_assets: number | null;
    cash: number | null;
    ocf: number | null;
    capex: number | null;
    fcf: number | null;
  } | null;
  valuationSignals?: {
    intrinsic_value_per_share: number | null;
    margin_of_safety: number | null;
    confidence?: number;
  } | null;
  evidenceSource: string;
}): StrictPythonAnalyseRequest {
  const latest = input.latestAnnual;
  let financialStatements: StrictPythonAnalyseRequest["financial_statements"] = null;

  if (latest && (latest.revenue !== null || latest.net_profit !== null || latest.total_assets !== null)) {
    const yearMatch = String(latest.period ?? "").match(/\b(20\d{2}|19\d{2})\b/);
    const fiscalYear = yearMatch ? Number(yearMatch[1]) : null;
    const periodEnd = fiscalYear ? `${fiscalYear}-03-31` : new Date().toISOString().slice(0, 10);
    financialStatements = {
      period: {
        period_type: "annual",
        period_end: periodEnd,
        fiscal_year: fiscalYear,
        fiscal_quarter: null,
        currency: input.currency || "INR",
      },
      income_statement: {
        revenue: latest.revenue,
        operating_income: latest.operating_profit,
        net_income: latest.net_profit,
        eps: latest.eps,
      },
      balance_sheet: {
        total_assets: latest.total_assets,
        total_equity: latest.equity,
        total_debt: latest.borrowings,
        cash_and_equivalents: latest.cash,
      },
      cash_flow: {
        operating_cash_flow: latest.ocf,
        capital_expenditure: latest.capex,
        free_cash_flow: latest.fcf,
      },
      statement_metadata: {
        shared_evidence_source: input.evidenceSource,
        unit_scale: "crores",
      },
    };
  }

  const val = input.valuationSignals;
  const valuationSignals: StrictPythonAnalyseRequest["valuation_signals"] =
    val && (val.intrinsic_value_per_share !== null || input.currentPrice !== null)
      ? {
          intrinsic_value_per_share: val.intrinsic_value_per_share,
          current_market_price: input.currentPrice,
          margin_of_safety: val.margin_of_safety,
          premium_discount:
            val.intrinsic_value_per_share !== null &&
            input.currentPrice !== null &&
            val.intrinsic_value_per_share > 0
              ? Math.round(((input.currentPrice - val.intrinsic_value_per_share) / val.intrinsic_value_per_share) * 10000) / 10000
              : null,
          confidence:
            typeof val.confidence === "number" && val.confidence >= 0 && val.confidence <= 1
              ? val.confidence
              : 0.7,
        }
      : null;

  return {
    ticker: input.ticker.trim().toUpperCase().slice(0, 32),
    exchange: input.exchange ? input.exchange.trim().toUpperCase().slice(0, 32) : null,
    company: input.companyName.trim().slice(0, 256),
    financial_statements: financialStatements,
    valuation_signals: valuationSignals,
    current_market_price: input.currentPrice,
    stop_on_stage_failure: false,
  };
}

export async function invokePythonCompositionEngine(options: {
  requestBody: StrictPythonAnalyseRequest;
  probe: PythonBackendProbeStatus;
  correlationId: string;
  authHeader?: string | null;
  maxRetries?: number;
}): Promise<PythonEngineExecutionResult> {
  const { requestBody, probe, correlationId, authHeader } = options;
  const maxAttempts = Math.min(3, Math.max(1, (options.maxRetries ?? 1) + 1));

  if (!probe.connected || !probe.target_origin) {
    return {
      attempted: false,
      executed: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      python_authority_verified: false,
      attempts: 0,
      correlation_id: correlationId,
      error_classification: probe.configured ? "UNREACHABLE" : "UNCONFIGURED",
      target_origin: probe.target_origin,
      http_status: null,
      latency_ms: null,
      shared_evidence_reused: false,
      analysis_id: null,
      audit_reference: null,
      provenance_persisted: false,
      pipeline_version: null,
      stages_executed: [],
      stage_summaries: [],
      recommendation_summary: null,
      committee_summary: null,
      buffett_authority: null,
      server_valuation: null,
      limitations: [],
      note: probe.configured
        ? `Python FastAPI backend at ${probe.target_origin} is unreachable; executed Next.js live adapter fallback (Python authority NOT granted).`
        : "DSP_PYTHON_BACKEND_URL not configured; executed Next.js live adapter fallback (not classified as Python backend execution).",
    };
  }

  const targetUrl = `${probe.target_origin}/api/v1/analyse`;
  const headers = new Headers({
    Accept: "application/json",
    "Content-Type": "application/json",
    "X-Correlation-Id": correlationId,
  });
  const resolvedAuth = resolveBackendAuthHeader(authHeader);
  if (resolvedAuth) headers.set("Authorization", resolvedAuth);

  const t0 = Date.now();
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ENGINE_TIMEOUT_MS);
    try {
      const res = await fetch(targetUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        cache: "no-store",
        signal: controller.signal,
      });
      const latencyMs = Date.now() - t0;
      const text = await res.text();
      let parsed: Record<string, unknown> | null = null;
      try {
        const candidate = JSON.parse(text);
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
          parsed = candidate as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }

      if (res.status === 401 || res.status === 403) {
        return {
          attempted: true,
          executed: false,
          status_code: "AUTHENTICATION_FAILED",
          python_authority_verified: false,
          attempts: attempt,
          correlation_id: correlationId,
          error_classification: "AUTHENTICATION_FAILED",
          target_origin: probe.target_origin,
          http_status: res.status,
          latency_ms: latencyMs,
          shared_evidence_reused: Boolean(requestBody.financial_statements),
          analysis_id: null,
          audit_reference: null,
          provenance_persisted: false,
          pipeline_version: null,
          stages_executed: [],
          stage_summaries: [],
          recommendation_summary: null,
          committee_summary: null,
          buffett_authority: null,
          server_valuation: null,
          limitations: asStringArray(parsed?.limitations),
          note: `Python FastAPI rejected request with HTTP ${res.status} (AUTHENTICATION_FAILED); fallback never bypasses Python authority.`,
        };
      }

      // Retry transient 5xx only
      if (res.status >= 500 && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 150 * attempt));
        continue;
      }

      if (res.status < 200 || res.status >= 300 || !parsed || parsed.ok !== true) {
        const payloadObj =
          parsed?.payload && typeof parsed.payload === "object"
            ? (parsed.payload as Record<string, unknown>)
            : null;
        const valuationExplicitlyBlocked =
          payloadObj?.authorized_for_valuation === false ||
          parsed?.capability === "buffett_research_unavailable" ||
          asStringArray(parsed?.errors).includes("BUFFETT_EVIDENCE_UNAVAILABLE");
        return {
          attempted: true,
          executed: false,
          status_code: valuationExplicitlyBlocked
            ? "VALUATION_BLOCKED"
            : "PYTHON_BACKEND_UNAVAILABLE",
          python_authority_verified: false,
          attempts: attempt,
          correlation_id: correlationId,
          error_classification: valuationExplicitlyBlocked
            ? "VALUATION_BLOCKED"
            : res.status === 422
              ? "VALIDATION_ERROR"
              : "UPSTREAM_ERROR",
          target_origin: probe.target_origin,
          http_status: res.status,
          latency_ms: latencyMs,
          shared_evidence_reused: Boolean(requestBody.financial_statements),
          analysis_id: typeof parsed?.analysis_id === "string" ? parsed.analysis_id : null,
          audit_reference: typeof parsed?.audit_reference === "string" ? parsed.audit_reference : null,
          provenance_persisted: Boolean(parsed?.provenance_persisted),
          pipeline_version: null,
          stages_executed: [],
          stage_summaries: [],
          recommendation_summary: null,
          committee_summary: null,
          buffett_authority: null,
          server_valuation: null,
          limitations: asStringArray(parsed?.limitations),
          note: valuationExplicitlyBlocked
            ? `Python FastAPI explicitly blocked valuation (HTTP ${res.status}); TypeScript fallback preserves VALUATION_BLOCKED boundary.`
            : `Python FastAPI POST /api/v1/analyse returned HTTP ${res.status}; fell back to Next.js live financial engines.`,
        };
      }

      const payload = (parsed.payload ?? {}) as Record<string, unknown>;
      const stageSummaries = Array.isArray(payload.stage_summaries)
        ? (payload.stage_summaries.filter((x) => x && typeof x === "object") as Array<Record<string, unknown>>)
        : [];
      const stagesExecuted = stageSummaries
        .map((s) => (typeof s.stage === "string" ? s.stage : ""))
        .filter(Boolean);
      const authForValuation = payload.authorized_for_valuation === true;

      return {
        attempted: true,
        executed: true,
        status_code: authForValuation ? "PYTHON_BACKEND_CONNECTED" : "RESEARCH_ONLY",
        python_authority_verified: authForValuation,
        attempts: attempt,
        correlation_id: correlationId,
        error_classification: "NONE",
        target_origin: probe.target_origin,
        http_status: res.status,
        latency_ms: latencyMs,
        shared_evidence_reused: Boolean(requestBody.financial_statements),
        analysis_id: typeof parsed.analysis_id === "string" ? parsed.analysis_id : null,
        audit_reference:
          typeof parsed.audit_reference === "string"
            ? parsed.audit_reference
            : typeof parsed.analysis_id === "string"
              ? parsed.analysis_id
              : null,
        provenance_persisted: Boolean(parsed.provenance_persisted),
        pipeline_version:
          typeof parsed.pipeline_version === "string" ? parsed.pipeline_version : probe.pipeline_version,
        stages_executed: stagesExecuted,
        stage_summaries: stageSummaries,
        recommendation_summary:
          payload.recommendation_summary && typeof payload.recommendation_summary === "object"
            ? (payload.recommendation_summary as Record<string, unknown>)
            : null,
        committee_summary:
          payload.committee_summary && typeof payload.committee_summary === "object"
            ? (payload.committee_summary as Record<string, unknown>)
            : null,
        buffett_authority:
          payload.buffett_authority && typeof payload.buffett_authority === "object"
            ? (payload.buffett_authority as Record<string, unknown>)
            : null,
        server_valuation:
          payload.server_valuation && typeof payload.server_valuation === "object"
            ? (payload.server_valuation as Record<string, unknown>)
            : null,
        limitations: asStringArray(parsed.limitations),
        note: `Executed ${stagesExecuted.length} Python FastAPI analytical stages at ${probe.target_origin} in ${latencyMs}ms reusing verified shared financial evidence.`,
      };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 150 * attempt));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  cachedProbe = null;
  return {
    attempted: true,
    executed: false,
    status_code: "PYTHON_BACKEND_UNAVAILABLE",
    python_authority_verified: false,
    attempts: maxAttempts,
    correlation_id: correlationId,
    error_classification: "UNREACHABLE",
    target_origin: probe.target_origin,
    http_status: null,
    latency_ms: Date.now() - t0,
    shared_evidence_reused: Boolean(requestBody.financial_statements),
    analysis_id: null,
    audit_reference: null,
    provenance_persisted: false,
    pipeline_version: null,
    stages_executed: [],
    stage_summaries: [],
    recommendation_summary: null,
    committee_summary: null,
    buffett_authority: null,
    server_valuation: null,
    limitations: [],
    note:
      lastError instanceof Error
        ? `Python FastAPI execution error (${lastError.message}); fell back to Next.js live pipeline.`
        : "Python FastAPI execution failed; fell back to Next.js live pipeline.",
  };
}

export async function invokePythonInternalResearchCase(options: {
  requestBody: InternalResearchCaseRequest;
  probe: PythonBackendProbeStatus;
  correlationId: string;
  authHeader: string;
}): Promise<{
  ok: boolean;
  status_code: Phase13BackendStatus;
  http_status: number | null;
  payload: Record<string, unknown> | null;
  detail: string;
}> {
  const { requestBody, probe, correlationId, authHeader } = options;
  if (!authHeader.trim()) {
    return {
      ok: false,
      status_code: "AUTHENTICATION_FAILED",
      http_status: 401,
      payload: null,
      detail: "Admin authorization header is mandatory for POST /api/v1/admin/research/case.",
    };
  }
  if (!probe.connected || !probe.target_origin) {
    return {
      ok: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      http_status: null,
      payload: null,
      detail: "Python FastAPI backend unavailable for internal research case.",
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ENGINE_TIMEOUT_MS);
  try {
    const res = await fetch(`${probe.target_origin}/api/v1/admin/research/case`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader,
        "X-Correlation-Id": correlationId,
      },
      body: JSON.stringify(requestBody),
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(text);
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status_code: "AUTHENTICATION_FAILED",
        http_status: res.status,
        payload: parsed,
        detail: `Python FastAPI admin research route returned HTTP ${res.status}.`,
      };
    }
    if (res.status >= 200 && res.status < 300 && parsed?.ok === true) {
      return {
        ok: true,
        status_code: "RESEARCH_ONLY",
        http_status: res.status,
        payload: parsed,
        detail: "Bounded internal research case completed (research-only; never grants valuation authority).",
      };
    }
    return {
      ok: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      http_status: res.status,
      payload: parsed,
      detail: `Python FastAPI admin research route returned HTTP ${res.status}.`,
    };
  } catch (err) {
    return {
      ok: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      http_status: null,
      payload: null,
      detail: err instanceof Error ? err.message : "Network error invoking internal research case.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPythonAnalyseProvenance(options: {
  analysisId: string;
  probe: PythonBackendProbeStatus;
  correlationId: string;
  authHeader?: string | null;
}): Promise<{
  ok: boolean;
  status_code: Phase13BackendStatus;
  http_status: number | null;
  provenance: Record<string, unknown> | null;
}> {
  const { analysisId, probe, correlationId, authHeader } = options;
  if (!probe.connected || !probe.target_origin || !/^[A-Za-z0-9_-]{4,128}$/.test(analysisId)) {
    return {
      ok: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      http_status: null,
      provenance: null,
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS * 2);
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Correlation-Id": correlationId,
    };
    const resolvedAuth = resolveBackendAuthHeader(authHeader);
    if (resolvedAuth) headers.Authorization = resolvedAuth;
    const res = await fetch(
      `${probe.target_origin}/api/v1/analyse/provenance/${encodeURIComponent(analysisId)}`,
      { method: "GET", headers, cache: "no-store", signal: controller.signal },
    );
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(text);
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        status_code: "AUTHENTICATION_FAILED",
        http_status: res.status,
        provenance: null,
      };
    }
    return {
      ok: res.status >= 200 && res.status < 300 && parsed?.ok === true,
      status_code:
        res.status >= 200 && res.status < 300
          ? "PYTHON_BACKEND_CONNECTED"
          : "PYTHON_BACKEND_UNAVAILABLE",
      http_status: res.status,
      provenance:
        parsed?.provenance && typeof parsed.provenance === "object"
          ? (parsed.provenance as Record<string, unknown>)
          : null,
    };
  } catch {
    return {
      ok: false,
      status_code: "PYTHON_BACKEND_UNAVAILABLE",
      http_status: null,
      provenance: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function tryProxyToPythonBackend(
  subpath: string,
  request: NextRequest,
  correlationId: string,
): Promise<NextResponse | null> {
  if (
    subpath === "health" ||
    subpath === "analyse" ||
    subpath.startsWith("diagnostics/")
  ) {
    return null;
  }

  const probe = await probePythonBackendStatus();
  if (!probe.connected || !probe.target_origin) return null;

  const safeSubpath = subpath.replace(/^\/+/, "");
  const query = request.nextUrl.search || "";
  const targetUrl = `${probe.target_origin}/api/v1/${safeSubpath}${query}`;

  const forwardHeaders = new Headers();
  forwardHeaders.set("Accept", "application/json");
  forwardHeaders.set("X-Correlation-Id", correlationId);
  const contentType = request.headers.get("content-type");
  if (contentType) forwardHeaders.set("Content-Type", contentType);
  const auth = request.headers.get("authorization");
  if (auth) forwardHeaders.set("Authorization", auth);
  const cookie = request.headers.get("cookie");
  if (cookie) forwardHeaders.set("Cookie", cookie);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  try {
    const body =
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : await request.clone().text();
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      cache: "no-store",
      signal: controller.signal,
    });

    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "X-Correlation-Id": correlationId,
        "X-DSP-Execution-Layer": "python_fastapi",
        "X-DSP-Backend-Origin": probe.target_origin,
        ...(probe.platform_version ? { "X-DSP-Python-Platform-Version": probe.platform_version } : {}),
      },
    });
  } catch {
    cachedProbe = null;
    return null;
  } finally {
    clearTimeout(timer);
  }
}
