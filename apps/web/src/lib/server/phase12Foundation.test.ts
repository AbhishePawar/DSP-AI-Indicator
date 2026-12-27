import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AgentDescriptor, StandardAgent } from "./agents/contracts";
import { SharedFinancialEvidenceStore } from "./agents/evidenceStore";
import {
  AgentMonitoringService,
  AgentRegistry,
  DEFAULT_EXECUTION_BUDGET,
  ExecutionBudgetController,
  FIFTY_FOUR_AGENT_CATALOGUE,
  MasterResearchOrchestrator,
  ProviderRouter,
  RESEARCH_MODE_BUDGETS,
  resolveExecutionBudget,
  TaskDependencyManager,
} from "./agents/foundation";
import {
  computeBuffettOwnerEarningsAnalysis,
  computeContrarianRedTeamAnalysis,
  computeReverseDcfExpectations,
  registerAllSpecialistAgents,
} from "./agents/specialists";
import {
  classifyDocumentType,
  computeDocumentId,
  extractPublicationDate,
  isAllowedFinancialDocumentUrl,
} from "./documentAnalyzer";
import { extractPdfTextBounded } from "./pdfTextExtractor";
import {
  probePythonBackendStatus,
  resetPythonBackendProbeForTests,
  resolveConfiguredPythonBackendOrigin,
} from "./pythonBackendBridge";
import {
  buildValuationAssumptionLedger,
  computeAlignedReturns,
  computeFcffFcfeReconciliation,
  computeStatisticalOlsBeta,
} from "./valuationReconciliation";

/**
 * Helper: builds a minimal valid multi-page PDF buffer with FlateDecode streams
 * and an optional ToUnicode CMap for deterministic unit testing.
 */
