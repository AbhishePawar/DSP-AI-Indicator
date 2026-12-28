import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyPhase13RunStatus,
  fetchPythonAnalyseProvenance,
  invokePythonCompositionEngine,
  invokePythonInternalResearchCase,
  resetPythonBackendProbeForTests,
  type PythonBackendProbeStatus,
} from "../pythonBackendBridge";

function connectedProbe(origin = "https://api.dsp.example"): PythonBackendProbeStatus {
  return {
    configured: true,
    connected: true,
    status_code: "PYTHON_BACKEND_CONNECTED",
    target_origin: origin,
    execution_layer: "python_fastapi",
    last_checked_at: new Date().toISOString(),
    latency_ms: 12,
    health_http_status: 200,
    health_endpoint_used: "/api/v1/health",
    version_verified: true,
    platform_version: "2.3.0",
    pipeline_version: "2.3.0-v2",
    capabilities_verified: true,
    capabilities_count: 8,
    analytical_modules: ["valuation", "financial_strength"],
    pipeline_stages: ["evidence", "valuation"],
    supported_reports: ["institutional_17"],
    package_versions: {},
    platform_capabilities: ["compose_intelligence"],
    detail: "Connected",
  };
}

describe("Phase 13 Cross-Language Backend Connectivity & Authority Boundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetPythonBackendProbeForTests();
  });

  it("classifies all 7 explicit Phase 13 runtime status codes honestly without bypassing Python authority", () => {
    const baseExec = {
      attempted: true,
      executed: true,
      python_authority_verified: true,
      error_classification: "NONE" as const,
      target_origin: "https://api.dsp.example",
      http_status: 200,
      latency_ms: 20,
      shared_evidence_reused: true,
      analysis_id: "anl_1",
      pipeline_version: "2.3.0",
      stages_executed: ["evidence", "valuation"],
      stage_summaries: [],
      recommendation_summary: null,
      committee_summary: null,
      buffett_authority: null,
      server_valuation: null,
      limitations: [],
      note: "ok",
    };

    expect(
      classifyPhase13RunStatus({
        pythonProbeConnected: true,
        pythonExecution: { ...baseExec, executed: false, error_classification: "AUTHENTICATION_FAILED" },
        reconciliationOverallStatus: "VERIFIED",
        valuationPermitted: true,
        reportComplete: true,
      }),
    ).toEqual({
      status_code: "AUTHENTICATION_FAILED",
      python_authority_verified: false,
      fallback_bypasses_python_authority: false,
    });

    expect(
      classifyPhase13RunStatus({
        pythonProbeConnected: false,
        pythonExecution: { ...baseExec, executed: false, python_authority_verified: false },
        reconciliationOverallStatus: "VERIFIED",
        valuationPermitted: true,
        reportComplete: true,
      }).status_code,
    ).toBe("PYTHON_BACKEND_UNAVAILABLE");

    expect(
      classifyPhase13RunStatus({
        pythonProbeConnected: true,
        pythonExecution: baseExec,
        reconciliationOverallStatus: "CONFLICTING",
        valuationPermitted: true,
        reportComplete: true,
      }).status_code,
    ).toBe("EVIDENCE_INCOMPLETE");

    expect(
      classifyPhase13RunStatus({
        pythonProbeConnected: true,
        pythonExecution: baseExec,
        reconciliationOverallStatus: "VERIFIED",
        valuationPermitted: false,
        reportComplete: true,
      }).status_code,
    ).toBe("VALUATION_BLOCKED");

    expect(
      classifyPhase13RunStatus({
        pythonProbeConnected: true,
        pythonExecution: baseExec,
        reconciliationOverallStatus: "VERIFIED",
        valuationPermitted: true,
        reportComplete: false,
      }).status_code,
    ).toBe("RESEARCH_ONLY");

    expect(
      classifyPhase13RunStatus({
        pythonProbeConnected: true,
        pythonExecution: baseExec,
        reconciliationOverallStatus: "VERIFIED",
        valuationPermitted: true,
        reportComplete: true,
      }),
    ).toEqual({
      status_code: "REPORT_COMPLETE",
      python_authority_verified: true,
      fallback_bypasses_python_authority: false,
    });
  });

  it("classifies 401/403 as AUTHENTICATION_FAILED without retrying", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: false, detail: "Invalid token" }), { status: 403 }),
    );
    const res = await invokePythonCompositionEngine({
      requestBody: {
        ticker: "TCS",
        exchange: "NSE",
        company: "TCS",
        mode: "buffett",
        stop_on_stage_failure: false,
      },
      probe: connectedProbe(),
      correlationId: "corr-auth-403",
      authHeader: "Bearer bad-token",
      maxRetries: 2,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res.executed).toBe(false);
    expect(res.status_code).toBe("AUTHENTICATION_FAILED");
    expect(res.error_classification).toBe("AUTHENTICATION_FAILED");
    expect(res.python_authority_verified).toBe(false);
  });

  it("retries transient 503 once and preserves VALUATION_BLOCKED when Python blocks Buffett valuation", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("temporary overload", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            capability: "buffett_research_unavailable",
            errors: ["BUFFETT_EVIDENCE_UNAVAILABLE"],
            payload: { authorized_for_valuation: false },
            limitations: ["Buffett analysis requires eligible financial and market evidence."],
          }),
          { status: 200 },
        ),
      );

    const res = await invokePythonCompositionEngine({
      requestBody: {
        ticker: "TCS",
        exchange: "NSE",
        company: "TCS",
        mode: "buffett",
        stop_on_stage_failure: false,
      },
      probe: connectedProbe(),
      correlationId: "corr-retry-block",
      maxRetries: 1,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(res.attempts).toBe(2);
    expect(res.status_code).toBe("VALUATION_BLOCKED");
    expect(res.error_classification).toBe("VALUATION_BLOCKED");
    expect(res.python_authority_verified).toBe(false);
  });

  it("enforces admin auth on POST /api/v1/admin/research/case and retrieves provenance cleanly", async () => {
    const missingAuth = await invokePythonInternalResearchCase({
      requestBody: {
        symbol: "TCS",
        exchange: "NSE",
        isin: "INE467B01029",
        currency: "INR",
        asset_class: "equity",
        period_end: "2025-03-31",
        accounting_basis: "consolidated",
      },
      probe: connectedProbe(),
      correlationId: "corr-irc-noauth",
      authHeader: "",
    });
    expect(missingAuth.ok).toBe(false);
    expect(missingAuth.status_code).toBe("AUTHENTICATION_FAILED");

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            status: "candidate_found",
            financial_metrics_verified: false,
            authorized_for_valuation: false,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            capability: "investment_provenance",
            provenance: { analysis_id: "anl_tcs_2025", ticker: "TCS" },
          }),
          { status: 200 },
        ),
      );

    const ircRes = await invokePythonInternalResearchCase({
      requestBody: {
        symbol: "TCS",
        exchange: "NSE",
        isin: "INE467B01029",
        currency: "INR",
        asset_class: "equity",
        period_end: "2025-03-31",
        accounting_basis: "consolidated",
      },
      probe: connectedProbe(),
      correlationId: "corr-irc-ok",
      authHeader: "Bearer admin-jwt",
    });
    expect(ircRes.ok).toBe(true);
    expect(ircRes.status_code).toBe("RESEARCH_ONLY");

    const provRes = await fetchPythonAnalyseProvenance({
      analysisId: "anl_tcs_2025",
      probe: connectedProbe(),
      correlationId: "corr-prov-ok",
      authHeader: "Bearer admin-jwt",
    });
    expect(provRes.ok).toBe(true);
    expect(provRes.status_code).toBe("PYTHON_BACKEND_CONNECTED");
    expect(provRes.provenance?.ticker).toBe("TCS");
  });
});
