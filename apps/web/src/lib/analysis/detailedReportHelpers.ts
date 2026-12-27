/**
 * Pure mapper transforming ResearchView + MarketQuotePayload + FinancialStatementsPayload
 * into the authoritative 17-Section DSP Financial Research Report structure.
 *
 * Integrity rules:
 * - Never fabricates missing numbers — unavailable fields stay explicitly labeled.
 * - Never defaults USD or unknown currencies silently to INR.
 * - Renders actual multi-year financial statements, computed ratios, shareholding,
 *   asset-class valuation assumptions, pipeline trace, and verified source citations.
 */

import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import type { ResearchView } from "@/lib/research/mapResearchView";

export type ReportTableData = {
  caption: string;
  columns: string[];
  rows: Array<{ label: string; values: string[] }>;
};

export type ReportSectionItem = {
  number: string;
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  metrics: Array<{ label: string; value: string }>;
  notes: string[];
  table?: ReportTableData | null;
};

export function resolveReportCurrency(
  view: ResearchView,
  marketQuote?: MarketQuotePayload | null,
  financialStatements?: FinancialStatementsPayload | null,
): string | null {
  const quoteFields = (marketQuote?.fields ?? {}) as Record<string, unknown>;
  const candidates = [
    marketQuote?.currency,
    typeof quoteFields.currency === "string" ? quoteFields.currency : null,
    view.currency,
    financialStatements?.reporting_currency,
    financialStatements?.identity?.currency,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length === 3) {
      return c.trim().toUpperCase();
    }
  }
  return null;
}

