// @vitest-environment jsdom
/**
 * G01 / G01A — Frontend Export Security Regression Suite (F-SEC-02A & F-SEC-02B).
 *
 * Verifies:
 *  - Contextual HTML escaping in every dynamic field of comparisonToHtml(),
 *    committeeMemoToHtml(), and researchViewToHtml(), including AI narratives
 *    and source descriptions
 *  - HTML attribute & URL context hardening (escapeHtml, isSafeHref)
 *  - Restrictive in-document CSP meta tag on all generated HTML exports
 *  - Production CSP-compatible sandboxed srcdoc iframe printing (no window.open,
 *    no document.write, no blob: frame navigation required under default-src 'self')
 *  - Safe HTML download fallback & deterministic DOM / Blob URL cleanup on
 *    afterprint, print() throw, iframe error, and load timeout
 *  - CSV spreadsheet formula injection protection (ASCII, Unicode whitespace,
 *    zero-width/BOM, control chars, CR/LF, and full-width ＝＋－＠ triggers)
 *  - Preservation of legitimate negative financial values & Indian number
 *    formatting (e.g. 1,23,456.78, -1,23,456.78, -12,34,56,789.50)
 *  - Filename control-character & BiDi override sanitization
 *  - Backend-generated export download hardening (downloadBase64 MIME & cleanup)
 *  - Prevention of exporting synthetic preview fixtures as genuine reports
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AnalyseResponse } from "@/lib/api/compositionTypes";
import {
  downloadBase64,
  downloadText,
  isPreviewFixtureResearchView,
  researchViewToCsv,
  researchViewToHtml,
  researchViewToJson,
} from "@/lib/company-analysis/exportView";
import {
  committeeMemoToHtml,
  committeeMemoToJson,
  comparisonToCsv,
  comparisonToHtml,
  comparisonToJson,
  isPreviewFixtureComparison,
  isPreviewFixtureMemo,
  mapComparisonWorkspace,
  type ComparisonCompanySlot,
  type ComparisonWorkspaceModel,
} from "@/lib/company-comparison";
import {
  EXPORT_HTML_CSP_META,
  PreviewFixtureExportError,
  escapeCsvCell,
  escapeHtml,
  isSafeHref,
  printHtmlDocument,
  safeDownloadFilename,
} from "@/lib/launch/safeText";
import { buildDemoAnalyseRequest } from "@/lib/research/buildAnalyseRequest";
import {
  mapResearchView,
  type ResearchView,
} from "@/lib/research/mapResearchView";

function buildBaseResponse(overrides?: Partial<AnalyseResponse>): AnalyseResponse {
  return {
    ok: true,
    capability: "analyse",
    limitations: [],
    errors: [],
    api_version: "v1",
    platform_version: "1.0.0",
    pipeline_version: "1.0.0",
    correlation_id: "corr-sec-1",
    payload: {
      ok: true,
      metadata: {
        pipeline_version: "1.0.0",
        platform_version: "1.0.0",
        execution_order: ["financial", "valuation"],
        confidence_summary: { valuation: 0.72 },
        warnings: [],
        total_elapsed_ms: 85,
      },
      stage_summaries: [
        {
          stage: "valuation",
          status: "succeeded",
          has_result: true,
          score: 74,
          label: "DCF",
          decision: "hold",
          confidence: 0.72,
        },
        {
          stage: "economic_moat",
          status: "succeeded",
          has_result: true,
          score: 80,
          label: "Wide",
          decision: "durable",
          confidence: 0.8,
        },
        {
          stage: "management_quality",
          status: "succeeded",
          has_result: true,
          score: 76,
          label: "Strong",
          decision: "aligned",
          confidence: 0.75,
        },
        {
          stage: "financial_strength",
          status: "succeeded",
          has_result: true,
          score: 71,
          label: "Solid",
          decision: "ok",
          confidence: 0.7,
        },
        {
          stage: "earnings_quality",
          status: "succeeded",
          has_result: true,
          score: 69,
          label: "Good",
          decision: "ok",
          confidence: 0.68,
        },
        {
          stage: "business_quality_aggregator",
          status: "succeeded",
          has_result: true,
          score: 79,
          label: "High",
          decision: "quality",
          confidence: 0.77,
        },
        {
          stage: "investment_recommendation",
          status: "succeeded",
          has_result: true,
          score: 62,
          label: "Hold",
          decision: "hold",
          confidence: 0.62,
        },
        {
          stage: "investment_committee",
          status: "succeeded",
          has_result: true,
          score: 64,
          label: "Consensus hold",
          decision: "hold",
          confidence: 0.64,
        },
        {
          stage: "financial",
          status: "succeeded",
          has_result: true,
          score: 72,
          label: "Healthy",
          decision: "ok",
          confidence: 0.71,
        },
        {
          stage: "growth_quality",
          status: "succeeded",
          has_result: true,
          score: 67,
          label: "Steady",
          decision: "ok",
          confidence: 0.67,
        },
      ],
      recommendation_summary: {
        decision: "hold",
        confidence: 0.62,
        margin_of_safety: -0.125,
        label: "Hold",
      },
      committee_summary: {
        decision: "hold",
        confidence: 0.64,
        consensus: "majority hold",
        rationale: "Wait for wider margin of safety",
      },
    },
    ...overrides,
  };
}

function buildView(
  ticker = "AAA",
  company = "Alpha Corp",
  response = buildBaseResponse(),
): ResearchView {
  const req = buildDemoAnalyseRequest(ticker, { company, exchange: "NSE" });
  return mapResearchView(response, req, "2026-08-02T12:00:00.000Z");
}

function buildSlot(view: ResearchView): ComparisonCompanySlot {
  return {
    symbol: view.ticker,
    company: view.company,
    exchange: view.exchange,
    pinned: false,
    status: "ready",
    analysedAt: view.analysedAt,
    correlationId: view.correlationId,
    error: null,
    view,
    intelligence: null,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("G01A shared output encoding, URL, and filename security helpers", () => {
  it("escapes all HTML text & attribute breakout characters including quotes and backticks", () => {
    expect(escapeHtml(`<img src=x onerror="alert('xss')" data-x=\`1\`>&`)).toBe(
      "&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot; data-x=&#96;1&#96;&gt;&amp;",
    );
    expect(escapeHtml(`" onmouseover="alert(1)" x="`)).toBe(
      "&quot; onmouseover=&quot;alert(1)&quot; x=&quot;",
    );
    expect(escapeHtml(null)).toBe("");
    expect(escapeHtml(undefined)).toBe("");
    expect(escapeHtml(42)).toBe("42");
  });

  it("blocks dangerous, obfuscated, and protocol-relative URLs while allowing safe links", () => {
    const unsafeUrls = [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "java\tscript:alert(1)",
      "\u0000javascript:alert(1)",
      "  data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.example/phish",
      "https:evil.example",
      "",
      "   ",
    ];
    for (const url of unsafeUrls) {
      expect(isSafeHref(url)).toBe(false);
    }

    expect(isSafeHref("https://dspaiindicator.com/analysis")).toBe(true);
    expect(isSafeHref("http://localhost:3000/analysis")).toBe(true);
    expect(isSafeHref("/analysis?symbol=INFY")).toBe(true);
    expect(isSafeHref("#valuation")).toBe(true);
  });

  it("strips control characters, BiDi overrides, and path traversal from download filenames", () => {
    expect(safeDownloadFilename("report\u0000\r\n\t\u007F.csv")).toBe("report.csv");
    expect(safeDownloadFilename("infy\u202Efdp.exe")).toBe("infyfdp.exe");
    expect(safeDownloadFilename("../../../etc/passwd")).toBe("_etc_passwd");
    expect(safeDownloadFilename("...   ")).toBe("dsp-export.txt");
    expect(safeDownloadFilename("\u200B\uFEFF\u0007")).toBe("dsp-export.txt");
    expect(safeDownloadFilename("dsp-comparison-INFY-TCS.html")).toBe(
      "dsp-comparison-INFY-TCS.html",
    );
  });

  it("neutralizes ASCII, Unicode whitespace, control-char, CR/LF, and full-width CSV formula triggers", () => {
    const payloads = [
      "=SUM(A1:A10)",
      "+cmd|'/C calc'!A0",
      "-cmd|'/C calc'!A0",
      "@SUM(1+1)",
      "\t=1+1",
      "\r=1+1",
      "\n=1+1",
      "   =HYPERLINK(\"https://evil.test\",\"click\")",
      "\t  +1+1",
      "\r\n-2+3",
      "\u0000=1+1",
      "\u000B@SUM(1,2)",
      "\u001F+1+1",
      "\u007F=1+1",
      "\u00A0=cmd|'/C calc'!A0",
      "\u2003+1+1",
      "\u3000-2+3",
      "\u200B=1+1",
      "\uFEFF@SUM(1,2)",
      // Full-width Unicode formula triggers (＝, ＋, －, ＠)
      "\uFF1D1+1",
      "\uFF0B1+1",
      "\uFF0D2+3",
      "\uFF20SUM(1,2)",
      "  \uFF1DSUM(A1:A5)",
      "\u00A0\uFF0Bcmd",
      // Arithmetic expressions masquerading as signed numbers
      "-2+3",
      "-1+cmd|'/C calc'!A0",
      "--5",
      "-1,23,456+1",
      "-1,2,3",
    ];

    for (const payload of payloads) {
      const encoded = escapeCsvCell(payload);
      const unquoted = encoded.startsWith('"')
        ? encoded.slice(1, -1).replace(/""/g, '"')
        : encoded;
      expect(unquoted.startsWith("'")).toBe(true);
      expect(unquoted).not.toContain("\u0000");
    }

    // Embedded newlines / carriage returns in non-formula text are strictly RFC 4180 quoted
    expect(escapeCsvCell("Line 1\r\nLine 2")).toBe('"Line 1\r\nLine 2"');
    expect(escapeCsvCell("Line 1\rLine 2")).toBe('"Line 1\rLine 2"');
  });

  it("preserves legitimate negative numbers and Indian lakh/crore financial formatting", () => {
    expect(escapeCsvCell("-12.5")).toBe("-12.5");
    expect(escapeCsvCell("-0.45")).toBe("-0.45");
    expect(escapeCsvCell("-100")).toBe("-100");
    expect(escapeCsvCell("-12.5%")).toBe("-12.5%");
    expect(escapeCsvCell("+8.25%")).toBe("+8.25%");
    expect(escapeCsvCell("0")).toBe("0");
    expect(escapeCsvCell("1250.75")).toBe("1250.75");
    // International thousands grouping
    expect(escapeCsvCell("-1,234.56")).toBe('"-1,234.56"');
    expect(escapeCsvCell("1,234,567.89")).toBe('"1,234,567.89"');
    // Indian lakh / crore grouping (2-2-3 commas)
    expect(escapeCsvCell("1,23,456.78")).toBe('"1,23,456.78"');
    expect(escapeCsvCell("-1,23,456.78")).toBe('"-1,23,456.78"');
    expect(escapeCsvCell("-12,34,56,789.50")).toBe('"-12,34,56,789.50"');
    expect(escapeCsvCell("+1,23,456.78%")).toBe('"+1,23,456.78%"');
  });
});

describe("G01A F-SEC-02A — comparisonToHtml & committeeMemoToHtml XSS prevention", () => {
  it("encodes every untrusted field in comparisonToHtml including AI narratives and embeds CSP", () => {
    const xss = `</title><script>alert("xss")</script><img src=x onerror='pwn()'>`;
    const viewA = buildView("AAA", "Alpha & Co.");
    const viewB = buildView("BBB", "Beta Ltd.");
    const baseModel = mapComparisonWorkspace([buildSlot(viewA), buildSlot(viewB)]);

    const tainted: ComparisonWorkspaceModel = {
      ...baseModel,
      symbols: [xss, "BBB"],
      disclaimer: `Disclaimer ${xss}`,
      buffettDisclaimer: `Buffett ${xss}`,
      weightingProfileId: xss as ComparisonWorkspaceModel["weightingProfileId"],
      generatedAt: `2026-08-02 ${xss}`,
      executive: {
        ...baseModel.executive,
        overall: `AI Narrative ${xss}`,
        institutionalSummary: `AI Institutional Summary ${xss}`,
        winnerSummary: `Winner ${xss}`,
      },
      scorecard: baseModel.scorecard.map((row, i) =>
        i === 0
          ? {
              ...row,
              label: `Metric ${xss}`,
              cells: row.cells.map((c) => ({
                ...c,
                symbol: c.symbol === "AAA" ? xss : c.symbol,
                display: `Cell ${xss}`,
              })),
            }
          : row,
      ),
      winnerMatrix: baseModel.winnerMatrix.map((row, i) =>
        i === 0
          ? {
              ...row,
              label: `Dim ${xss}`,
              cells: row.cells.map((c) => ({
                ...c,
                symbol: c.symbol === "AAA" ? xss : c.symbol,
                display: `Val ${xss}`,
                medal: xss as unknown as typeof c.medal,
              })),
            }
          : row,
      ),
      tradeOffs: [
        {
          dimension: `Trade ${xss}`,
          summary: `AI Tradeoff ${xss}`,
          stronger: xss,
          weaker: "BBB",
          evidence: [`Source ${xss}`],
        },
      ],
      whyNot: [
        {
          symbol: xss,
          reasons: [{ dimension: "Risk", reason: `AI Reason ${xss}`, evidence: `Source ${xss}` }],
          note: `Note ${xss}`,
        },
      ],
    };

    const html = comparisonToHtml(tainted);

    expect(html).toContain(EXPORT_HTML_CSP_META);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("onerror='pwn()'");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&#39;pwn()&#39;&gt;");
    expect(html).toContain("<h1>Institutional Company Comparison</h1>");
    expect(html).toContain("<h2>Executive Scorecard</h2>");
    expect(html).toContain("<h2>Winner Matrix</h2>");
  });

  it("encodes all dynamic fields in committeeMemoToHtml including AI text and embeds CSP", () => {
    const viewA = buildView("AAA");
    const viewB = buildView("BBB");
    const model = mapComparisonWorkspace([buildSlot(viewA), buildSlot(viewB)]);
    const xss = `<script>alert('memo')</script><a href="javascript:alert(1)">click</a>`;
    const html = committeeMemoToHtml({
      ...model.committeeMemo,
      title: `Memo ${xss}`,
      disclaimer: `Disc ${xss}`,
      companies: [`AAA${xss}`, "BBB"],
      executiveSummary: `AI Summary ${xss}`,
      winnerMatrixSummary: `Winner ${xss}`,
      tradeOffs: [`Trade ${xss}`],
      supportingEvidence: [`Source filing ${xss}`],
      contradictoryEvidence: [`Opposing source ${xss}`],
      buffettSummary: `Buffett ${xss}`,
      confidence: `High ${xss}`,
      outstandingQuestions: [`Q1 ${xss}`],
      decisionNotes: [`Note ${xss}`],
      exportNote: `Export ${xss}`,
      generatedAt: `2026-08-02 ${xss}`,
    });

    expect(html).toContain(EXPORT_HTML_CSP_META);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain('<a href="javascript:');
    expect(html).toContain("&lt;script&gt;alert(&#39;memo&#39;)&lt;/script&gt;");
  });

  it("neutralizes formula injection in comparisonToCsv while preserving negative & Indian numbers", () => {
    const viewA = buildView("AAA");
    const viewB = buildView("BBB");
    const baseModel = mapComparisonWorkspace([buildSlot(viewA), buildSlot(viewB)]);
    const tainted: ComparisonWorkspaceModel = {
      ...baseModel,
      symbols: ['=HYPERLINK("https://evil.test","AAA")', "BBB"],
      winnerMatrix: [
        {
          id: "valuation",
          label: "  +Margin of Safety",
          leader: "BBB",
          cells: [
            {
              symbol: '=HYPERLINK("https://evil.test","AAA")',
              display: "-1,23,456.78",
              numeric: -123456.78,
              medal: null,
              evidence: "e",
            },
            {
              symbol: "BBB",
              display: "\uFF1Dcmd|'/C calc'!A0",
              numeric: null,
              medal: null,
              evidence: "e",
            },
          ],
        },
      ],
      executive: {
        ...baseModel.executive,
        winnerSummary: "\r\n@SUM(1,2)",
      },
    };

    const csv = comparisonToCsv(tainted);
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.test"",""AAA"")"`);
    expect(csv).toContain("'  +Margin of Safety");
    expect(csv).toContain('"-1,23,456.78"');
    expect(csv).toContain("'\uFF1Dcmd|'/C calc'!A0");
    expect(csv).toContain(`"'\r\n@SUM(1,2)"`);
  });
});

describe("G01A F-SEC-02B — researchViewToHtml & researchViewToCsv security", () => {
  it("encodes every dynamic field in researchViewToHtml including source descriptions & AI narratives", () => {
    const xss = `<svg/onload="alert('rv')"><script>evil()</script>`;
    const base = buildView("INFY", "Infosys Ltd");
    const tainted: ResearchView = {
      ...base,
      ticker: `INFY${xss}`,
      company: `Infosys ${xss}`,
      exchange: `NSE${xss}`,
      analysedAt: `2026-08-02 ${xss}`,
      recommendation: `Hold ${xss}`,
      committeeDecision: `AI Committee ${xss}`,
      moat: { ...base.moat, label: `Wide ${xss}` },
      valuation: {
        ...base.valuation,
        intrinsicValue: `₹1,23,456.78 ${xss}`,
        currentPrice: `₹1,10,000.00 ${xss}`,
        marginOfSafety: `-12.5% ${xss}`,
      },
      transparency: {
        ...base.transparency,
        disclaimer: `Disc ${xss}`,
        analysisDate: `2026-08-02 ${xss}`,
        reportId: `RPT-${xss}`,
        confidence: `High ${xss}`,
        analysisVersions: {
          ...base.transparency.analysisVersions,
          frontend: `2.0 ${xss}`,
          backend: `2.0 ${xss}`,
          buffettFramework: `1.0 ${xss}`,
          institutionalRatingFramework: `1.0 ${xss}`,
        },
        transparency: {
          ...base.transparency.transparency,
          pipelineVersion: `1.0 ${xss}`,
          recommendationEngineVersion: `1.0 ${xss}`,
        },
        dataInformation: {
          ...base.transparency.dataInformation,
          dataFreshness: `Source NSE XBRL ${xss}`,
        },
      },
      ratings: {
        ...base.ratings,
        disclaimer: `RatingDisc ${xss}`,
        overall: {
          ...base.ratings.overall,
          grade: `A ${xss}`,
          scoreOutOf10: `8.1/10 ${xss}`,
          recommendation: `HOLD ${xss}` as unknown as ResearchView["ratings"]["overall"]["recommendation"],
          businessQuality: `High ${xss}`,
          explanation: `AI Rating Narrative ${xss}`,
        },
        scorecard: base.ratings.scorecard.map((r, i) =>
          i === 0
            ? {
                ...r,
                module: `Mod ${xss}`,
                scoreOutOf10: `8.0 ${xss}`,
                grade: `A ${xss}`,
                confidence: `High ${xss}`,
              }
            : r,
        ),
      },
      valuationTransparency: {
        ...base.valuationTransparency,
        disclaimer: `VT ${xss}`,
        executive: {
          ...base.valuationTransparency.executive,
          overallScoreOutOf10: `7.5 ${xss}`,
          grade: `B+ ${xss}`,
          confidence: `High ${xss}`,
          currentMarketPrice: `100 ${xss}`,
          intrinsicValue: `120 ${xss}`,
          marginOfSafety: `20% ${xss}`,
          valuationVerdict: `AI Verdict ${xss}`,
        },
        consensus: {
          ...base.valuationTransparency.consensus,
          consensusValue: `115 ${xss}`,
        },
        marginOfSafety: {
          ...base.valuationTransparency.marginOfSafety,
          valuationCategory: `Fair ${xss}`,
        },
        methods: base.valuationTransparency.methods.map((m, i) =>
          i === 0
            ? {
                ...m,
                methodName: `DCF ${xss}`,
                status: `Active ${xss}` as unknown as typeof m.status,
                intrinsicValue: `120 ${xss}`,
                confidence: `High ${xss}`,
              }
            : m,
        ),
      },
      explainability: {
        ...base.explainability,
        modules: base.explainability.modules.map((m, i) =>
          i === 0
            ? {
                ...m,
                title: `Title ${xss}`,
                scoreOutOf10: `8.0 ${xss}`,
                grade: `A ${xss}`,
                confidence: `High ${xss}`,
                oneLineSummary: `AI One-Liner ${xss}`,
                explanation: `AI Long Narrative ${xss}`,
                strengths: [`Strength ${xss}`],
                weaknesses: [`Weakness ${xss}`],
                evidence: [
                  {
                    label: `Source Description ${xss}`,
                    value: `Val ${xss}`,
                    sourceField: `source.filing.url=${xss}`,
                  },
                ],
              }
            : m,
        ),
      },
      buffett: {
        ...base.buffett,
        disclaimer: `Buffett ${xss}`,
        overallRating: `A- ${xss}`,
        confidence: `High ${xss}`,
        recommendation: {
          ...base.buffett.recommendation,
          action: `HOLD ${xss}` as unknown as ResearchView["buffett"]["recommendation"]["action"],
        },
        verdict: `AI Buffett Verdict ${xss}`,
        decisionMatrix: base.buffett.decisionMatrix.map((d, i) =>
          i === 0
            ? {
                ...d,
                criterion: `Crit ${xss}`,
                state: `Pass ${xss}` as unknown as typeof d.state,
                evidence: `Source Evidence ${xss}`,
              }
            : d,
        ),
        scorecard: base.buffett.scorecard.map((s, i) =>
          i === 0 ? { ...s, dimension: `Dim ${xss}`, grade: `A ${xss}` } : s,
        ),
      },
    };

    const html = researchViewToHtml(tainted);

    expect(html).toContain(EXPORT_HTML_CSP_META);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<svg/onload=");
    expect(html).toContain("&lt;svg/onload=&quot;alert(&#39;rv&#39;)&quot;&gt;");
    expect(html).toContain("<h2>Report Information</h2>");
    expect(html).toContain("<h2>Institutional Ratings</h2>");
    expect(html).toContain("<h2>Valuation Transparency</h2>");
    expect(html).toContain("<h2>Explainability Framework</h2>");
    expect(html).toContain("<h2>Buffett Indicator Analysis</h2>");
  });

  it("neutralizes formula injection in researchViewToCsv while preserving Indian & negative numbers", () => {
    const base = buildView("INFY", "Infosys Ltd");
    const tainted: ResearchView = {
      ...base,
      company: "  =CMD|' /C calc'!A0",
      valuation: {
        ...base.valuation,
        intrinsicValue: "-1,23,456.78",
        currentPrice: "1,23,456.78",
        marginOfSafety: "-12.5%",
      },
      recommendation: "@SUM(A1:A5)",
      committeeDecision: "\t\uFF0B2+3",
    };

    const csv = researchViewToCsv(tainted);
    expect(csv).toContain("company,'  =CMD|' /C calc'!A0");
    expect(csv).toContain('intrinsicValue,"-1,23,456.78"');
    expect(csv).toContain('currentPrice,"1,23,456.78"');
    expect(csv).toContain("marginOfSafety,-12.5%");
    expect(csv).toContain("recommendation,'@SUM(A1:A5)");
    expect(csv).toContain("committeeDecision,'\t\uFF0B2+3");
  });
});

describe("G01A production CSP-compatible sandboxed srcdoc printing & cleanup", () => {
  it("prints via hidden sandboxed srcdoc iframe (no blob: frame src, no window.open, no document.write) and cleans up on afterprint", () => {
    const openSpy = vi.spyOn(window, "open");
    const createUrlSpy = vi.spyOn(URL, "createObjectURL");

    const html = `<!doctype html><html><head>${EXPORT_HTML_CSP_META}</head><body>OK</body></html>`;
    const started = printHtmlDocument(html, {
      fallbackFilename: "dsp-test-report.html",
    });
    expect(started).toBe(true);
    expect(openSpy).not.toHaveBeenCalled();
    // Uses srcdoc — zero blob: URL created for iframe navigation (compatible with default-src 'self')
    expect(createUrlSpy).not.toHaveBeenCalled();

    const iframe = document.querySelector("iframe");
    expect(iframe).not.toBeNull();
    expect(iframe!.getAttribute("src")).toBeNull();
    expect(iframe!.srcdoc).toBe(html);

    const sandboxAttr = iframe!.getAttribute("sandbox") ?? "";
    expect(sandboxAttr).toContain("allow-modals");
    expect(sandboxAttr).toContain("allow-same-origin");
    expect(sandboxAttr).not.toContain("allow-scripts");
    expect(sandboxAttr).not.toContain("allow-forms");
    expect(sandboxAttr).not.toContain("allow-popups");
    expect(sandboxAttr).not.toContain("allow-top-navigation");

    const mockPrint = vi.fn();
    const mockFocus = vi.fn();
    let afterPrintHandler: (() => void) | null = null;
    Object.defineProperty(iframe!, "contentWindow", {
      value: {
        focus: mockFocus,
        print: mockPrint,
        addEventListener: (ev: string, fn: () => void) => {
          if (ev === "afterprint") afterPrintHandler = fn;
        },
      },
    });

    iframe!.dispatchEvent(new Event("load"));
    expect(mockFocus).toHaveBeenCalledTimes(1);
    expect(mockPrint).toHaveBeenCalledTimes(1);
    expect(afterPrintHandler).not.toBeNull();

    afterPrintHandler!();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("cleans up iframe and falls back to safe HTML download when print() throws", () => {
    const createUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:https://dspaiindicator.com/fallback-err");
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    printHtmlDocument("<!doctype html><html><body>Report</body></html>", {
      fallbackFilename: "../evil\u202Ereport\r\n.html",
    });
    const iframe = document.querySelector("iframe")!;
    Object.defineProperty(iframe, "contentWindow", {
      value: {
        focus: vi.fn(),
        print: () => {
          throw new Error("Print dialog blocked");
        },
        addEventListener: vi.fn(),
      },
    });

    iframe.dispatchEvent(new Event("load"));

    expect(document.querySelector("iframe")).toBeNull();
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).toHaveBeenCalledWith(
      "blob:https://dspaiindicator.com/fallback-err",
    );
  });

  it("cleans up iframe and triggers HTML download fallback when iframe load times out (e.g. frame-src 'none')", () => {
    vi.useFakeTimers();
    const createUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:https://dspaiindicator.com/fallback-timeout");
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    printHtmlDocument("<!doctype html><html><body>Report</body></html>", {
      fallbackFilename: "dsp-fallback.html",
      loadTimeoutMs: 500,
    });
    expect(document.querySelector("iframe")).not.toBeNull();

    vi.advanceTimersByTime(500);

    expect(document.querySelector("iframe")).toBeNull();
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).toHaveBeenCalledWith(
      "blob:https://dspaiindicator.com/fallback-timeout",
    );
  });

  it("cleans up iframe and falls back on iframe error event, revoking Blob URL even if download click throws", () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue(
      "blob:https://dspaiindicator.com/fallback-click-err",
    );
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("Download click blocked");
    });

    printHtmlDocument("<!doctype html><html><body>Report</body></html>", {
      fallbackFilename: "dsp-error.html",
    });
    const iframe = document.querySelector("iframe")!;
    iframe.dispatchEvent(new Event("error"));

    expect(document.querySelector("iframe")).toBeNull();
    expect(revokeUrlSpy).toHaveBeenCalledWith(
      "blob:https://dspaiindicator.com/fallback-click-err",
    );
  });
});

describe("G01A backend-generated export download hardening", () => {
  it("sanitizes filenames, neutralizes active HTML/SVG MIME types, and always revokes Blob URLs", () => {
    let capturedBlob: Blob | null = null;
    const createUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((obj: Blob | MediaSource) => {
        capturedBlob = obj as Blob;
        return "blob:https://dspaiindicator.com/backend-export";
      });
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    let capturedDownload = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      capturedDownload = this.download;
    });

    downloadBase64(
      "../infy\u0000\u202Ereport.docx",
      btoa("PK\x03\x04mock-docx"),
      "text/html",
    );

    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(capturedDownload).toBe("_infyreport.docx");
    expect(capturedBlob).not.toBeNull();
    expect((capturedBlob as unknown as Blob).type).toBe("application/octet-stream");
    expect(revokeUrlSpy).toHaveBeenCalledWith(
      "blob:https://dspaiindicator.com/backend-export",
    );
  });

  it("revokes Blob URL in downloadText even when anchor click throws", () => {
    vi.spyOn(URL, "createObjectURL").mockReturnValue(
      "blob:https://dspaiindicator.com/text-export",
    );
    const revokeUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("Simulated click failure");
    });

    expect(() => downloadText("report.csv", "a,b\n1,2", "text/csv")).toThrow(
      "Simulated click failure",
    );
    expect(revokeUrlSpy).toHaveBeenCalledWith(
      "blob:https://dspaiindicator.com/text-export",
    );
  });
});

describe("G01A preview fixture export prevention", () => {
  it("blocks ResearchView exports when synthetic preview markers are present", () => {
    const previewResponse = buildBaseResponse({
      platform_version: "2.0.0-rc.1 (synthetic preview)",
      pipeline_version: "preview-fixture",
      correlation_id: "preview-infy-001",
      limitations: [
        "Synthetic preview fixture — test data only. Not live market data.",
      ],
    });
    const previewView = buildView("INFY", "Infosys (Synthetic Preview)", previewResponse);

    expect(isPreviewFixtureResearchView(previewView)).toBe(true);
    expect(() => researchViewToJson(previewView)).toThrow(PreviewFixtureExportError);
    expect(() => researchViewToCsv(previewView)).toThrow(PreviewFixtureExportError);
    expect(() => researchViewToHtml(previewView)).toThrow(PreviewFixtureExportError);
  });

  it("blocks ComparisonWorkspace and CommitteeMemo exports when any slot contains preview fixtures", () => {
    const realView = buildView("AAA", "Alpha Corp");
    const previewView = buildView(
      "BBB",
      "Beta (Synthetic Preview)",
      buildBaseResponse({ pipeline_version: "preview-fixture" }),
    );
    const model = mapComparisonWorkspace([
      buildSlot(realView),
      buildSlot(previewView),
    ]);

    expect(isPreviewFixtureComparison(model)).toBe(true);
    expect(() => comparisonToJson(model)).toThrow(PreviewFixtureExportError);
    expect(() => comparisonToCsv(model)).toThrow(PreviewFixtureExportError);
    expect(() => comparisonToHtml(model)).toThrow(PreviewFixtureExportError);
    expect(() => committeeMemoToJson(model)).toThrow(PreviewFixtureExportError);

    const previewMemo = {
      ...model.committeeMemo,
      disclaimer: "Synthetic preview fixture — test data only.",
    };
    expect(isPreviewFixtureMemo(previewMemo)).toBe(true);
    expect(() => committeeMemoToHtml(previewMemo)).toThrow(PreviewFixtureExportError);
  });

  it("blocks genuine exports when NEXT_PUBLIC_PREVIEW_MODE=true is active", () => {
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_MODE", "true");
    const view = buildView("AAA", "Alpha Corp");
    const model = mapComparisonWorkspace([buildSlot(view), buildSlot(buildView("BBB"))]);

    expect(isPreviewFixtureResearchView(view)).toBe(true);
    expect(isPreviewFixtureComparison(model)).toBe(true);
    expect(() => researchViewToHtml(view)).toThrow(PreviewFixtureExportError);
    expect(() => comparisonToHtml(model)).toThrow(PreviewFixtureExportError);
  });
});
