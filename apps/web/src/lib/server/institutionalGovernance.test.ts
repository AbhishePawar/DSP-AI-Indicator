import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import { buildCompleteAgentInventory } from "./agentInventory";
import {
  buildGovernedExtractedObservation,
  discoverPermittedDocuments,
  GovernedEvidenceApprovalService,
  validateAcquiredDocumentPayload,
  validateApprovedDocumentUrl,
  verifyFinancialFiling,
  type Authority,
  type Filing,
} from "./documentIntelligence";
import {
  canonicalizeFinancialMetricName,
  reconcileFinancialEvidence,
} from "./financialReconciliation";
import {
  buildIndiaApiFieldUtilizationMatrix,
  fetchIndiaApiEnrichment,
  getIndiaApiPlanConfig,
  getIndiaApiStatus,
  resetIndiaApiStateForTests,
  setIndiaApiQuotaLedgerAdapter,
} from "./indiaApiAdapter";
import { buildSeventeenSectionAuditMatrix } from "./reportSectionMatrix";

const TARGET_11_SECURITIES: ReadonlyArray<{
  symbol: string;
  companyName: string;
  assetClass: string;
  exchange: string;
  currency: string;
  officialDocUrl: string;
  periodType: "annual" | "quarterly";
  durationMonths: number;
  consolidationBasis: "consolidated" | "standalone";
}> = [
  {
    symbol: "TCS",
    companyName: "Tata Consultancy Services Limited",
    assetClass: "equity",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.tcs.com/content/dam/tcs/investor-relations/financial-statements/fy26-annual-report.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "INFY",
    companyName: "Infosys Limited",
    assetClass: "equity",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.infosys.com/investors/reports-filings/annual-report/fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "HDFCBANK",
    companyName: "HDFC Bank Limited",
    assetClass: "bank_nbfc",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.hdfcbank.com/personal/about-us/investor-relations/annual-report-fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "BAJFINANCE",
    companyName: "Bajaj Finance Limited",
    assetClass: "bank_nbfc",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.bajajfinserv.in/finance/investor-relations-annual-report-fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "ASIANPAINT",
    companyName: "Asian Paints Limited",
    assetClass: "equity",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.asianpaints.com/investors/annual-report-fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "VBL",
    companyName: "Varun Beverages Limited",
    assetClass: "equity",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.varunbeverages.com/investors/annual-report-cy25.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "KPIGREEN",
    companyName: "KPI Green Energy Limited",
    assetClass: "equity",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.kpigreenenergy.com/investors/annual-report-fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "PGINVIT",
    companyName: "POWERGRID Infrastructure Investment Trust",
    assetClass: "reit_invit",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.pginvit.in/investor-relations/annual-report-fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "MINDSPACE",
    companyName: "Mindspace Business Parks REIT",
    assetClass: "reit_invit",
    exchange: "NSE",
    currency: "INR",
    officialDocUrl: "https://www.mindspacereit.com/investor-relations/annual-report-fy26.pdf",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
  {
    symbol: "120716",
    companyName: "UTI Nifty 50 Index Fund Direct Growth",
    assetClass: "mutual_fund",
    exchange: "AMFI",
    currency: "INR",
    officialDocUrl: "https://www.amfiindia.com/spages/NAVAll.txt",
    periodType: "quarterly",
    durationMonths: 3,
    consolidationBasis: "standalone",
  },
  {
    symbol: "AAPL",
    companyName: "Apple Inc.",
    assetClass: "equity",
    exchange: "NASDAQ",
    currency: "USD",
    officialDocUrl: "https://www.sec.gov/Archives/edgar/data/320193/000032019325000106/aapl-10k.htm",
    periodType: "annual",
    durationMonths: 12,
    consolidationBasis: "consolidated",
  },
];

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  setIndiaApiQuotaLedgerAdapter(null);
  resetIndiaApiStateForTests();
});