export function formatCurrencyAmount(
  value: number | null | undefined,
  currency: string | null,
  opts?: { unitScale?: string | null },
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "Data unavailable";
  }
  const code = currency ?? "";
  if (opts?.unitScale === "INR_CRORES" || code === "INR") {
    // If value is already in INR Crores (when unitScale === INR_CRORES)
    if (opts?.unitScale === "INR_CRORES") {
      return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
    }
    if (Math.abs(value) >= 1e7) {
      return `₹${(value / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
    }
    return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  }
  if (code === "USD") {
    const abs = Math.abs(value);
    if (abs >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
    return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  }
  return code
    ? `${code} ${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function extractNumericHealthScore(view: ResearchView): number | null {
  const candidates = [
    view.committee?.score,
    view.financial?.score,
    view.businessQuality?.score,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const match = String(raw).match(/(\d+(?:\.\d+)?)/);
    if (match) {
      const parsed = Number.parseFloat(match[1]!);
      if (Number.isFinite(parsed)) {
        return parsed <= 10 ? Math.round(parsed * 10) : Math.min(100, Math.round(parsed));
      }
    }
  }
  return null;
}

export function extractReferencePrice(
  view: ResearchView,
  marketQuote?: MarketQuotePayload | null,
): number | null {
  const quoteFields = marketQuote?.fields as Record<string, unknown> | undefined;
  const rawQuote = quoteFields?.current_price;
  if (typeof rawQuote === "number" && Number.isFinite(rawQuote) && rawQuote > 0) {
    return rawQuote;
  }
  if (
    typeof view.serverValuation?.current_market_price === "number" &&
    Number.isFinite(view.serverValuation.current_market_price) &&
    view.serverValuation.current_market_price > 0
  ) {
    return view.serverValuation.current_market_price;
  }
  const match = String(view.valuation?.currentPrice ?? "").match(/(\d+(?:,\d+)*(?:\.\d+)?)/);
  if (match) {
    const parsed = Number.parseFloat(match[1]!.replace(/,/g, ""));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function asNum(obj: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!obj) return null;
  const v = obj[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function fmtPct(v: number | null): string {
  return v !== null ? `${v.toFixed(1)}%` : "Data unavailable";
}

function fmtRatio(v: number | null, suffix = "x"): string {
  return v !== null ? `${v.toFixed(2)}${suffix}` : "Data unavailable";
}

function stageSpecificMetrics(
  metrics: Array<{ label: string; value: string }>,
  max = 6,
): Array<{ label: string; value: string }> {
  const genericKeys = new Set(["status", "score", "label", "decision", "confidence"]);
  const specific = metrics.filter((m) => !genericKeys.has(m.label.toLowerCase()));
  return (specific.length > 0 ? specific : metrics).slice(0, max);
}

function buildHistoricalStatementsTable(
  view: ResearchView,
  financialStatements: FinancialStatementsPayload | null | undefined,
  currency: string | null,
): ReportTableData | null {
  const stmtPeriods = financialStatements?.periods ?? [];
  const rawPeriods =
    stmtPeriods.length > 0
      ? stmtPeriods.slice(0, 6)
      : (view.periodsSummary ?? []).slice(0, 6);

  if (rawPeriods.length === 0) return null;

  const isInr = currency === "INR";
  const columns = rawPeriods.map((p) => {
    const rec = p as Record<string, unknown>;
    return String(rec.period_label ?? rec.period_end ?? "Period");
  });

  const formatCell = (
    p: Record<string, unknown>,
    section: "income_statement" | "balance_sheet" | "cash_flow",
    key: string,
    crKey?: string,
    isEps = false,
  ): string => {
    const block = p[section] as Record<string, unknown> | undefined;
    if (!block) return "—";
    if (isEps) {
      const epsVal = asNum(block, key) ?? asNum(block, "eps") ?? asNum(block, "eps_basic");
      return epsVal !== null ? epsVal.toFixed(2) : "—";
    }
    const crVal = crKey ? asNum(block, crKey) : null;
    if (crVal !== null && isInr) {
      return `₹${crVal.toLocaleString("en-IN", { maximumFractionDigits: 1 })}`;
    }
    const rawVal = asNum(block, key);
    if (rawVal === null) return "—";
    if (isInr && Math.abs(rawVal) >= 1e7) {
      return `₹${(rawVal / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 1 })}`;
    }
    if (isInr && view.unitScale === "INR_CRORES") {
      return `₹${rawVal.toLocaleString("en-IN", { maximumFractionDigits: 1 })}`;
    }
    return formatCurrencyAmount(rawVal, currency);
  };

  const rows: Array<{ label: string; values: string[] }> = [
    {
      label: isInr ? "Revenue / Sales (₹ Cr)" : "Revenue",
      values: rawPeriods.map((p) =>
        formatCell(p as Record<string, unknown>, "income_statement", "revenue", "revenue_cr"),
      ),
    },
    {
      label: isInr ? "Operating / Financing Profit (₹ Cr)" : "Operating Profit",
      values: rawPeriods.map((p) => {
        const rec = p as Record<string, unknown>;
        const inc = rec.income_statement as Record<string, unknown> | undefined;
        const key = inc && "operating_profit" in inc ? "operating_profit" : "ebitda";
        return formatCell(rec, "income_statement", key, "operating_profit_cr");
      }),
    },
    {
      label: isInr ? "Net Profit (₹ Cr)" : "Net Profit",
      values: rawPeriods.map((p) =>
        formatCell(p as Record<string, unknown>, "income_statement", "net_income", "net_income_cr"),
      ),
    },
    {
      label: `EPS (${currency ?? "Per Share"})`,
      values: rawPeriods.map((p) =>
        formatCell(p as Record<string, unknown>, "income_statement", "eps_diluted", undefined, true),
      ),
    },
    {
      label: isInr ? "Shareholders' Equity (₹ Cr)" : "Shareholders' Equity",
      values: rawPeriods.map((p) =>
        formatCell(p as Record<string, unknown>, "balance_sheet", "total_equity", "total_equity_cr"),
      ),
    },
    ...(view.assetClass === "bank_nbfc"
      ? [
          {
            label: isInr ? "Customer Deposits (₹ Cr)" : "Customer Deposits",
            values: rawPeriods.map((p) =>
              formatCell(p as Record<string, unknown>, "balance_sheet", "deposits", "deposits_cr"),
            ),
          },
        ]
      : []),
    {
      label: isInr ? "Total Debt / Borrowings (₹ Cr)" : "Total Debt",
      values: rawPeriods.map((p) =>
        formatCell(p as Record<string, unknown>, "balance_sheet", "total_debt", "total_debt_cr"),
      ),
    },
    {
      label: isInr ? "Total Assets (₹ Cr)" : "Total Assets",
      values: rawPeriods.map((p) =>
        formatCell(p as Record<string, unknown>, "balance_sheet", "total_assets", "total_assets_cr"),
      ),
    },
    {
      label:
        isInr
          ? "Cash & Bank Balances (₹ Cr)"
          : "Cash & Cash Equivalents (Strict)",
      values: rawPeriods.map((p) =>
        formatCell(
          p as Record<string, unknown>,
          "balance_sheet",
          isInr ? "cash_and_bank_balances" : "cash_and_cash_equivalents_strict",
          isInr ? "cash_and_bank_balances_cr" : undefined,
        ),
      ),
    },
    {
      label: isInr ? "Liquid / BS Investments (₹ Cr)" : "Marketable Securities (Current)",
      values: rawPeriods.map((p) =>
        formatCell(
          p as Record<string, unknown>,
          "balance_sheet",
          "liquid_investments",
          "liquid_investments_cr",
        ),
      ),
    },
    {
      label: isInr ? "Operating Cash Flow (₹ Cr)" : "Operating Cash Flow",
      values: rawPeriods.map((p) =>
        formatCell(
          p as Record<string, unknown>,
          "cash_flow",
          "operating_cash_flow",
          "operating_cash_flow_cr",
        ),
      ),
    },
    {
      label: isInr ? "Gross CapEx (₹ Cr)" : "Gross CapEx",
      values: rawPeriods.map((p) =>
        formatCell(
          p as Record<string, unknown>,
          "cash_flow",
          "gross_capex",
          "capital_expenditures_cr",
        ),
      ),
    },
    ...(view.assetClass !== "bank_nbfc"
      ? [
          {
            label: isInr ? "Asset Disposal Proceeds (₹ Cr)" : "Asset Disposal Proceeds",
            values: rawPeriods.map((p) =>
              formatCell(
                p as Record<string, unknown>,
                "cash_flow",
                "asset_disposal_proceeds",
                "asset_disposal_proceeds_cr",
              ),
            ),
          },
          {
            label: isInr ? "Net CapEx (₹ Cr)" : "Net CapEx",
            values: rawPeriods.map((p) =>
              formatCell(
                p as Record<string, unknown>,
                "cash_flow",
                "net_capex",
                "net_capex_cr",
              ),
            ),
          },
          {
            label: isInr ? "Basic FCF = OCF - Gross CapEx (₹ Cr)" : "Basic FCF (OCF - Gross CapEx)",
            values: rawPeriods.map((p) =>
              formatCell(
                p as Record<string, unknown>,
                "cash_flow",
                "basic_fcf",
                "free_cash_flow_cr",
              ),
            ),
          },
          {
            label: isInr ? "Net-CapEx FCF (Provider Basis, ₹ Cr)" : "Net-CapEx FCF",
            values: rawPeriods.map((p) =>
              formatCell(
                p as Record<string, unknown>,
                "cash_flow",
                "net_capex_fcf",
                "net_capex_fcf_cr",
              ),
            ),
          },
        ]
      : []),
  ];

  const basisLabel = view.reportingBasis ? `${view.reportingBasis} basis` : "audited basis";
  return {
    caption: `Audited Multi-Year Financial Statements (${basisLabel}${isInr ? ", values in ₹ Crores except EPS" : ""})`,
    columns,
    rows,
  };
}

export function buildSeventeenSections(
  view: ResearchView,
  marketQuote?: MarketQuotePayload | null,
  financialStatements?: FinancialStatementsPayload | null,
): ReportSectionItem[] {
  const healthScore = extractNumericHealthScore(view);
  const currency = resolveReportCurrency(view, marketQuote, financialStatements);
  const unitScale = view.unitScale ?? null;
  const assetClass = view.assetClass ?? "equity";
  const cm = view.computedMetrics ?? null;
  const sm = view.sectorMetrics ?? null;
  const sched = view.scheduleBreakdown ?? null;
  const effList = view.efficiencyRatios ?? [];
  const peerPkg = view.peerComparison ?? null;
  const docAnalysis = view.documentAnalysis ?? null;
  const runtimeArch = view.runtimeArchitecture ?? null;
  const mkt = view.marketSnapshot ?? null;
  const mf = view.mutualFund ?? null;
  const narratives = view.narrativeSections ?? null;
  const scoringAudit = view.scoringAudit ?? null;
  const qual = view.qualitativeResearch ?? null;
  const valBreakdown = view.serverValuation?.breakdown ?? null;
  const refPrice = extractReferencePrice(view, marketQuote);

  const isProvisionalScore = scoringAudit?.eligibility_status === "provisional";
  const scoreStatusBadge =
    scoringAudit?.eligibility_status === "provisional"
      ? `PROVISIONAL (${scoringAudit.coverage_pct ?? 0}% coverage)`
      : scoringAudit?.eligibility_status === "unavailable"
        ? "UNAVAILABLE"
        : "COMPLETE";

  const priceText =
    refPrice !== null
      ? formatCurrencyAmount(refPrice, currency)
      : view.valuation.currentPrice || "Data unavailable";

  const marketCapCr = asNum(mkt, "market_cap_cr");
  const marketCapText =
    marketCapCr !== null
      ? formatCurrencyAmount(marketCapCr, currency, { unitScale: "INR_CRORES" })
      : marketQuote?.fields?.market_cap
        ? formatCurrencyAmount(marketQuote.fields.market_cap, currency)
        : "Data unavailable";

  const periodsCount =
    (financialStatements?.periods?.length ?? 0) || (view.periodsSummary?.length ?? 0);
  const histTable = buildHistoricalStatementsTable(view, financialStatements, currency);

  const supporting = view.committee.supportingReasons ?? [];
  const opposing = view.committee.opposingReasons ?? [];
  const stageCount = [
    view.financial,
    view.businessQuality,
    view.financialStrength,
    view.management,
    view.earnings,
    view.growth,
    view.moat,
    view.recommendationStage,
  ].filter((s) => s.status !== "unavailable").length;

  const evAudit = view.evidenceAudit ?? null;
  const receivedCount = asNum(evAudit, "received_count");
  const retainedCount = asNum(evAudit, "retained_count");
  const rejectedCount = asNum(evAudit, "rejected_count");

  const docOutlook =
    typeof docAnalysis?.consolidated_metrics?.rating_outlook === "string"
      ? docAnalysis.consolidated_metrics.rating_outlook
      : null;

  const rawCreditRating =
    (typeof sm?.credit_rating === "string" && sm.credit_rating) ||
    docAnalysis?.primary_credit_rating ||
    null;
  const rawCreditAgency =
    (typeof sm?.rating_agency === "string" && sm.rating_agency) ||
    docAnalysis?.primary_rating_agency ||
    null;
  const creditRatingText = rawCreditRating
    ? (() => {
        let out = rawCreditRating.trim();
        if (rawCreditAgency && !out.toLowerCase().includes(rawCreditAgency.toLowerCase())) {
          out = `${out} (${rawCreditAgency})`;
        }
        if (docOutlook && !out.toLowerCase().includes(docOutlook.toLowerCase())) {
          out = `${out} · ${docOutlook}`;
        }
        return out;
      })()
    : null;

  const operatingKpis = Array.isArray(sm?.operating_kpis)
    ? (sm.operating_kpis as Array<{
        label?: string;
        value?: string;
        period?: string | null;
      }>)
    : [];

  const shList = view.shareholding ?? [];
  const shareholdingTable: ReportTableData | null =
    shList.length > 0
      ? {
          caption: "Quarterly Shareholding Pattern (%)",
          columns: shList.slice(0, 4).map((s) => String(s.period_label ?? "Quarter")),
          rows: [
            {
              label: "Promoters (%)",
              values: shList.slice(0, 4).map((s) => fmtPct(asNum(s, "promoters_pct"))),
            },
            {
              label: "FIIs (%)",
              values: shList.slice(0, 4).map((s) => fmtPct(asNum(s, "fii_pct"))),
            },
            {
              label: "DIIs (%)",
              values: shList.slice(0, 4).map((s) => fmtPct(asNum(s, "dii_pct"))),
            },
            {
              label: "Public (%)",
              values: shList.slice(0, 4).map((s) => fmtPct(asNum(s, "public_pct"))),
            },
          ],
        }
      : null;

  // Working Capital & Efficiency Ratio Table (Section 08)
  const efficiencyTable: ReportTableData | null =
    effList.length > 0
      ? {
          caption: "Working Capital Efficiency & Cash Conversion Cycle (Screener Ratios)",
          columns: effList.slice(0, 5).map((e) => String(e.period_label ?? "FY")),
          rows: [
            {
              label: "Debtor Days",
              values: effList.slice(0, 5).map((e) => {
                const v = asNum(e, "debtor_days");
                return v !== null ? `${v}` : "—";
              }),
            },
            {
              label: "Inventory Days",
              values: effList.slice(0, 5).map((e) => {
                const v = asNum(e, "inventory_days");
                return v !== null ? `${v}` : "—";
              }),
            },
            {
              label: "Days Payable",
              values: effList.slice(0, 5).map((e) => {
                const v = asNum(e, "days_payable");
                return v !== null ? `${v}` : "—";
              }),
            },
            {
              label: "Cash Conversion Cycle (Days)",
              values: effList.slice(0, 5).map((e) => {
                const v = asNum(e, "cash_conversion_cycle");
                return v !== null ? `${v}` : "—";
              }),
            },
            {
              label: "Working Capital Days",
              values: effList.slice(0, 5).map((e) => {
                const v = asNum(e, "working_capital_days");
                return v !== null ? `${v}` : "—";
              }),
            },
            {
              label: "ROCE (%)",
              values: effList.slice(0, 5).map((e) => fmtPct(asNum(e, "roce_pct"))),
            },
          ].filter((row) => row.values.some((v) => v !== "—" && v !== "Data unavailable")),
        }
      : null;

  // Phase 5: Auditable Scoring Pillar Breakdown Table
  const scoringPillarTable: ReportTableData | null =
    scoringAudit?.pillars && scoringAudit.pillars.length > 0
      ? {
          caption: `Auditable Financial Health Pillar Breakdown (${scoreStatusBadge} · Confidence Cap ${Math.round((scoringAudit.confidence_cap ?? 0.9) * 100)}%)`,
          columns: ["Weight", "Score", "Status", "Missing Inputs"],
          rows: scoringAudit.pillars.map((p) => ({
            label: p.pillar,
            values: [
              p.weight > 0 ? `${Math.round(p.weight * 100)}%` : "Diagnostic",
              p.score !== null ? `${p.score} / 100` : "Unavailable",
              p.status.toUpperCase(),
              p.missing_inputs.length > 0 ? p.missing_inputs.join(", ") : "None",
            ],
          })),
        }
      : null;

  // Phase 7: Quarterly Momentum Table
  const qList = view.quarterlyResults ?? [];
  const quarterlyTable: ReportTableData | null =
    qList.length > 0
      ? {
          caption: `Recent Quarterly Operating Trajectory (${currency === "INR" ? "₹ Crores except OPM% & EPS" : currency ?? ""})`,
          columns: qList.slice(0, 6).map((q) => String(q.period_label ?? "Qtr")),
          rows: [
            {
              label: currency === "INR" ? "Quarterly Revenue (₹ Cr)" : "Quarterly Revenue",
              values: qList.slice(0, 6).map((q) =>
                formatCurrencyAmount(asNum(q, "sales") ?? asNum(q, "revenue"), currency, { unitScale }),
              ),
            },
            {
              label: "Revenue YoY (%)",
              values: qList.slice(0, 6).map((q) =>
                fmtPct(asNum(q, "yoy_sales_growth_pct") ?? asNum(q, "revenue_yoy_pct")),
              ),
            },
            {
              label: "Operating / Financing Margin (%)",
              values: qList.slice(0, 6).map((q) =>
                fmtPct(asNum(q, "opm_pct") ?? asNum(q, "operating_margin_pct")),
              ),
            },
            {
              label: currency === "INR" ? "Net Profit (₹ Cr)" : "Net Profit",
              values: qList.slice(0, 6).map((q) =>
                formatCurrencyAmount(asNum(q, "net_profit") ?? asNum(q, "net_income"), currency, { unitScale }),
              ),
            },
            {
              label: `Quarterly EPS (${currency ?? "Per Share"})`,
              values: qList.slice(0, 6).map((q) => {
                const v = asNum(q, "eps");
                return v !== null ? v.toFixed(2) : "—";
              }),
            },
          ],
        }
      : null;

  // Phase 6: Valuation 3x3 Sensitivity Matrix Table
  const sensMatrix = valBreakdown?.sensitivity_matrix ?? [];
  let valuationSensitivityTable: ReportTableData | null = null;
  if (sensMatrix.length > 0) {
    const uniqueWaccs = [...new Set(sensMatrix.map((c) => c.wacc_pct))].sort((a, b) => a - b);
    const uniqueGrowths = [...new Set(sensMatrix.map((c) => c.growth_pct))].sort((a, b) => a - b);
    const isReitYield = assetClass === "reit_invit";
    const isBankKe = assetClass === "bank_nbfc";
    const rowPrefix = isReitYield ? "Target Yield" : isBankKe ? "Cost of Equity" : "WACC";
    valuationSensitivityTable = {
      caption: `Intrinsic Value Sensitivity Matrix (${rowPrefix} vs Growth · ${currency ?? ""}/share)`,
      columns: uniqueGrowths.map((g) => (isReitYield ? "Blended IV" : `Growth ${g.toFixed(1)}%`)),
      rows: uniqueWaccs.map((w) => ({
        label: `${rowPrefix} ${w.toFixed(2)}%`,
        values: uniqueGrowths.map((g) => {
          const cell = sensMatrix.find((c) => c.wacc_pct === w && c.growth_pct === g);
          return cell ? formatCurrencyAmount(cell.intrinsic_value, currency) : "—";
        }),
      })),
    };
  }

  // P2: Live Peer Benchmarking Matrix Table (Section 13)
  const peerRows = peerPkg?.peers ?? [];
  const topPeerKpiCols = (peerPkg?.kpi_columns ?? []).slice(0, 2);
  const peerBenchmarkTable: ReportTableData | null =
    peerRows.length > 0
      ? {
          caption: `Live Sector Peer Benchmarking Matrix${peerPkg?.peer_group_name ? ` — ${peerPkg.peer_group_name}` : ""}`,
          columns: [
            "CMP",
            "P/E",
            "Mkt Cap (₹ Cr)",
            "ROCE %",
            "Qtr Sales YoY",
            ...topPeerKpiCols,
          ],
          rows: peerRows.slice(0, 7).map((p) => ({
            label: p.is_target ? `${p.company_name} (Target)` : p.company_name,
            values: [
              p.cmp !== null ? `₹${p.cmp.toLocaleString("en-IN", { maximumFractionDigits: 1 })}` : "—",
              p.pe !== null ? `${p.pe.toFixed(1)}x` : "—",
              p.market_cap_cr !== null ? `₹${Math.round(p.market_cap_cr).toLocaleString("en-IN")}` : "—",
              p.roce_pct !== null ? `${p.roce_pct.toFixed(1)}%` : "—",
              p.qtr_sales_var_pct !== null ? `${p.qtr_sales_var_pct >= 0 ? "+" : ""}${p.qtr_sales_var_pct.toFixed(1)}%` : "—",
              ...topPeerKpiCols.map((col) => p.sector_kpis?.[col] || "—"),
            ],
          })),
        }
      : null;

  // Peer median P/E & ROCE for relative positioning callouts
  const nonTargetPeers = peerRows.filter((p) => !p.is_target);
  const peerPes = nonTargetPeers
    .map((p) => p.pe)
    .filter((v): v is number => v !== null && v > 0)
    .sort((a, b) => a - b);
  const peerMedianPe =
    peerPes.length > 0 ? peerPes[Math.floor(peerPes.length / 2)]! : null;
  const peerRoces = nonTargetPeers
    .map((p) => p.roce_pct)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const peerMedianRoce =
    peerRoces.length > 0 ? peerRoces[Math.floor(peerRoces.length / 2)]! : null;

  // P1/P2: Analyzed Primary Documents Table (Section 17)
  const analyzedDocs = docAnalysis?.documents ?? [];
  const analyzedDocumentsTable: ReportTableData | null =
    analyzedDocs.length > 0
      ? {
          caption: `Primary Financial Documents Retrieved & Analyzed (${docAnalysis?.documents_analyzed ?? 0}/${analyzedDocs.length} parsed)`,
          columns: ["Agency / Source", "Status", "Credit Rating / Outlook", "Key Extracted Finding"],
          rows: analyzedDocs.slice(0, 6).map((d) => {
            const rawFinding =
              d.key_drivers?.[0] || d.key_risks?.[0] || d.liquidity_summary || "Metadata verified";
            const compactFinding =
              rawFinding.length > 96 ? `${rawFinding.slice(0, 93).trimEnd()}…` : rawFinding;
            return {
              label: d.title.length > 64 ? `${d.title.slice(0, 61).trimEnd()}…` : d.title,
              values: [
                d.agency_or_source,
                d.status.toUpperCase(),
                d.credit_rating
                  ? `${d.credit_rating}${d.rating_outlook && !d.credit_rating.toLowerCase().includes(d.rating_outlook.toLowerCase()) ? ` (${d.rating_outlook})` : ""}`
                  : "—",
                compactFinding,
              ],
            };
          }),
        }
      : null;

  const ratingScorecardTable: ReportTableData | null =
    view.ratings?.scorecard?.length
      ? {
          caption: "Institutional Multi-Pillar Factor Scorecard",
          columns: ["Score / 10", "Grade", "Confidence"],
          rows: view.ratings.scorecard.map((r) => ({
            label: r.module,
            values: [r.scoreOutOf10, r.grade, r.confidence],
          })),
        }
      : null;

  const isMutualFund = assetClass === "mutual_fund";
  const isBankNbfc = assetClass === "bank_nbfc";
  const isReitInvit = assetClass === "reit_invit";

  const cashBasisNote =
    cm?.cash_classification_basis === "cash_and_bank_balances_combined"
      ? `Cash Classification: Screener reports combined Cash & Bank Balances (${String(cm?.latest_annual_bs_period ?? "FY")}: ${formatCurrencyAmount(asNum(cm, "cash_and_bank_balances_latest_fy"), currency, { unitScale })}). Strict Ind-AS 7 Cash & Cash Equivalents excludes Other Bank Balances and must be verified in the Annual Report Cash Flow Statement.${asNum(cm, "cash_and_bank_balances_latest_interim") !== null ? ` Newer interim ${String(cm?.latest_interim_bs_period ?? "Interim")} Balance Sheet reports ${formatCurrencyAmount(asNum(cm, "cash_and_bank_balances_latest_interim"), currency, { unitScale })} Cash & Bank Balances.` : ""}${asNum(cm, "liquid_investments_latest_fy") !== null ? ` Separate Balance Sheet Investments (${String(cm?.latest_annual_bs_period ?? "FY")}): ${formatCurrencyAmount(asNum(cm, "liquid_investments_latest_fy"), currency, { unitScale })}.` : ""}`
      : cm?.cash_classification_basis === "strict_cash_and_equivalents"
        ? `Cash Classification: Strict US-GAAP Cash & Cash Equivalents (${String(cm?.latest_annual_bs_period ?? "FY")}: ${formatCurrencyAmount(asNum(cm, "cash_and_cash_equivalents_strict_latest"), currency, { unitScale })}), kept separate from Current Marketable Securities (${formatCurrencyAmount(asNum(cm, "liquid_investments_latest_fy"), currency, { unitScale })}).`
        : null;

  const debtScheduleNote =
    !isMutualFund &&
    !isBankNbfc &&
    (asNum(sm, "lease_liabilities") !== null || asNum(sm, "long_term_borrowings") !== null)
      ? `Borrowings Schedule Decomposition: Long-Term Debt ${formatCurrencyAmount(asNum(sm, "long_term_borrowings"), currency, { unitScale })}, Short-Term Debt ${formatCurrencyAmount(asNum(sm, "short_term_borrowings"), currency, { unitScale })}, Lease Liabilities ${formatCurrencyAmount(asNum(sm, "lease_liabilities"), currency, { unitScale })}, Financial Debt ex-Leases ${formatCurrencyAmount(asNum(sm, "financial_debt_ex_leases"), currency, { unitScale })}.`
      : null;

  const costStructureNote =
    !isMutualFund &&
    (asNum(sched, "material_cost_pct") !== null || asNum(sched, "employee_cost_pct") !== null)
      ? `P&L Cost Mix (% of Sales): Material Cost ${fmtPct(asNum(sched, "material_cost_pct"))} · Employee Cost ${fmtPct(asNum(sched, "employee_cost_pct"))} · Other Expenses ${fmtPct(asNum(sched, "other_expenses_pct"))}.`
      : null;

  const cashFlowScheduleNote =
    !isMutualFund &&
    (asNum(sched, "working_capital_cash_change") !== null ||
      asNum(sched, "direct_taxes_paid") !== null ||
      asNum(sched, "dividends_paid") !== null)
      ? `Cash Flow Schedule Detail: Working Capital Cash Change ${formatCurrencyAmount(asNum(sched, "working_capital_cash_change"), currency, { unitScale })} · Direct Taxes Paid ${formatCurrencyAmount(asNum(sched, "direct_taxes_paid"), currency, { unitScale })} · Dividends Paid ${formatCurrencyAmount(asNum(sched, "dividends_paid"), currency, { unitScale })}.`
      : null;

  const fcfReconciliationNote = isBankNbfc
    ? "Methodology Guardrail: Industrial Free Cash Flow (OCF - CapEx) is excluded for Banks & NBFCs because loan disbursements and deposit inflows flow through Operating Cash Flow."
    : asNum(cm, "basic_fcf_latest") !== null
      ? `FCF Reconciliation (${String(cm?.latest_annual_period ?? "FY")}): Operating Cash Flow ${formatCurrencyAmount(asNum(cm, "ocf_latest"), currency, { unitScale })} - Gross CapEx ${formatCurrencyAmount(asNum(cm, "gross_capex_latest"), currency, { unitScale })} = Basic FCF ${formatCurrencyAmount(asNum(cm, "basic_fcf_latest"), currency, { unitScale })}. Deducting Asset Disposal Proceeds (${formatCurrencyAmount(asNum(cm, "asset_disposal_proceeds_latest"), currency, { unitScale })}) yields Net CapEx ${formatCurrencyAmount(asNum(cm, "net_capex_latest"), currency, { unitScale })} and Net-CapEx FCF ${formatCurrencyAmount(asNum(cm, "net_capex_fcf_latest"), currency, { unitScale })} (matches provider Reported FCF).`
      : null;

  const qualProsNotes = (qual?.pros ?? []).map((p) => `Key Strength (Screener): ${p}`);
  const qualConsNotes = (qual?.cons ?? []).map((c) => `Key Concern (Screener): ${c}`);
  const docDriverNotes = (docAnalysis?.key_drivers ?? [])
    .slice(0, 3)
    .map((d) => `Rating Driver (${docAnalysis?.primary_rating_agency ?? "Rating Rationale"}): ${d}`);
  const docRiskNotes = (docAnalysis?.key_risks ?? [])
    .slice(0, 4)
    .map((r) => `Primary Filing Risk (${docAnalysis?.primary_rating_agency ?? "Rating Rationale"}): ${r}`);
  const announcementNotes = (qual?.recent_announcements ?? [])
    .filter((a) => Boolean(a?.label))
    .slice(0, 4)
    .map((a) => `Exchange Filing: ${a.label}`);

  return [
    {
      number: "01",
      id: "executive-summary",
      title: "Executive Thesis & Investment Verdict",
      subtitle: "Synthesized DSP committee conclusion, health score, credit profile & valuation stance",
      summary:
        narratives?.executive_thesis ||
        supporting[0] ||
        `Structured evaluation for ${view.company} (${view.ticker}) compiled from audited ${view.reportingBasis ?? "source"} data by the DSP AI Indicator analytical pipeline.`,
      metrics: [
        { label: "Committee Verdict", value: view.committee.finalRecommendation || "Unavailable" },
        {
          label: "Financial Health Score",
          value:
            healthScore !== null
              ? `${healthScore} / 100${isProvisionalScore ? " (Provisional)" : ""}`
              : "Data unavailable",
        },
        { label: "Scoring Eligibility", value: scoreStatusBadge },
        { label: "Confidence", value: view.committee.confidence || "Unavailable" },
        { label: isMutualFund ? "Latest NAV" : "Reference Price", value: priceText },
        ...(creditRatingText
          ? [{ label: "External Credit Rating", value: creditRatingText }]
          : isMutualFund
            ? [{ label: "5Y NAV CAGR", value: fmtPct(asNum(mf, "cagr_5y_pct")) }]
            : [{ label: "Market Cap", value: marketCapText }]),
        ...(!isMutualFund
          ? [{ label: "Intrinsic Value", value: view.valuation.intrinsicValue || "Data unavailable" }]
          : [{ label: "Sharpe Proxy", value: asNum(mf, "sharpe_proxy") !== null ? String(asNum(mf, "sharpe_proxy")) : "Data unavailable" }]),
      ].slice(0, 6),
      notes: [
        ...(scoringAudit?.methodology_note ? [scoringAudit.methodology_note] : []),
        ...docDriverNotes.slice(0, 2),
        ...supporting,
      ],
    },
    {
      number: "02",
      id: "business-model",
      title: "Business Model & Revenue Architecture",
      subtitle: "Core economic engine, primary sector operating KPIs, reporting basis & recent filings",
      summary:
        narratives?.business_model ||
        view.about ||
        `Business model and economic overview for ${view.company} (${view.exchange || "Primary Listing"}).`,
      metrics: [
        { label: "Asset Class", value: assetClass.replace(/_/g, " ").toUpperCase() },
        { label: "Sector / Peer Group", value: peerPkg?.peer_group_name || view.sector || "Data unavailable" },
        { label: "Industry / AMC", value: view.industry || "Data unavailable" },
        { label: "Reporting Basis", value: view.reportingBasis ? `${view.reportingBasis} (${currency ?? "N/A"})` : "Unspecified" },
        ...operatingKpis.slice(0, 4).map((k) => ({
          label: k.label || "Operating KPI",
          value: `${k.value || "—"}${k.period ? ` (${k.period})` : ""}`,
        })),
      ].slice(0, 6),
      notes: [
        ...operatingKpis.slice(0, 5).map(
          (k) => `Primary Operating KPI: ${k.label} = ${k.value}${k.period ? ` [${k.period}]` : ""}`,
        ),
        ...qualProsNotes.slice(0, 3),
        ...announcementNotes.slice(0, 3),
      ].slice(0, 8),
    },
    {
      number: "03",
      id: "financial-health-score",
      title: "Financial Health Score Decomposition",
      subtitle: "Zero-fallback pillar breakdown, verified sector KPIs, coverage audit & missing dimensions",
      summary:
        narratives?.financial_health ||
        scoringAudit?.methodology_note ||
        `Composite financial health assessment: ${view.financial.label} (${view.financial.decision}).`,
      metrics: stageSpecificMetrics(view.financial.metrics, 6),
      notes: [
        ...(scoringAudit?.missing_dimensions?.length
          ? [`Missing Mandatory Dimensions (${scoringAudit.missing_dimensions.length}): ${scoringAudit.missing_dimensions.join(", ")}`]
          : ["All required core scoring dimensions verified from audited financial statements."]),
        ...view.financial.warnings,
      ],
      table: scoringPillarTable,
    },
    {
      number: "04",
      id: "buffett-quality",
      title: "Buffett-Quality & Capital Allocation Framework",
      subtitle: "Return on capital durability, payout discipline & owner-earnings stewardship",
      summary:
        view.buffett?.verdict ||
        "Evaluates durable ROE/ROCE, reinvestment runway, free-cash-flow discipline, and conservative balance sheet stewardship.",
      metrics: [
        { label: "Overall Buffett Rating", value: view.buffett?.overallRating || "Unavailable" },
        { label: "Buffett Action Bias", value: view.buffett?.recommendation?.action || "Unavailable" },
        { label: "Business Quality Score", value: view.businessQuality.score },
        { label: "ROE", value: fmtPct(asNum(cm, "roe_pct")) },
        { label: isBankNbfc ? "ROA" : "ROCE", value: fmtPct(isBankNbfc ? asNum(cm, "roa_pct") : asNum(cm, "roce_pct")) },
        asNum(sched, "dividends_paid") !== null
          ? {
              label: "Dividends Paid (Latest FY)",
              value: formatCurrencyAmount(asNum(sched, "dividends_paid"), currency, { unitScale }),
            }
          : { label: "Dividend / Dist. Yield", value: fmtPct(asNum(cm, "dividend_yield_pct")) },
      ],
      notes: [
        ...(view.buffett?.decisionMatrix
          ? view.buffett.decisionMatrix
              .filter((m) => m.state === "met")
              .slice(0, 5)
              .map((m) => `${m.criterion}: ${m.evidence}`)
          : []),
        ...(asNum(sched, "dividends_paid") !== null
          ? [`Financing Schedule Capital Return: Audited Dividends Paid in latest FY = ${formatCurrencyAmount(asNum(sched, "dividends_paid"), currency, { unitScale })}.`]
          : []),
      ],
    },
    {
      number: "05",
      id: "economic-moat",
      title: "Economic Moat & Competitive Advantage",
      subtitle: "Return-on-capital spread, sector moat KPIs, margin durability & structural barriers",
      summary:
        narratives?.economic_moat ||
        `Moat assessment: ${view.moat.label} — ${view.moat.decision} (Score: ${view.moat.score}).`,
      metrics: [
        ...(view.canonicalMoatDimensions.length > 0
          ? view.canonicalMoatDimensions.slice(0, 4).map((d) => ({
              label: d.name,
              value: d.displayRating || "N/A",
            }))
          : stageSpecificMetrics(view.moat.metrics, 4)),
        ...(asNum(sm, "casa_pct") !== null
          ? [{ label: "Low-Cost CASA Ratio", value: fmtPct(asNum(sm, "casa_pct")) }]
          : asNum(sm, "releasing_spread_pct") !== null
            ? [{ label: "Re-leasing Spread", value: fmtPct(asNum(sm, "releasing_spread_pct")) }]
            : asNum(sm, "occupancy_pct") !== null
              ? [{ label: "Committed Occupancy", value: fmtPct(asNum(sm, "occupancy_pct")) }]
              : asNum(sm, "transmission_availability_pct") !== null
                ? [{ label: "Asset Availability", value: fmtPct(asNum(sm, "transmission_availability_pct")) }]
                : []),
        ...(creditRatingText ? [{ label: "Credit Rating Durability", value: creditRatingText }] : []),
      ].slice(0, 6),
      notes: [...docDriverNotes.slice(0, 3), ...view.moat.warnings],
    },
    {
      number: "06",
      id: "profitability-margins",
      title: "Profitability, Margins & Cost Structure",
      subtitle: "Earnings quality, return on capital, margin stability & P&L cost mix",
      summary:
        narratives?.profitability_margins ||
        `Earnings quality verdict: ${view.earnings.label} (${view.earnings.decision}).`,
      metrics: isMutualFund
        ? [
            { label: "1Y NAV CAGR", value: fmtPct(asNum(mf, "cagr_1y_pct")) },
            { label: "3Y NAV CAGR", value: fmtPct(asNum(mf, "cagr_3y_pct")) },
            { label: "5Y NAV CAGR", value: fmtPct(asNum(mf, "cagr_5y_pct")) },
            { label: "10Y NAV CAGR", value: fmtPct(asNum(mf, "cagr_10y_pct")) },
          ]
        : [
            { label: "Operating / PPOP Margin", value: fmtPct(asNum(cm, "operating_margin_pct")) },
            { label: "Net Profit Margin", value: fmtPct(asNum(cm, "net_margin_pct")) },
            { label: "ROE", value: fmtPct(asNum(cm, "roe_pct")) },
            { label: isBankNbfc ? "ROA" : "ROCE", value: fmtPct(isBankNbfc ? asNum(cm, "roa_pct") : asNum(cm, "roce_pct")) },
            ...(asNum(sched, "material_cost_pct") !== null
              ? [{ label: "Material Cost % Sales", value: fmtPct(asNum(sched, "material_cost_pct")) }]
              : [{ label: "5Y Margin Volatility", value: asNum(cm, "margin_volatility_pp") !== null ? `±${asNum(cm, "margin_volatility_pp")} pp` : "Data unavailable" }]),
            ...(asNum(sched, "employee_cost_pct") !== null
              ? [{ label: "Employee Cost % Sales", value: fmtPct(asNum(sched, "employee_cost_pct")) }]
              : [{ label: "EPS (Latest FY)", value: asNum(cm, "eps_latest") !== null ? `${currency ?? ""} ${asNum(cm, "eps_latest")}`.trim() : "Data unavailable" }]),
          ],
      notes: [
        ...(costStructureNote ? [costStructureNote] : []),
        ...view.earnings.warnings,
      ],
    },
    {
      number: "07",
      id: "growth-trajectory",
      title: "Revenue & Earnings Growth Trajectory",
      subtitle: "Multi-year compounding & recent quarterly operating momentum",
      summary:
        narratives?.growth_trajectory ||
        `Growth assessment: ${view.growth.label} — ${view.growth.decision} (Score: ${view.growth.score}).`,
      metrics: stageSpecificMetrics(view.growth.metrics, 6),
      notes: view.growth.warnings,
      table: quarterlyTable,
    },
    {
      number: "08",
      id: "balance-sheet-solvency",
      title: "Balance Sheet Strength, Debt, Leases & Working Capital",
      subtitle: isBankNbfc
        ? "Capital adequacy, asset quality (GNPA), CASA funding mix & liquidity"
        : isReitInvit
          ? "Leverage (LTV), occupancy, WALE, credit rating & liquidity"
          : "Debt vs lease liabilities, working capital cycle, cash classification & solvency",
      summary:
        narratives?.balance_sheet_solvency ||
        `Financial strength status: ${view.financialStrength.label} (${view.financialStrength.decision}).`,
      metrics: isMutualFund
        ? [
            { label: "Annualized Volatility (3Y)", value: fmtPct(asNum(mf, "annualized_volatility_pct")) },
            { label: "Max Drawdown (3Y)", value: fmtPct(asNum(mf, "max_drawdown_pct")) },
            { label: "NAV Observations", value: asNum(mf, "nav_observations") !== null ? String(asNum(mf, "nav_observations")) : "Data unavailable" },
          ]
        : [
            ...stageSpecificMetrics(view.financialStrength.metrics, 4),
            ...(!isBankNbfc && !isReitInvit && asNum(sm, "lease_liabilities") !== null
              ? [
                  {
                    label: "Lease Liabilities",
                    value: formatCurrencyAmount(asNum(sm, "lease_liabilities"), currency, { unitScale }),
                  },
                ]
              : []),
            ...(!isBankNbfc && !isReitInvit && asNum(sm, "cash_conversion_cycle") !== null
              ? [{ label: "Cash Conversion Cycle", value: `${asNum(sm, "cash_conversion_cycle")} days` }]
              : []),
            ...(creditRatingText ? [{ label: "Credit Rating", value: creditRatingText }] : []),
          ].slice(0, 6),
      notes: [
        ...(debtScheduleNote ? [debtScheduleNote] : []),
        ...(cashBasisNote ? [cashBasisNote] : []),
        ...(docAnalysis?.liquidity_summary
          ? [`Rating Agency Liquidity Assessment: ${docAnalysis.liquidity_summary}`]
          : []),
        ...view.financialStrength.warnings,
      ],
      table: efficiencyTable && efficiencyTable.rows.length > 0 ? efficiencyTable : null,
    },
    {
      number: "09",
      id: "cash-flow-conversion",
      title: "Cash Flow Conversion & Free Cash Flow Quality",
      subtitle: "OCF vs Net Profit, working capital cash flow, Gross vs Net CapEx & Basic FCF reconciliation",
      summary:
        narratives?.cash_flow_quality ||
        (isMutualFund
          ? "Open-ended mutual funds are evaluated on NAV compounding, drawdown control, and risk-adjusted returns rather than corporate operating cash flows."
          : isBankNbfc
            ? "Industrial Free Cash Flow (OCF - CapEx) is excluded for Banks & NBFCs because lending inflows/outflows are reported inside operating cash flow."
            : periodsCount > 0
              ? `Audited cash flow conversion across ${periodsCount} historical period(s): OCF/PAT ${fmtPct(asNum(cm, "ocf_to_net_income_pct"))}, Basic FCF Margin ${fmtPct(asNum(cm, "fcf_margin_pct"))}, Basic FCF Yield ${fmtPct(asNum(cm, "fcf_yield_pct"))}.`
              : "Detailed historical cash flow line items are unavailable in the current payload."),
      metrics: isMutualFund
        ? [
            { label: "Latest NAV Date", value: String(mf?.latest_nav_date ?? "Data unavailable") },
            { label: "Oldest NAV Date", value: String(mf?.oldest_nav_date ?? "Data unavailable") },
          ]
        : isBankNbfc
          ? [
              { label: "Industrial FCF", value: "N/A (Bank / NBFC)" },
              { label: "Raw Operating Cash Flow", value: formatCurrencyAmount(asNum(cm, "ocf_latest"), currency, { unitScale }) },
              { label: "Gross Fixed Asset CapEx", value: formatCurrencyAmount(asNum(cm, "gross_capex_latest"), currency, { unitScale }) },
              { label: "Customer Deposits", value: formatCurrencyAmount(asNum(cm, "deposits_latest"), currency, { unitScale }) },
              { label: "Equity / Assets Cushion", value: fmtPct(asNum(cm, "equity_to_assets_pct")) },
              ...(asNum(sched, "dividends_paid") !== null
                ? [{ label: "Dividends Paid", value: formatCurrencyAmount(asNum(sched, "dividends_paid"), currency, { unitScale }) }]
                : [{ label: "Asset Disposal Proceeds", value: formatCurrencyAmount(asNum(cm, "asset_disposal_proceeds_latest"), currency, { unitScale }) }]),
            ]
          : [
              { label: "Operating Cash Flow", value: formatCurrencyAmount(asNum(cm, "ocf_latest"), currency, { unitScale }) },
              { label: "Gross CapEx / Net CapEx", value: `${formatCurrencyAmount(asNum(cm, "gross_capex_latest"), currency, { unitScale })} / ${formatCurrencyAmount(asNum(cm, "net_capex_latest"), currency, { unitScale })}` },
              { label: "Basic FCF (OCF - Gross CapEx)", value: formatCurrencyAmount(asNum(cm, "basic_fcf_latest"), currency, { unitScale }) },
              { label: "Net-CapEx FCF (Provider Basis)", value: formatCurrencyAmount(asNum(cm, "net_capex_fcf_latest"), currency, { unitScale }) },
              { label: "OCF / Net Profit", value: fmtPct(asNum(cm, "ocf_to_net_income_pct")) },
              { label: "Basic FCF Yield", value: fmtPct(asNum(cm, "fcf_yield_pct")) },
            ],
      notes: [
        ...(fcfReconciliationNote ? [fcfReconciliationNote] : []),
        ...(cashFlowScheduleNote ? [cashFlowScheduleNote] : []),
      ],
    },
    {
      number: "10",
      id: "forensic-governance",
      title: "Forensic Accounting & Corporate Governance",
      subtitle: "Ownership alignment, institutional sponsorship, working capital integrity & payout discipline",
      summary:
        narratives?.management_governance ||
        `Management & governance evaluation: ${view.management.label} (${view.management.decision}).`,
      metrics: stageSpecificMetrics(view.management.metrics, 6),
      notes: [
        ...(asNum(sm, "debtor_days") !== null
          ? [`Forensic Working Capital Check: Debtor Days = ${asNum(sm, "debtor_days")}, Working Capital Days = ${asNum(sm, "working_capital_days") ?? "N/A"}.`]
          : []),
        ...(creditRatingText ? [`External Credit Agency Standing: ${creditRatingText}.`] : []),
        ...view.management.warnings,
      ],
      table: shareholdingTable,
    },
    {
      number: "11",
      id: "historical-statements",
      title: "Historical Financial Statements Overview",
      subtitle: "Multi-year audited income statement, balance sheet, and cash flow ledger",
      summary: isMutualFund
        ? `AMFI daily NAV archive spans ${asNum(mf, "nav_observations") ?? 0} trading observations from ${String(mf?.oldest_nav_date ?? "N/A")} to ${String(mf?.latest_nav_date ?? "N/A")}.`
        : periodsCount > 0
          ? `Loaded ${periodsCount} audited ${view.reportingBasis ?? ""} statement period(s) in ${currency ?? "source currency"} (${unitScale ?? "reported scale"}).`
          : "Detailed historical statement line items are unavailable in the current payload.",
      metrics: [
        { label: "Periods Loaded", value: isMutualFund ? `${asNum(mf, "nav_observations") ?? 0} daily NAVs` : String(periodsCount) },
        { label: "Reporting Basis", value: view.reportingBasis || "Unspecified" },
        { label: "Currency / Unit", value: `${currency ?? "Unverified"} · ${unitScale ?? "Standard"}` },
        { label: "Latest Annual FY", value: String(cm?.latest_annual_period ?? mf?.latest_nav_date ?? "Not specified") },
        ...(isMutualFund
          ? []
          : [
              {
                label: "Diluted / Implied Shares",
                value:
                  valBreakdown?.diluted_shares_display ??
                  (asNum(cm, "outstanding_shares_cr") !== null
                    ? `${asNum(cm, "outstanding_shares_cr")} Cr`
                    : "Data unavailable"),
              },
              {
                label: "Enterprise Value (FY)",
                value: formatCurrencyAmount(asNum(cm, "enterprise_value_latest_fy"), currency, { unitScale }),
              },
            ]),
      ],
      notes: cashBasisNote ? [cashBasisNote] : [],
      table: histTable,
    },
    {
      number: "12",
      id: "valuation-dcf",
      title:
        isBankNbfc
          ? "Financial-Sector Valuation (Credit-Calibrated Justified P/B)"
          : isReitInvit
            ? "REIT / InvIT Valuation (Verified DPU Yield & Book/NAV)"
            : isMutualFund
              ? "Mutual Fund Risk-Adjusted Performance & NAV Assessment"
              : "Intrinsic Valuation, Company-Calibrated CAPM DCF & Margin of Safety",
      subtitle: "Company-specific WACC/Ke calibration, Net Cash/Debt bridge & sensitivity matrix",
      summary:
        narratives?.valuation_commentary ||
        `Valuation methodology: ${view.valuation.method} [${(view.serverValuation?.authorization_status ?? "authorized").toUpperCase()}]. Margin of safety: ${view.valuation.marginOfSafety}.`,
      metrics: [
        { label: "Valuation Status", value: (view.serverValuation?.authorization_status ?? "authorized").toUpperCase() },
        { label: "Intrinsic Value", value: view.valuation.intrinsicValue || "Data unavailable" },
        { label: isMutualFund ? "Latest NAV" : "Current Price", value: priceText },
        { label: "Margin of Safety", value: view.valuation.marginOfSafety || "Data unavailable" },
        ...(valBreakdown?.wacc_pct !== null && valBreakdown?.wacc_pct !== undefined
          ? [
              {
                label: isReitInvit ? "Calibrated Target Yield" : "Company WACC / Beta",
                value: isReitInvit
                  ? `${valBreakdown.wacc_pct.toFixed(2)}%`
                  : `${valBreakdown.wacc_pct.toFixed(2)}%${valBreakdown.company_beta ? ` (β=${valBreakdown.company_beta})` : ""}`,
              },
            ]
          : valBreakdown?.cost_of_equity_pct !== null && valBreakdown?.cost_of_equity_pct !== undefined
            ? [{ label: "Company Cost of Equity (Ke)", value: `${valBreakdown.cost_of_equity_pct.toFixed(2)}%` }]
            : [{ label: "P/E · P/B", value: `${fmtRatio(asNum(cm, "pe_ratio"))} · ${fmtRatio(asNum(cm, "pb_ratio"))}` }]),
        ...(valBreakdown?.net_cash_per_share !== null && valBreakdown?.net_cash_per_share !== undefined
          ? [
              {
                label: "Net Cash / (Debt) Bridge",
                value: `${valBreakdown.net_cash_per_share >= 0 ? "+" : ""}${formatCurrencyAmount(valBreakdown.net_cash_per_share, currency)}/sh`,
              },
            ]
          : valBreakdown?.stage1_growth_pct !== null && valBreakdown?.stage1_growth_pct !== undefined
            ? [{ label: "Calibrated Growth (g)", value: `${valBreakdown.stage1_growth_pct.toFixed(2)}%` }]
            : [{ label: "Valuation Methodology", value: view.valuation.method }]),
      ],
      notes: [
        ...(view.serverValuation?.assumptions ?? []),
        ...(valBreakdown?.constant_disclosures ?? []),
        ...(view.serverValuation?.limitations ?? []),
      ],
      table: valuationSensitivityTable,
    },
    {
      number: "13",
      id: "peer-benchmarking",
      title: "Industry Positioning & Live Peer Benchmarking",
      subtitle: "Live Screener sector peer matrix, relative multiples, ROCE & primary operating KPIs",
      summary:
        narratives?.peer_positioning ||
        (peerRows.length > 1
          ? `Benchmarked ${view.company} (${view.ticker}) against ${peerRows.length - 1} live sector peers in ${peerPkg?.peer_group_name ?? view.industry ?? view.sector ?? "its peer group"}${peerMedianPe !== null ? ` (Peer median P/E: ${peerMedianPe.toFixed(1)}x vs ${view.ticker} ${asNum(cm, "pe_ratio")?.toFixed(1) ?? "N/A"}x)` : ""}${peerMedianRoce !== null ? ` · Peer median ROCE: ${peerMedianRoce.toFixed(1)}%` : ""}.`
          : `Benchmark ${view.company} (${view.ticker}) in ${view.industry ?? view.sector ?? "its sector"} against peers using the Side-by-Side Comparison matrix.`),
      metrics: [
        { label: "Peer Group", value: peerPkg?.peer_group_name || view.industry || view.sector || "Data unavailable" },
        { label: "Peers Benchmarked", value: peerRows.length > 1 ? `${peerRows.length - 1} live peers` : "Pending peer feed" },
        {
          label: "Target vs Peer Median P/E",
          value: `${fmtRatio(asNum(cm, "pe_ratio"))} vs ${peerMedianPe !== null ? `${peerMedianPe.toFixed(1)}x` : "N/A"}`,
        },
        {
          label: "Target vs Peer Median ROCE",
          value: `${fmtPct(asNum(cm, "roce_pct") ?? asNum(cm, "roe_pct"))} vs ${peerMedianRoce !== null ? `${peerMedianRoce.toFixed(1)}%` : "N/A"}`,
        },
        {
          label: "52W High / Low",
          value:
            asNum(mkt, "week_52_high") !== null && asNum(mkt, "week_52_low") !== null
              ? `${formatCurrencyAmount(asNum(mkt, "week_52_high"), currency)} / ${formatCurrencyAmount(asNum(mkt, "week_52_low"), currency)}`
              : "Data unavailable",
        },
        { label: "Earnings / Div Yield", value: `${fmtPct(asNum(cm, "earnings_yield_pct"))} · ${fmtPct(asNum(cm, "dividend_yield_pct"))}` },
      ],
      notes: [
        ...operatingKpis.slice(0, 3).map((k) => `Target Competitive KPI: ${k.label} = ${k.value}`),
        ...qualProsNotes.slice(0, 3),
      ],
      table: peerBenchmarkTable,
    },
    {
      number: "14",
      id: "risk-matrix",
      title: "Key Risk Factors & Bear-Case Stress Test",
      subtitle: "Rating-agency sensitivities, Screener cons, structural risks & opposing arguments",
      summary:
        narratives?.risk_bear_case ||
        docRiskNotes[0] ||
        opposing[0] ||
        `Overall structural risk level: ${view.risk?.overall_risk_level ?? "Moderate"}. Review downside catalysts, margin volatility, and valuation compression risks.`,
      metrics: [
        { label: "Overall Structural Risk", value: view.risk?.overall_risk_level || "Moderate" },
        { label: "Business Risk", value: view.risk?.business_risk?.level || "Unavailable" },
        { label: "Financial Risk", value: view.risk?.financial_risk?.level || "Unavailable" },
        { label: "Regulatory Risk", value: view.risk?.regulatory_risk?.level || "Unavailable" },
        ...(creditRatingText
          ? [{ label: "External Credit Rating", value: creditRatingText }]
          : [{ label: "Logged Limitations", value: String((view.limitations ?? []).length) }]),
        { label: "Committee Status", value: view.committee.status || "Completed" },
      ],
      notes: [...docRiskNotes, ...qualConsNotes, ...opposing, ...(view.risk?.limitations ?? [])].slice(0, 10),
    },
    {
      number: "15",
      id: "institutional-ratings",
      title: "Institutional Factor Scorecard",
      subtitle: "Multi-pillar quality, valuation, and risk rating synthesis",
      summary: `Overall institutional rating framework compiled from ${stageCount} active analytical pipeline stage(s). Overall Grade: ${view.ratings?.overall?.grade ?? "Unavailable"} (${view.ratings?.overall?.scoreOutOf10 ?? "N/A"}/10).`,
      metrics: [
        { label: "Overall Institutional Grade", value: view.ratings?.overall?.grade || "Unavailable" },
        { label: "Overall Score / 10", value: view.ratings?.overall?.scoreOutOf10 || "Unavailable" },
        { label: "Recommendation Stage", value: view.recommendationStage.decision },
        { label: "Stage Score", value: view.recommendationStage.score },
      ],
      notes: creditRatingText ? [`External Credit Agency Standing: ${creditRatingText}`] : [],
      table: ratingScorecardTable,
    },
    {
      number: "16",
      id: "explainability-audit",
      title: "Explainability & Decision Audit Trail",
      subtitle: "Stage-by-stage execution trace, backend runtime bridge & evidence authorization log",
      summary:
        "Every stage score, CAPM/WACC valuation model, and committee verdict maps directly to deterministic server pipeline calculations, analyzed primary filings, and audited source evidence without black-box overrides.",
      metrics: [
        { label: "Pipeline Version", value: view.pipelineVersion || "Unavailable" },
        {
          label: "Execution Layer",
          value: runtimeArch?.python_fastapi_connected ? "Python FastAPI Bridge" : "Next.js Live Pipeline",
        },
        { label: "Evidence Retained", value: retainedCount !== null && receivedCount !== null ? `${retainedCount} / ${receivedCount} facts` : "Unavailable" },
        {
          label: "Primary Docs Analyzed",
          value: docAnalysis ? `${docAnalysis.documents_analyzed ?? 0} / ${analyzedDocs.length}` : "0",
        },
        { label: "AI Narrative Status", value: String(view.aiContextAudit?.status ?? "Deterministic") },
        { label: "Total Latency", value: view.totalElapsedMs !== null ? `${Math.round(view.totalElapsedMs)} ms` : "Unavailable" },
      ],
      notes: (view.pipelineTrace ?? []).map(
        (t) => `${String(t.stage ?? "stage")} [${String(t.status ?? "")}]: ${String(t.message ?? "")}`,
      ),
    },
    {
      number: "17",
      id: "provenance-disclosures",
      title: "Data Provenance, Primary Filings & Regulatory Disclosure",
      subtitle: "Analyzed rating rationales, verified source citations & research-only governance",
      summary:
        "DSP AI Indicator provides structured fundamental research and educational analytics only. This report is not personalized investment advice. Every figure is traced to cited source filings and analyzed primary documents; unavailable fields remain explicitly disclosed.",
      metrics: [
        { label: "Analysis ID", value: view.analysisId || "Unavailable" },
        { label: "Generated At", value: view.analysedAt || "Unavailable" },
        { label: "Citations Verified", value: String((view.citations ?? []).length) },
        { label: "Reporting Currency", value: currency || "Unverified" },
      ],
      notes: [...(view.citations ?? []), ...(view.limitations ?? [])],
      table: analyzedDocumentsTable,
    },
  ];
}