function buildSyntheticPdfBuffer(pages: string[], withCmap = false): Buffer {
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  let objId = 1;

  if (withCmap) {
    const cmapText = [
      "/CIDInit /ProcSet findresource begin",
      "1 beginbfchar",
      "<0041> <0041>",
      "endbfchar",
      "1 beginbfrange",
      "<0042> <005A> <0042>",
      "endbfrange",
      "end",
    ].join("\n");
    const cmapBuf = deflateSync(Buffer.from(cmapText, "latin1"));
    chunks.push(
      Buffer.from(
        `${objId} 0 obj\n<< /Filter /FlateDecode /Length ${cmapBuf.length} >>\nstream\n`,
        "latin1",
      ),
      cmapBuf,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    );
    objId += 1;
  }

  for (const pageText of pages) {
    const escaped = pageText.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    const streamBody = `BT /F1 11 Tf (${escaped}) Tj ET`;
    const compressed = deflateSync(Buffer.from(streamBody, "latin1"));
    chunks.push(
      Buffer.from(`${objId} 0 obj\n<< /Type /Page /Contents ${objId + 1} 0 R >>\nendobj\n`, "latin1"),
    );
    objId += 1;
    chunks.push(
      Buffer.from(
        `${objId} 0 obj\n<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
        "latin1",
      ),
      compressed,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    );
    objId += 1;
  }

  chunks.push(Buffer.from("%%EOF\n", "latin1"));
  return Buffer.concat(chunks);
}

describe("Phase 12 — Bounded PDF Extraction & Document Intelligence", () => {
  it("extracts page-referenced text from compressed FlateDecode PDFs with ToUnicode CMap", () => {
    const pdf = buildSyntheticPdfBuffer(
      [
        "CARE Ratings Reaffirmed CARE AAA Stable for PowerGrid InvIT FY26",
        "Liquidity Strong with Debt Service Coverage Ratio 2.4x and LTV 19.5%",
      ],
      true,
    );

    const res = extractPdfTextBounded(pdf);
    expect(res.ok).toBe(true);
    expect(res.is_valid_pdf).toBe(true);
    expect(res.pages_extracted).toBe(2);
    expect(res.pages[0]?.page_number).toBe(1);
    expect(res.pages[0]?.text).toContain("CARE AAA Stable");
    expect(res.pages[1]?.page_number).toBe(2);
    expect(res.pages[1]?.text).toContain("LTV 19.5%");
    expect(res.truncated_by_budget).toBe(false);
  });

  it("rejects non-PDF payloads cleanly without fabricating content", () => {
    const htmlPayload = Buffer.from("<html><body>ASP.NET viewer shell</body></html>", "utf8");
    const res = extractPdfTextBounded(htmlPayload);
    expect(res.ok).toBe(false);
    expect(res.is_valid_pdf).toBe(false);
    expect(res.extracted_chars).toBe(0);
    expect(res.pages).toHaveLength(0);
  });

  it("enforces maxPages budget and flags truncation honestly", () => {
    const pdf = buildSyntheticPdfBuffer([
      "Page one revenue summary Rs 1000 Cr",
      "Page two EBITDA margin 28 percent",
      "Page three net cash Rs 450 Cr",
    ]);
    const res = extractPdfTextBounded(pdf, { maxPages: 2 });
    expect(res.ok).toBe(true);
    expect(res.pages_extracted).toBe(2);
    expect(res.truncated_by_budget).toBe(true);
    expect(res.full_text).not.toContain("Page three");
  });

  it("handles image-only / scanned PDFs honestly with extracted_chars === 0", () => {
    const scanned = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF\n", "latin1");
    const res = extractPdfTextBounded(scanned);
    expect(res.is_valid_pdf).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.extracted_chars).toBe(0);
  });

  it("classifies financial document types, publication dates, document IDs, and SSRF allowlist", () => {
    expect(
      classifyDocumentType(
        "https://www.careratings.com/upload/CompanyFiles/PR/202609170913_POWERGRID_InvIT.pdf",
        "Rating update from CARE",
      ),
    ).toBe("care_rating");
    expect(
      classifyDocumentType(
        "https://www.bseindia.com/xml-data/corpfiling/AttachHis/Q3_FY26_Earnings_Transcript.pdf",
        "Q3 FY26 Earnings Call Transcript",
      ),
    ).toBe("earnings_transcript");
    expect(
      classifyDocumentType(
        "https://www.bseindia.com/bseplus/AnnualReport/532540/Annual_Report_FY25.pdf",
        "Integrated Annual Report FY25",
      ),
    ).toBe("annual_report");
    expect(
      classifyDocumentType(
        "https://www.bseindia.com/xml-data/corpfiling/Investor_Presentation_Q4.pdf",
        "Investor Presentation",
      ),
    ).toBe("investor_presentation");

    expect(
      extractPublicationDate(
        "https://www.careratings.com/upload/CompanyFiles/PR/202609170913_POWERGRID_InvIT.pdf",
        "Rating update",
      ),
    ).toBe("2026-09-17");
    expect(
      extractPublicationDate("https://www.bseindia.com/file.pdf", "Published 14 Nov 2025"),
    ).toBe("14 Nov 2025");

    expect(computeDocumentId("https://www.crisil.com/test.html")).toMatch(/^doc_[a-f0-9]{12}$/);
    expect(isAllowedFinancialDocumentUrl("https://www.careratings.com/report.pdf")).toBe(true);
    expect(isAllowedFinancialDocumentUrl("http://www.careratings.com/report.pdf")).toBe(false);
    expect(isAllowedFinancialDocumentUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedFinancialDocumentUrl("https://evil.example.com/report.pdf")).toBe(false);
  });
});

describe("Phase 12 — Statistical OLS Beta & Strict FCFF/FCFE Reconciliation", () => {
  it("computes exact OLS regression beta, Blume beta, and R² without any 0.75 heuristic floor", () => {
    // Construct 65 aligned daily price points where stock return = 0.50 * benchmark return + 0.0002
    const stockSeries: { date: string; close: number }[] = [];
    const benchSeries: { date: string; close: number }[] = [];
    let sClose = 100;
    let bClose = 1000;
    for (let i = 0; i < 66; i += 1) {
      const date = `2025-01-${String(i + 1).padStart(2, "0")}`;
      if (i > 0) {
        const bRet = ((i % 7) - 3) * 0.004 + (i % 2 === 0 ? 0.001 : -0.0005);
        const sRet = 0.5 * bRet + 0.0002;
        bClose *= 1 + bRet;
        sClose *= 1 + sRet;
      }
      stockSeries.push({ date, close: sClose });
      benchSeries.push({ date, close: bClose });
    }

    const { stockReturns, benchmarkReturns } = computeAlignedReturns(stockSeries, benchSeries);
    expect(stockReturns).toHaveLength(65);

    const beta = computeStatisticalOlsBeta({
      stockReturns,
      benchmarkReturns,
      benchmarkName: "NIFTY 50",
      frequency: "daily",
    });

    expect(beta.method).toBe("ols_regression");
    expect(beta.classification).toBe("verified");
    expect(beta.raw_beta).toBeCloseTo(0.5, 4);
    expect(beta.blume_adjusted_beta).toBeCloseTo(0.67 * 0.5 + 0.33, 4);
    expect(beta.r_squared).toBeCloseTo(1.0, 4);
    expect(beta.correlation).toBeCloseTo(1.0, 4);
  });

  it("refuses statistical beta when observation history is insufficient", () => {
    const res = computeStatisticalOlsBeta({
      stockReturns: [0.01, -0.02, 0.015],
      benchmarkReturns: [0.008, -0.01, 0.01],
      benchmarkName: "NIFTY 50",
      frequency: "daily",
    });
    expect(res.method).toBe("insufficient_history");
    expect(res.classification).toBe("unavailable");
    expect(res.raw_beta).toBeNull();
  });

  it("reconciles Ind-AS and US-GAAP strict FCFF/FCFE and flags material leverage distortion", () => {
    // Low-leverage Ind-AS company (like TCS)
    const lowLev = computeFcffFcfeReconciliation({
      accountingStandard: "ind_as_ifrs",
      operatingCashFlow: 48_900,
      grossCapex: 3_800,
      interestExpense: 790,
      effectiveTaxRatePct: 25,
      netBorrowing: -500,
      debtToEquity: 0.09,
    });
    expect(lowLev.basic_fcf).toBe(45_100);
    // Ind-AS: Strict FCFF = OCF - Interest*t - CapEx = 48900 - 197.5 - 3800 = 44902.5
    expect(lowLev.strict_unlevered_fcff).toBeCloseTo(44_902.5, 2);
    expect(lowLev.leverage_distortion_risk).toBe("low");
    expect(lowLev.approval_required_before_cutover).toBe(true);

    // High-leverage US-GAAP company
    const highLevUs = computeFcffFcfeReconciliation({
      accountingStandard: "us_gaap",
      operatingCashFlow: 10_000,
      grossCapex: 4_000,
      interestExpense: 2_500,
      effectiveTaxRatePct: 20,
      netBorrowing: 1_200,
      debtToEquity: 1.45,
    });
    expect(highLevUs.basic_fcf).toBe(6_000);
    // US-GAAP: Strict FCFF = OCF + Interest*(1-t) - CapEx = 10000 + 2000 - 4000 = 8000
    expect(highLevUs.strict_unlevered_fcff).toBe(8_000);
    // US-GAAP FCFE = Basic FCF + Net Borrowing = 6000 + 1200 = 7200
    expect(highLevUs.strict_fcfe).toBe(7_200);
    expect(highLevUs.leverage_distortion_risk).toBe("material");
    expect(highLevUs.approval_required_before_cutover).toBe(true);

    const ledger = buildValuationAssumptionLedger({
      beta: 0.85,
      betaStatistical: null,
      rfPct: 6.85,
      erpPct: 5.5,
      taxRatePct: 25.17,
      baseFcfLabel: "₹45,100 Cr",
      stage1GrowthPct: 9.5,
      terminalGrowthPct: 4.5,
      netCashBasis: "₹42,000 Cr net cash",
    });
    expect(ledger.find((e) => e.parameter === "Equity Beta (β)")?.classification).toBe("estimated");
    expect(ledger.find((e) => e.parameter === "Effective Tax Rate")?.classification).toBe("verified");
    expect(ledger.find((e) => e.parameter === "Stage-1 Growth Rate (5Y)")?.classification).toBe(
      "provisional",
    );
  });
});

describe("Phase 12 — Python FastAPI Connectivity Bridge", () => {
  const originalEnv = process.env.DSP_PYTHON_BACKEND_URL;

  afterEach(() => {
    resetPythonBackendProbeForTests();
    vi.restoreAllMocks();
    if (originalEnv === undefined) {
      delete process.env.DSP_PYTHON_BACKEND_URL;
    } else {
      process.env.DSP_PYTHON_BACKEND_URL = originalEnv;
    }
  });

  it("blocks cloud metadata hosts and container control-plane port 8000", () => {
    expect(resolveConfiguredPythonBackendOrigin("http://169.254.169.254").origin).toBeNull();
    expect(resolveConfiguredPythonBackendOrigin("http://127.0.0.1:8000").origin).toBeNull();
    expect(resolveConfiguredPythonBackendOrigin("http://localhost:8000/api/v1").origin).toBeNull();
    expect(resolveConfiguredPythonBackendOrigin("https://api.dsp-engine.internal/api/v1").origin).toBe(
      "https://api.dsp-engine.internal",
    );
  });

  it("verifies /health, /version, and /capabilities against a configured FastAPI backend", async () => {
    process.env.DSP_PYTHON_BACKEND_URL = "https://dsp-python.internal";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/health")) {
        return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      }
      if (url.endsWith("/api/v1/version")) {
        return new Response(
          JSON.stringify({ platform_version: "3.1.0-fastapi", pipeline_version: "3.1.0" }),
          { status: 200 },
        );
      }
      if (url.endsWith("/api/v1/capabilities")) {
        return new Response(
          JSON.stringify({ capabilities: ["dcf", "bank_pb", "reit_nav", "pdf_extraction"] }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    });

    const status = await probePythonBackendStatus(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(status.configured).toBe(true);
    expect(status.connected).toBe(true);
    expect(status.execution_layer).toBe("python_fastapi");
    expect(status.version_verified).toBe(true);
    expect(status.platform_version).toBe("3.1.0-fastapi");
    expect(status.capabilities_verified).toBe(true);
    expect(status.capabilities_count).toBe(4);
  });
});

describe("Phase 12 — Multi-Agent Foundation Architecture (54-Responsibility Compatible)", () => {
  it("registers all 54 unique logical responsibilities (A01–A54) in a valid acyclic DAG", () => {
    const registry = new AgentRegistry();
    const summary = registry.getSummary();

    expect(FIFTY_FOUR_AGENT_CATALOGUE).toHaveLength(54);
    expect(summary.total_logical_responsibilities).toBe(54);
    expect(summary.llm_agents_count).toBe(1); // Strictly batched, NEVER 54 LLM calls
    expect(summary.deterministic_agents_count).toBe(53);

    const codes = new Set(FIFTY_FOUR_AGENT_CATALOGUE.map((a) => a.code));
    const ids = new Set(FIFTY_FOUR_AGENT_CATALOGUE.map((a) => a.id));
    expect(codes.size).toBe(54);
    expect(ids.size).toBe(54);

    const dag = new TaskDependencyManager().buildExecutionWaves(registry.listDescriptors());
    expect(dag.ok).toBe(true);
    expect(dag.cycle_nodes).toHaveLength(0);
    expect(dag.waves.length).toBeGreaterThanOrEqual(4);
  });

  it("detects dependency cycles cleanly in TaskDependencyManager", () => {
    const cyclic: AgentDescriptor[] = [
      {
        code: "T1",
        id: "alpha",
        name: "Alpha",
        responsibility: "Cycle node A",
        domain: "data_acquisition",
        execution_mode: "deterministic_engine",
        implementation_status: "active_engine",
        backing_module: "test.ts",
        executable_function: "fnA",
        actual_data_provider: "test",
        permitted_tools: [],
        depends_on: ["beta"],
        required_evidence_keys: [],
        produced_evidence_keys: [],
        asset_classes: ["all"],
        uses_llm: false,
      },
      {
        code: "T2",
        id: "beta",
        name: "Beta",
        responsibility: "Cycle node B",
        domain: "data_acquisition",
        execution_mode: "deterministic_engine",
        implementation_status: "active_engine",
        backing_module: "test.ts",
        executable_function: "fnB",
        actual_data_provider: "test",
        permitted_tools: [],
        depends_on: ["alpha"],
        required_evidence_keys: [],
        produced_evidence_keys: [],
        asset_classes: ["all"],
        uses_llm: false,
      },
    ];
    const plan = new TaskDependencyManager().buildExecutionWaves(cyclic);
    expect(plan.ok).toBe(false);
    expect(plan.cycle_nodes).toEqual(expect.arrayContaining(["alpha", "beta"]));
  });

  it("enforces locked numeric immutability in SharedFinancialEvidenceStore", () => {
    const store = new SharedFinancialEvidenceStore();
    store.put("dcf_intrinsic_value", 3412.5, {
      source_agent_id: "two_stage_dcf_modeler",
      source_system: "financialPipeline.ts",
      classification: "verified",
      locked: true,
    });

    expect(() =>
      store.put("dcf_intrinsic_value", 9999.9, {
        source_agent_id: "batched_narrative_synthesizer",
        source_system: "gemini",
        classification: "provisional",
        locked: false,
      }),
    ).toThrow(/immutability violation/i);

    expect(store.get<number>("dcf_intrinsic_value")?.value).toBe(3412.5);
    expect(store.getConflicts()).toHaveLength(1);
    expect(store.getConflicts()[0]?.attempted_by).toBe("batched_narrative_synthesizer");
  });

  it("enforces ExecutionBudgetController LLM limits and executes verified topological waves", async () => {
    const budget = new ExecutionBudgetController({ ...DEFAULT_EXECUTION_BUDGET, max_llm_calls: 1 });
    const llmDesc = FIFTY_FOUR_AGENT_CATALOGUE.find((d) => d.uses_llm)!;
    expect(budget.canRun(llmDesc).allowed).toBe(true);
    budget.recordUsage({ llmCalls: 1 });
    expect(budget.canRun(llmDesc).allowed).toBe(false);

    const registry = new AgentRegistry();
    const monitor = new AgentMonitoringService();
    const orchestrator = new MasterResearchOrchestrator(registry, monitor, new ProviderRouter());

    const step1: StandardAgent = {
      descriptor: registry.getDescriptor("symbol_identity_resolver")!,
      async execute(_ctx, store) {
        store.put(
          "identity",
          { symbol: "TCS", exchange: "NSE" },
          {
            source_agent_id: "symbol_identity_resolver",
            source_system: "screener_in",
            classification: "verified",
            locked: true,
          },
        );
        return {
          status: "succeeded",
          produced_keys: ["identity"],
          llm_calls_used: 0,
          http_calls_used: 1,
          warnings: [],
        };
      },
    };
    const step2: StandardAgent = {
      descriptor: registry.getDescriptor("statement_normalizer")!,
      async execute(_ctx, store) {
        expect(store.get("identity")?.value).toEqual({ symbol: "TCS", exchange: "NSE" });
        store.put(
          "normalized_statements",
          { years: 10 },
          {
            source_agent_id: "statement_normalizer",
            source_system: "financialPipeline.ts",
            classification: "verified",
            locked: true,
          },
        );
        return {
          status: "succeeded",
          produced_keys: ["normalized_statements"],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
        };
      },
    };
    registry.registerImplementation(step1);
    registry.registerImplementation(step2);

    const run = await orchestrator.run({
      context: {
        run_id: "test-run-01",
        correlation_id: "corr-01",
        symbol: "TCS",
        asset_class: "equity",
      },
      agentIds: ["statement_normalizer", "symbol_identity_resolver"],
    });

    expect(run.waves_count).toBe(2);
    expect(run.verification.verified).toBe(true);
    expect(run.evidence_keys).toEqual(expect.arrayContaining(["identity", "normalized_statements"]));
    expect(monitor.getSummary().total_runs_recorded).toBe(1);
    expect(monitor.getSummary().verified_runs).toBe(1);
  });

  it("registers executable handlers for all 54 responsibilities and enforces configurable research-mode budgets", () => {
    const registry = new AgentRegistry();
    registerAllSpecialistAgents(registry);
    const summary = registry.getSummary();
    expect(summary.total_logical_responsibilities).toBe(54);
    expect(summary.registered_executable_agents).toBe(54);

    expect(RESEARCH_MODE_BUDGETS.simple_search.max_llm_calls).toBe(0);
    expect(RESEARCH_MODE_BUDGETS.detailed_dsp_analysis.max_wall_clock_ms).toBe(45_000);
    expect(RESEARCH_MODE_BUDGETS.deep_research.max_wall_clock_ms).toBe(90_000);
    expect(resolveExecutionBudget("company_comparison").max_http_calls).toBe(24);
    expect(resolveExecutionBudget("portfolio_analysis").max_http_calls).toBe(32);
    expect(resolveExecutionBudget("unknown_mode").mode).toBe("detailed_dsp_analysis");
  });

  it("computes Reverse DCF market-implied growth, Buffett Owner Earnings, and Contrarian Red-Team outputs", () => {
    // Reverse DCF check: baseFcf = 45000 Cr, 361.8 Cr shares, WACC 11.5%, gTerm 4.5%, netCash 120/sh
    // At g1 = 10%, exact IV ~ 2562 -> feeding 2562 back must recover ~10.0%
    const revDcf = computeReverseDcfExpectations({
      currentPrice: 2562,
      baseFcf: 45_000,
      dilutedShares: 3_618_000_000,
      waccPct: 11.5,
      terminalGrowthPct: 4.5,
      netCashPerShare: 120,
      historicalRevCagr5yPct: 10.2,
      historicalPatCagr5yPct: 9.8,
      isUsd: false,
    });
    expect(revDcf.applicable).toBe(true);
    expect(revDcf.implied_5y_fcf_cagr_pct).toBeGreaterThan(8.5);
    expect(revDcf.implied_5y_fcf_cagr_pct).toBeLessThan(11.5);
    expect(revDcf.market_expectation_band).toBe("fair");

    const buffett = computeBuffettOwnerEarningsAnalysis(
      {
        identity: { currency: "INR" },
        market: { market_cap_cr: 900_000 },
        periods: [{ income_statement: { depreciation: 5000 } }],
      } as never,
      {
        net_income_latest: 48_000,
        gross_capex_latest: 4_000,
        net_debt_latest_fy: -40_000,
        roe_pct: 51,
        roce_pct: 64,
        ocf_to_net_income_pct: 105,
        positive_net_profit_years: 10,
        annual_years_evaluated: 10,
      } as never,
    );
    expect(buffett.applicable).toBe(true);
    expect(buffett.owner_earnings_latest).toBe(49_000);
    expect(buffett.debt_payoff_years).toBe(0);
    expect(buffett.buffett_quality_tier).toBe("wide_moat_compounder");

    const contrarian = computeContrarianRedTeamAnalysis({
      metrics: {
        ocf_to_net_income_pct: 62,
        debt_to_equity: 0.85,
        promoter_change_qoq_pct: -1.2,
        margin_volatility_pp: 4.5,
      } as never,
      valuation: {
        intrinsic_value_per_share: 100,
        margin_of_safety: -0.25,
        breakdown: {
          fcff_fcfe_reconciliation: {
            leverage_distortion_risk: "material",
            fcff_vs_basic_fcf_divergence_pct: 12.4,
          },
        },
      } as never,
      reverseDcf: {
        ...revDcf,
        implied_5y_fcf_cagr_pct: 24,
        market_expectation_band: "aggressive",
      },
      docAnalysis: null,
      scoringAudit: {
        eligibility_status: "provisional",
        coverage_pct: 70,
        missing_dimensions: ["capex"],
      } as never,
    });
    expect(contrarian.conviction_challenge_level).toBe("elevated");
    expect(contrarian.bear_triggers_count).toBeGreaterThanOrEqual(4);
  });
});