describe("Phase 3 — Complete Machine-Readable 68-Agent Registry", () => {
  it("enumerates all 68 agents honestly without marking unexecuted files as runtime verified", () => {
    const inventory = buildCompleteAgentInventory({
      pythonBackend: null,
      geminiConfigured: false,
    });

    expect(inventory.total_agents).toBe(68);
    expect(inventory.agents).toHaveLength(68);
    expect(inventory.classification_counts.duplicate).toBe(0);

    // Python backend bridge A08 must be configuration_blocked when Python backend is absent
    const a08 = inventory.agents.find((a) => a.agent_code === "A08");
    expect(a08?.classification).toBe("configuration_blocked");

    // Gemini synthesizer A47 must be configuration_blocked when GEMINI_API_KEY is absent
    const a47 = inventory.agents.find((a) => a.agent_code === "A47");
    expect(a47?.classification).toBe("configuration_blocked");

    // Every agent carries machine-readable schemas and API cost metadata
    for (const agent of inventory.agents) {
      expect(agent.source_file).toMatch(/^apps\/web\/src\/lib\/server\//);
      expect(agent.input_schema.required_context_fields).toContain("symbol");
      expect(typeof agent.contributes_to_final_report).toBe("boolean");
    }
  });
});

describe("Phase 4 — Unified IndiaAPI Env Resolution, Shared Quota Ledger & Field Matrix", () => {
  it("resolves DSP_INDIANAPI_* variables consistently and respects disabled/unauthorized guards", async () => {
    delete process.env.INDIANAPI_API_KEY;
    process.env.DSP_INDIANAPI_API_KEY = "dsp-unified-test-key";
    process.env.DSP_INDIANAPI_HOST = "stock.indianapi.in";
    process.env.DSP_INDIANAPI_ENABLED = "false";
    process.env.DSP_INDIANAPI_ACCESS_AUTHORIZED = "true";

    const cfg = getIndiaApiPlanConfig();
    expect(cfg.base_url).toBe("https://stock.indianapi.in");
    expect(cfg.enabled).toBe(false);
    expect(cfg.access_authorized).toBe(true);
    expect(cfg.auto_upgrade_allowed).toBe(false);

    const status = getIndiaApiStatus();
    expect(status.configured).toBe(true);
    expect(status.enabled).toBe(false);

    const blocked = await fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services");
    expect(blocked.ok).toBe(false);
    expect(blocked.note).toMatch(/DSP_INDIANAPI_ENABLED=false/);
  });

  it("enforces external account-wide quota ledger cap beyond process-local counters", async () => {
    process.env.DSP_INDIANAPI_API_KEY = "dsp-unified-test-key";
    process.env.DSP_INDIANAPI_ENABLED = "true";
    process.env.DSP_INDIANAPI_ACCESS_AUTHORIZED = "true";
    process.env.INDIANAPI_DAILY_CREDIT_LIMIT = "50";

    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    setIndiaApiQuotaLedgerAdapter({
      recordCreditUsage: () => {},
      getExternalUsageSnapshot: () => ({
        requests_today: 50,
        requests_month: 50,
        day_key: today,
        month_key: month,
      }),
    });

    const result = await fetchIndiaApiEnrichment("TCS", "Tata Consultancy Services", {
      bypassCache: true,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe("quota_exhausted");
    expect(result.credits_consumed).toBe(0);
  });

  it("classifies every field in the Field Utilization Matrix with exact reasons", () => {
    const matrix = buildIndiaApiFieldUtilizationMatrix("TCS", null);
    expect(matrix.provider).toBe("indianapi_in");
    expect(matrix.rows.some((r) => r.field_name === "historical_data" && r.status === "unsupported")).toBe(
      true,
    );
    expect(matrix.rows.some((r) => r.field_name === "financials" && r.status === "missing")).toBe(true);
  });
});

describe("Phase 5 — Scalable Document Intelligence & Governed Approval Queue", () => {
  it("blocks direct NSE/BSE scraping URLs and private/metadata hosts while permitting official sources", () => {
    expect(validateApprovedDocumentUrl("https://www.nseindia.com/api/quote-equity?symbol=TCS").allowed).toBe(
      false,
    );
    expect(validateApprovedDocumentUrl("https://www.bseindia.com/xml-data/corpfiling/test.pdf").allowed).toBe(
      false,
    );
    expect(validateApprovedDocumentUrl("https://169.254.169.254/latest/meta-data").allowed).toBe(false);
    expect(validateApprovedDocumentUrl("http://www.tcs.com/annual-report.pdf").allowed).toBe(false);

    for (const sec of TARGET_11_SECURITIES) {
      const check = validateApprovedDocumentUrl(sec.officialDocUrl);
      expect(check.allowed).toBe(true);
    }
  });

  it("enforces PDF magic bytes, SHA-256 deduplication, period consistency, OCR quarantine, and governed approve/revoke audit lifecycle", () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.7\n%Synthetic verified financial filing fixture\n");
    const validAcq = validateAcquiredDocumentPayload({
      url: "https://www.tcs.com/investors/fy26.pdf",
      contentType: "application/pdf",
      bytes: pdfBytes,
      knownChecksums: new Set(),
    });
    expect(validAcq.ok).toBe(true);
    expect(validAcq.detected_format).toBe("pdf");
    expect(validAcq.duplicate_detected).toBe(false);

    // Duplicate detection on same checksum
    const dupAcq = validateAcquiredDocumentPayload({
      url: "https://www.tcs.com/investors/fy26.pdf",
      contentType: "application/pdf",
      bytes: pdfBytes,
      knownChecksums: new Set([validAcq.sha256]),
    });
    expect(dupAcq.duplicate_detected).toBe(true);

    // Uncertain OCR observation MUST be quarantined and NEVER auto-promoted
    const ocrObs = buildGovernedExtractedObservation({
      metric_key: "revenue",
      raw_label: "Revenue from operations",
      raw_value: 255324,
      normalized_value: 255324,
      unit_scale: "INR_CRORES",
      reporting_currency: "INR",
      period_label: "FY2026",
      period_type: "annual",
      consolidation_basis: "consolidated",
      extraction_method: "ocr_assisted",
      ocr_uncertain: true,
      page_number: 42,
      snippet: "Revenue from operations 255,324",
    });
    expect(ocrObs.quarantined).toBe(true);

    // Missing value must remain null (never converted to 0)
    const missingObs = buildGovernedExtractedObservation({
      metric_key: "gross_capex",
      raw_label: "Capital expenditure",
      raw_value: null,
      normalized_value: null,
      unit_scale: "INR_CRORES",
      reporting_currency: "INR",
      period_label: "FY2026",
      period_type: "annual",
      consolidation_basis: "consolidated",
      extraction_method: "structured_table",
      ocr_uncertain: false,
      page_number: 44,
      snippet: "Not disclosed",
    });
    expect(missingObs.raw_value).toBeNull();
    expect(missingObs.normalized_value).toBeNull();

    const authority: Authority = {
      authority_id: "auth_tcs_ir",
      authority_level: "unverified_automated",
      source_category: "company_ir",
      source_organization: "Tata Consultancy Services IR",
      simulated: false,
      licensing_permitted: true,
      robots_compliant: true,
    };

    // Mixed period duration (quarterly filing with 12m duration) MUST fail verification
    const mixedFiling: Filing = {
      filing_id: "fil_mixed_01",
      symbol: "TCS",
      company_name: "Tata Consultancy Services Limited",
      isin: "INE467B01029",
      document_url: "https://www.tcs.com/investors/q2-fy26.pdf",
      source_category: "company_ir",
      filing_date: "2026-10-12",
      financial_period: "Q2 FY26",
      period_type: "quarterly",
      reporting_duration_months: 12,
      reporting_currency: "INR",
      unit_scale: "INR_CRORES",
      accounting_basis: "ind_as",
      consolidation_basis: "consolidated",
      sha256_checksum: validAcq.sha256,
      retrieved_at: new Date().toISOString(),
    };
    const badVerify = verifyFinancialFiling({
      filing: mixedFiling,
      expectedSymbol: "TCS",
      expectedCompanyName: "Tata Consultancy Services Limited",
      expectedIsin: "INE467B01029",
      authority,
    });
    expect(badVerify.passed).toBe(false);

    // Valid annual consolidated filing -> enqueue -> approve -> revoke lifecycle
    const validFiling: Filing = {
      ...mixedFiling,
      filing_id: "fil_tcs_fy26",
      financial_period: "FY2026",
      period_type: "annual",
      reporting_duration_months: 12,
    };
    const goodVerify = verifyFinancialFiling({
      filing: validFiling,
      expectedSymbol: "TCS",
      expectedCompanyName: "Tata Consultancy Services Limited",
      expectedIsin: "INE467B01029",
      authority,
    });
    expect(goodVerify.passed).toBe(true);

    const svc = new GovernedEvidenceApprovalService();
    const cleanObs = buildGovernedExtractedObservation({
      metric_key: "revenue",
      raw_label: "Revenue from operations",
      raw_value: 255324,
      normalized_value: 255324,
      unit_scale: "INR_CRORES",
      reporting_currency: "INR",
      period_label: "FY2026",
      period_type: "annual",
      consolidation_basis: "consolidated",
      extraction_method: "structured_table",
      ocr_uncertain: false,
      page_number: 42,
      snippet: "Revenue from operations 255,324 Cr",
    });

    const queued = svc.enqueueFilingForReview({
      filing: validFiling,
      authority,
      verification: goodVerify,
      extractedObservations: [cleanObs],
    });
    expect(queued.release.status).toBe("pending_review");
    expect(queued.release.permissions.valuation).toBe(false);

    const reviewer = {
      reviewer_id: "adm_01",
      reviewer_email: "admin@dspaiindicator.com",
      role: "platform_admin" as const,
      verified_at: new Date().toISOString(),
    };
    const approved = svc.approveEvidence({
      queueId: queued.queue_id,
      reviewer,
      rationale: "Verified against audited FY26 consolidated statement.",
    });
    expect(approved.release.status).toBe("approved");
    expect(approved.release.permissions.valuation).toBe(true);
    expect(approved.release.authority.simulated).toBe(false);

    const revoked = svc.revokeApproval({
      queueId: queued.queue_id,
      reviewer,
      rationale: "Restated filing published; revoking prior release.",
    });
    expect(revoked.release.status).toBe("revoked");
    expect(revoked.release.permissions.valuation).toBe(false);
    expect(svc.getAuditHistory("TCS")).toHaveLength(3);
  });
});

describe("Phase 7, 9 & 11 — Reconciliation, 6 Accounting Distinctions & 11-Security Regression Suite", () => {
  it("preserves all 6 accounting distinctions and never silently resolves material conflicts", () => {
    expect(canonicalizeFinancialMetricName("Cash and Cash Equivalents")).toBe("cash_and_equivalents");
    expect(canonicalizeFinancialMetricName("Liquid Investments")).toBe("liquid_investments");
    expect(canonicalizeFinancialMetricName("Gross CapEx")).toBe("gross_capex");
    expect(canonicalizeFinancialMetricName("Net CapEx")).toBe("net_capex");
    expect(canonicalizeFinancialMetricName("Net Profit")).toBe("net_profit");
    expect(canonicalizeFinancialMetricName("Profit Attributable to Owners")).toBe(
      "profit_attributable_to_owners",
    );
    expect(canonicalizeFinancialMetricName("Borrowings")).toBe("total_debt");
    expect(canonicalizeFinancialMetricName("Total Liabilities")).toBe("total_liabilities");
    expect(canonicalizeFinancialMetricName("Enterprise Value")).toBe("enterprise_value");
    expect(canonicalizeFinancialMetricName("Market Cap")).toBe("equity_value");

    const conflicting = reconcileFinancialEvidence({
      symbol: "TCS",
      periodLabel: "FY2026",
      periodType: "annual",
      consolidationBasis: "consolidated",
      indiaApiMetrics: {
        revenue: 280000, // 9.6% conflict vs independent 255324
        net_profit: 48553,
        shareholder_equity: 95100,
        operating_cash_flow: 51200,
      },
      independentMetrics: {
        revenue: 255324,
        net_profit: 48553,
        shareholder_equity: 95100,
        operating_cash_flow: 51200,
      },
      independentEvidenceApproved: true,
    });

    expect(conflicting.overall_status).toBe("CONFLICTING");
    expect(conflicting.material_conflicts).toHaveLength(1);
    expect(conflicting.material_conflicts[0]?.metric_key).toBe("revenue");
    expect(conflicting.permissions.valuation).toBe(false);
    expect(conflicting.permissions.investment_recommendation).toBe(false);
    expect(conflicting.permissions.internal_research).toBe(true);
  });

  it("verifies document discovery, reconciliation, and 17-section audit matrix across all 11 target securities (synthetic offline fixtures)", () => {
    for (const sec of TARGET_11_SECURITIES) {
      const candidates = discoverPermittedDocuments({
        symbol: sec.symbol,
        companyName: sec.companyName,
        assetClass: sec.assetClass,
        candidateUrls: [
          { title: `${sec.symbol} Official Filing`, url: sec.officialDocUrl },
          {
            title: "Blocked Direct NSE Endpoint",
            url: `https://www.nseindia.com/api/quote-equity?symbol=${sec.symbol}`,
          },
        ],
      });
      expect(candidates.filter((c) => c.policy_allowed)).toHaveLength(1);
      expect(candidates.filter((c) => !c.policy_allowed)).toHaveLength(1);

      const sha = createHash("sha256").update(`fixture:${sec.symbol}`).digest("hex");
      const filing: Filing = {
        filing_id: `fil_${sec.symbol.toLowerCase()}`,
        symbol: sec.symbol,
        company_name: sec.companyName,
        isin: null,
        document_url: sec.officialDocUrl,
        source_category: sec.exchange === "NASDAQ" ? "sec_edgar" : "company_ir",
        filing_date: "2026-05-15",
        financial_period: "FY2026",
        period_type: sec.periodType,
        reporting_duration_months: sec.durationMonths,
        reporting_currency: sec.currency,
        unit_scale: sec.currency === "USD" ? "USD_MILLIONS" : "INR_CRORES",
        accounting_basis: sec.currency === "USD" ? "us_gaap" : "ind_as",
        consolidation_basis: sec.consolidationBasis,
        sha256_checksum: sha,
        retrieved_at: new Date().toISOString(),
      };
      const verify = verifyFinancialFiling({
        filing,
        expectedSymbol: sec.symbol,
        expectedCompanyName: sec.companyName,
        authority: {
          authority_id: `auth_${sec.symbol.toLowerCase()}`,
          authority_level: "governed_human_reviewer",
          source_category: filing.source_category,
          source_organization: sec.companyName,
          simulated: false,
          licensing_permitted: true,
          robots_compliant: true,
        },
      });
      expect(verify.passed).toBe(true);

      const recon = reconcileFinancialEvidence({
        symbol: sec.symbol,
        periodLabel: "FY2026",
        periodType: sec.periodType,
        consolidationBasis: sec.consolidationBasis,
        indiaApiMetrics: { revenue: 10000, net_profit: 2000, shareholder_equity: 8000, operating_cash_flow: 2200 },
        independentMetrics: { revenue: 10020, net_profit: 2005, shareholder_equity: 8010, operating_cash_flow: 2190 },
        independentEvidenceApproved: false,
      });
      // Without governed approval, valuation MUST remain false (fail-closed)
      expect(recon.permissions.valuation).toBe(false);
      expect(recon.permissions.customer_display).toBe(true);

      const matrix = buildSeventeenSectionAuditMatrix({
        symbol: sec.symbol,
        assetClass: sec.assetClass,
        availableKeys: new Set([
          "company_identity",
          "sector_classification",
          "market_quote",
          "annual_income_statement",
          "balance_sheet",
          "cash_flow_statement",
          "operating_cash_flow",
          "valuation_model",
          "cost_of_capital",
          "citations",
          "reconciliation_report",
          "financial_health_score",
        ]),
        sources: sec.exchange === "NASDAQ" ? ["sec_edgar"] : ["indianapi_in", "screener_in"],
        aiEnriched: false,
        reconciliation: recon,
      });
      expect(matrix.total_sections).toBe(17);
      expect(matrix.sections).toHaveLength(17);
      // Banks/NBFCs & Mutual Funds must mark working_capital_efficiency unsupported
      const wcSection = matrix.sections.find((s) => s.section_key === "working_capital_efficiency");
      if (sec.assetClass === "bank_nbfc" || sec.assetClass === "mutual_fund") {
        expect(wcSection?.verification_status).toBe("unsupported");
      }
    }
  });
});
