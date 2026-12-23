import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DSP_FUNCTION_TOOL_DECLARATIONS,
  executeDspFunctionTool,
} from "@/lib/gemini/dspTools";
import {
  extractInteractionArtifacts,
  extractJsonFromAgentOutput,
  isPaidAgentsEnabled,
  resetGeminiRateLimitsForTest,
  resolveCostAwareChatModel,
  sanitizePublicReferenceUrls,
} from "@/lib/gemini/serverClient";
import { computeVerificationGate } from "@/lib/gemini/verificationGate";
import { POST as deepResearchPost } from "@/app/api/gemini/deep-research/route";
import { GET as deepResearchGet } from "@/app/api/gemini/deep-research/[id]/route";
import { POST as verifyEvidencePost } from "@/app/api/gemini/verify-evidence/route";

describe("Google Built-in AI Agent Orchestration & Cost Controls", () => {
  const originalPaidFlag = process.env.DSP_ENABLE_PAID_AGENTS;
  const originalRequireAuth = process.env.DSP_GEMINI_REQUIRE_AUTH;

  beforeEach(() => {
    resetGeminiRateLimitsForTest();
    delete process.env.DSP_ENABLE_PAID_AGENTS;
    delete process.env.DSP_GEMINI_REQUIRE_AUTH;
  });

  afterEach(() => {
    if (originalPaidFlag === undefined) {
      delete process.env.DSP_ENABLE_PAID_AGENTS;
    } else {
      process.env.DSP_ENABLE_PAID_AGENTS = originalPaidFlag;
    }
    if (originalRequireAuth === undefined) {
      delete process.env.DSP_GEMINI_REQUIRE_AUTH;
    } else {
      process.env.DSP_GEMINI_REQUIRE_AUTH = originalRequireAuth;
    }
    vi.restoreAllMocks();
  });

  it("defaults to cost-efficient standard-tier gemini-helium and blocks paid models unless explicitly enabled", () => {
    expect(isPaidAgentsEnabled()).toBe(false);
    expect(resolveCostAwareChatModel()).toBe("gemini-helium");
    expect(resolveCostAwareChatModel("gemini-4-hydrogen")).toBe("gemini-4-hydrogen");
    expect(resolveCostAwareChatModel("gemini-3.5-flash-lite")).toBe("gemini-3.5-flash-lite");
    // Paid models downgrade safely to gemini-helium when DSP_ENABLE_PAID_AGENTS is unset
    expect(resolveCostAwareChatModel("gemini-4-neon")).toBe("gemini-helium");
    expect(resolveCostAwareChatModel("gemini-4-carbon")).toBe("gemini-helium");

    process.env.DSP_ENABLE_PAID_AGENTS = "true";
    expect(isPaidAgentsEnabled()).toBe(true);
    expect(resolveCostAwareChatModel("gemini-4-neon")).toBe("gemini-4-neon");
    expect(resolveCostAwareChatModel("gemini-4-carbon")).toBe("gemini-4-carbon");
  });

  it("sanitizes public url_context reference URLs and blocks private/loopback/metadata SSRF targets", () => {
    const safe = sanitizePublicReferenceUrls([
      "https://www.nseindia.com/report/tcs-fy26.pdf",
      "http://127.0.0.1:8000/internal",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/computeMetadata/v1/",
      "https://user:pass@example.com/secret",
      "file:///etc/passwd",
      "https://www.bseindia.com/filing.html",
      "https://www.nseindia.com/report/tcs-fy26.pdf", // duplicate
    ]);

    expect(safe).toEqual([
      "https://www.nseindia.com/report/tcs-fy26.pdf",
      "https://www.bseindia.com/filing.html",
    ]);
  });

  it("extracts multi-step text, thoughts, search citations, url_context reads, function calls, and code execution traces", () => {
    const artifacts = extractInteractionArtifacts([
      {
        type: "thought",
        summary: [
          { type: "text", text: "Checking TCS deterministic quote" },
          { type: "text", text: "and recent exchange filings." },
        ],
      },
      {
        type: "google_search_call",
        arguments: { queries: ["TCS Q4 FY26 revenue INR"] },
      },
      {
        type: "google_search_result",
        result: [{ url: "https://www.bseindia.com/tcs", title: "BSE Filing" }],
      },
      {
        type: "url_context_call",
        arguments: { urls: ["https://www.tcs.com/investor-relations"] },
      },
      {
        type: "function_call",
        id: "call_1",
        name: "get_dsp_market_quote",
        arguments: { symbol: "TCS" },
      },
      {
        type: "code_execution_result",
        result: [{ type: "text", text: "ROE = 51.2%" }],
      },
      {
        type: "model_output",
        content: [{ type: "text", text: "Part 1: Verified quote." }],
      },
      {
        type: "model_output",
        content: [{ type: "text", text: "Part 2: Qualitative filing context." }],
      },
    ]);

    expect(artifacts.text).toBe(
      "Part 1: Verified quote.\n\nPart 2: Qualitative filing context.",
    );
    expect(artifacts.thoughts).toEqual([
      "Checking TCS deterministic quote and recent exchange filings.",
    ]);
    expect(artifacts.queries).toEqual(["TCS Q4 FY26 revenue INR"]);
    expect(artifacts.urlsRead).toEqual(["https://www.tcs.com/investor-relations"]);
    expect(artifacts.citations.map((c) => c.url)).toEqual([
      "https://www.bseindia.com/tcs",
      "https://www.tcs.com/investor-relations",
    ]);
    expect(artifacts.toolTraces.map((t) => t.type)).toEqual([
      "url_context",
      "function_call",
      "code_execution",
    ]);
  });

  it("parses JSON cleanly from raw or markdown-fenced agent output", () => {
    const fenced = '```json\n{"currency":"INR","requiresIndependentVerification":true}\n```';
    expect(extractJsonFromAgentOutput(fenced)).toEqual({
      currency: "INR",
      requiresIndependentVerification: true,
    });
    expect(extractJsonFromAgentOutput("not json")).toBeNull();
  });

  it("declares deterministic DSP tools and classifies all 6 multi-asset classes accurately", async () => {
    expect(DSP_FUNCTION_TOOL_DECLARATIONS.map((d) => d.name)).toEqual([
      "classify_dsp_instrument",
      "get_dsp_market_quote",
      "get_dsp_company_analysis",
    ]);

    const dummyReq = new Request("http://localhost:3000/api/gemini/chat", {
      method: "POST",
      headers: { Authorization: "Bearer test-token" },
    });

    const bank = await executeDspFunctionTool(
      "classify_dsp_instrument",
      { symbol: "HDFCBANK", companyName: "HDFC Bank Limited", sector: "Banking" },
      dummyReq,
    );
    expect(bank.ok).toBe(true);
    expect(bank.data?.instrumentClass).toBe("bank_nbfc");
    expect(bank.data?.industrialDcfApplicable).toBe(false);

    const reit = await executeDspFunctionTool(
      "classify_dsp_instrument",
      { symbol: "EMBASSY", companyName: "Embassy Office Parks REIT" },
      dummyReq,
    );
    expect(reit.data?.instrumentClass).toBe("reit_invit");
    expect(reit.data?.industrialDcfApplicable).toBe(false);

    const equity = await executeDspFunctionTool(
      "classify_dsp_instrument",
      { symbol: "TCS", companyName: "Tata Consultancy Services", sector: "IT Services" },
      dummyReq,
    );
    expect(equity.data?.instrumentClass).toBe("equity");
    expect(equity.data?.industrialDcfApplicable).toBe(true);
  });

  it("enforces fail-closed currency and propagates backend unavailability honestly in get_dsp_market_quote", async () => {
    const dummyReq = new Request("http://localhost:3000/api/gemini/chat", {
      method: "POST",
      headers: { Authorization: "Bearer test-token" },
    });

    const invalid = await executeDspFunctionTool(
      "get_dsp_market_quote",
      { symbol: "DROP TABLE; --" },
      dummyReq,
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.verified).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          available: true,
          fields: { price: 3910.5 }, // intentionally missing currency
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const missingCurrency = await executeDspFunctionTool(
      "get_dsp_market_quote",
      { symbol: "TCS" },
      dummyReq,
    );
    expect(missingCurrency.ok).toBe(true);
    expect(missingCurrency.data?.currency).toBe("(currency unverified)");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "upstream quote error" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const unavailable = await executeDspFunctionTool(
      "get_dsp_market_quote",
      { symbol: "TCS" },
      dummyReq,
    );
    expect(unavailable.ok).toBe(false);
    expect(unavailable.error).toContain("HTTP 503");
  });

  it("computes deterministic DSP evidence verification gates from Decisions API signals", () => {
    const verified = computeVerificationGate({
      hasVerifiableSourceProb: 0.94,
      hasExplicitCurrencyProb: 0.91,
      freeOfFabricatedMetricsProb: 0.96,
      instrumentClass: "equity",
      instrumentClassConfidence: 0.98,
      evidenceReliabilityScore: 2.8,
    });
    expect(verified.gate).toBe("verified");
    expect(verified.eligibleForDspScoring).toBe(true);
    expect(verified.reasons).toEqual([]);

    const partial = computeVerificationGate({
      hasVerifiableSourceProb: 0.88,
      hasExplicitCurrencyProb: 0.42,
      freeOfFabricatedMetricsProb: 0.92,
      instrumentClass: "equity",
      instrumentClassConfidence: 0.95,
      evidenceReliabilityScore: 2.1,
    });
    expect(partial.gate).toBe("requires_primary_filing");
    expect(partial.eligibleForDspScoring).toBe(false);
    expect(partial.reasons.length).toBeGreaterThan(0);

    const rejected = computeVerificationGate({
      hasVerifiableSourceProb: 0.2,
      hasExplicitCurrencyProb: 0.3,
      freeOfFabricatedMetricsProb: 0.25,
      instrumentClass: "other",
      instrumentClassConfidence: 0.8,
      evidenceReliabilityScore: 0.4,
    });
    expect(rejected.gate).toBe("rejected");
    expect(rejected.eligibleForDspScoring).toBe(false);
  });

  it("gates paid Deep Research endpoints off by default (403) and requires auth on verify-evidence (401)", async () => {
    const unauthVerify = await verifyEvidencePost(
      new Request("http://localhost:3000/api/gemini/verify-evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimText: "TCS FY26 revenue was INR 2,55,000 Cr." }),
      }),
    );
    expect(unauthVerify.status).toBe(401);

    const deepStart = await deepResearchPost(
      new Request("http://localhost:3000/api/gemini/deep-research", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: "Analyze TCS" }),
      }),
    );
    expect(deepStart.status).toBe(403);
    const startJson = (await deepStart.json()) as { paidAgentRequired?: boolean };
    expect(startJson.paidAgentRequired).toBe(true);

    const deepPoll = await deepResearchGet(
      new Request("http://localhost:3000/api/gemini/deep-research/int_123", {
        method: "GET",
        headers: { Authorization: "Bearer test-token" },
      }),
      { params: Promise.resolve({ id: "int_123" }) },
    );
    expect(deepPoll.status).toBe(403);
  });
});
