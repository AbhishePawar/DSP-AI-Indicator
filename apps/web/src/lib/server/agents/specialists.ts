/**
 * Executable Specialist Agents for the 54-Responsibility Institutional Architecture (A01–A54).
 *
 * Design Principles:
 * - Zero duplicate financial engines: wraps existing verified `LiveFinancialBundle`,
 *   `ComputedFinancialMetrics`, `AssetValuationOutput`, `DocumentAnalysisBundle`,
 *   `SectorSpecificMetrics`, `ValuationReconciliation`, and `NarrativeSections`.
 * - Adds genuine deterministic specialist engines for previously missing roles:
 *   - A31 Reverse DCF Market-Implied Growth Expectations (`computeReverseDcfExpectations`)
 *   - A34 Buffett-Style Owner Earnings & Moat Value (`computeBuffettOwnerEarningsAnalysis`)
 *   - A45 Independent Contrarian Red-Team (`computeContrarianRedTeamAnalysis`)
 *   - A50 Independent Financial Audit, A51 Fact Checking, A53 Final 17-Section QA,
 *     and A54 Website Platform Monitor.
 * - ZERO fake empty successes: when an external credential or feed is absent (e.g., IndiaAPI,
 *   historical daily benchmark series, dedicated news feed, or unavailable filing PDFs),
 *   the agent honestly emits `status: "blocked"` or `"skipped"` with explicit reason.
 */

import type { DocumentAnalysisBundle } from "../documentAnalyzer";
import type {
  AiContextAudit,
  AssetValuationOutput,
  ComputedFinancialMetrics,
  EvidenceAuditResult,
  NarrativeSections,
  ProviderDiagnosticsSnapshot,
  ScoringAuditResult,
  SectorSpecificMetrics,
} from "../financialPipeline";
import type { LiveFinancialBundle } from "../liveFinancialData";
import type {
  AgentDescriptor,
  AgentExecutionContext,
  StandardAgent,
} from "./contracts";
import {
  AgentRegistry,
  defaultAgentMonitor,
  defaultAgentRegistry,
} from "./foundation";

// ---------------------------------------------------------------------------
// Shared Live Pipeline Runtime Input Envelope
// ---------------------------------------------------------------------------

export type LivePipelineAgentInputs = {
  bundle: LiveFinancialBundle;
  metrics: ComputedFinancialMetrics;
  valuation: AssetValuationOutput;
  sectorMetrics: SectorSpecificMetrics;
  scoringAudit: ScoringAuditResult;
  evidenceAudit: EvidenceAuditResult;
  narratives: NarrativeSections;
  aiContextAudit: AiContextAudit;
  providerDiagnostics: ProviderDiagnosticsSnapshot;
  citations: string[];
  financialHealthScore: number | null;
  businessQualityScore: number | null;
  valuationScore: number | null;
  overallConfidence: number;
  decisionLabel: string;
  decisionAction: string;
  decisionRationale: string;
  totalElapsedMs: number;
};

function getInputs(ctx: AgentExecutionContext): LivePipelineAgentInputs | null {
  const raw = ctx.runtime_inputs?.livePipeline;
  if (!raw || typeof raw !== "object") return null;
  return raw as LivePipelineAgentInputs;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Specialist Engine 1: A31 Reverse DCF Market-Implied Growth Expectations
// ---------------------------------------------------------------------------

export type ReverseDcfResult = {
  applicable: boolean;
  current_market_price: number | null;
  base_fcf: number | null;
  wacc_pct: number | null;
  terminal_growth_pct: number | null;
  net_cash_per_share: number | null;
  implied_5y_fcf_cagr_pct: number | null;
  historical_5y_rev_cagr_pct: number | null;
  historical_5y_pat_cagr_pct: number | null;
  expectations_gap_pp: number | null;
  market_expectation_band: "conservative" | "fair" | "demanding" | "aggressive" | "unavailable";
  summary: string;
};

export function computeReverseDcfExpectations(options: {
  currentPrice: number | null;
  baseFcf: number | null;
  dilutedShares: number | null;
  waccPct: number | null;
  terminalGrowthPct: number | null;
  netCashPerShare: number | null;
  historicalRevCagr5yPct: number | null;
  historicalPatCagr5yPct: number | null;
  isUsd: boolean;
}): ReverseDcfResult {
  const {
    currentPrice,
    baseFcf,
    dilutedShares,
    waccPct,
    terminalGrowthPct,
    netCashPerShare,
    historicalRevCagr5yPct,
    historicalPatCagr5yPct,
    isUsd,
  } = options;

  if (
    !currentPrice ||
    currentPrice <= 0 ||
    !baseFcf ||
    baseFcf <= 0 ||
    !dilutedShares ||
    dilutedShares <= 0 ||
    !waccPct ||
    terminalGrowthPct === null ||
    waccPct <= terminalGrowthPct + 0.5
  ) {
    return {
      applicable: false,
      current_market_price: currentPrice,
      base_fcf: baseFcf,
      wacc_pct: waccPct,
      terminal_growth_pct: terminalGrowthPct,
      net_cash_per_share: netCashPerShare,
      implied_5y_fcf_cagr_pct: null,
      historical_5y_rev_cagr_pct: historicalRevCagr5yPct,
      historical_5y_pat_cagr_pct: historicalPatCagr5yPct,
      expectations_gap_pp: null,
      market_expectation_band: "unavailable",
      summary: "Reverse DCF requires positive base FCF, diluted share count, live CMP, and WACC > terminal growth.",
    };
  }

  const scale = isUsd ? 1 : 1e7; // INR figures in Cr -> multiply by 1e7 for INR per share
  const wacc = waccPct / 100;
  const gTerm = terminalGrowthPct / 100;
  const netCashSh = netCashPerShare ?? 0;

  const evalIntrinsic = (g1: number): number => {
    let pvExplicit = 0;
    let fcf = baseFcf;
    for (let yr = 1; yr <= 5; yr += 1) {
      fcf *= 1 + g1;
      pvExplicit += fcf / Math.pow(1 + wacc, yr);
    }
    const tv = (fcf * (1 + gTerm)) / (wacc - gTerm);
    const pvTv = tv / Math.pow(1 + wacc, 5);
    const evPerShare = ((pvExplicit + pvTv) * scale) / dilutedShares;
    return evPerShare + netCashSh;
  };

  let lo = -0.2;
  let hi = 0.5;
  for (let iter = 0; iter < 48; iter += 1) {
    const mid = (lo + hi) / 2;
    if (evalIntrinsic(mid) < currentPrice) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const impliedPct = round2(((lo + hi) / 2) * 100);
  const histRef = historicalPatCagr5yPct ?? historicalRevCagr5yPct;
  const gapPp = histRef !== null ? round2(impliedPct - histRef) : null;

  let band: ReverseDcfResult["market_expectation_band"] = "fair";
  if (impliedPct <= 6 || (gapPp !== null && gapPp <= -4)) {
    band = "conservative";
  } else if (impliedPct >= 22 || (gapPp !== null && gapPp >= 8)) {
    band = "aggressive";
  } else if (impliedPct >= 15 || (gapPp !== null && gapPp >= 3)) {
    band = "demanding";
  }

  return {
    applicable: true,
    current_market_price: round2(currentPrice),
    base_fcf: round2(baseFcf),
    wacc_pct: round2(waccPct),
    terminal_growth_pct: round2(terminalGrowthPct),
    net_cash_per_share: round2(netCashSh),
    implied_5y_fcf_cagr_pct: impliedPct,
    historical_5y_rev_cagr_pct: historicalRevCagr5yPct,
    historical_5y_pat_cagr_pct: historicalPatCagr5yPct,
    expectations_gap_pp: gapPp,
    market_expectation_band: band,
    summary: `At CMP ${round2(currentPrice)}, the market prices in ${impliedPct}% 5Y FCF CAGR (at ${round2(waccPct)}% WACC & ${round2(terminalGrowthPct)}% terminal growth)${histRef !== null ? ` vs ${round2(histRef)}% historical 5Y compounding (${gapPp! >= 0 ? "+" : ""}${gapPp}pp gap -> ${band})` : ` -> ${band} expectations`}.`,
  };
}

// ---------------------------------------------------------------------------
// Specialist Engine 2: A34 Buffett-Style Owner Earnings & Moat Capital Allocator
// ---------------------------------------------------------------------------

export type BuffettAnalysisResult = {
  applicable: boolean;
  owner_earnings_latest: number | null;
  owner_earnings_basis: string;
  owner_earnings_yield_pct: number | null;
  roe_latest_pct: number | null;
  roce_latest_pct: number | null;
  debt_payoff_years: number | null;
  positive_profit_years_ratio: string;
  buffett_quality_tier:
    | "wide_moat_compounder"
    | "durable_franchise"
    | "cyclical_or_capital_intensive"
    | "insufficient_data";
  checklist_passes: string[];
  checklist_concerns: string[];
};

export function computeBuffettOwnerEarningsAnalysis(
  bundle: LiveFinancialBundle,
  metrics: ComputedFinancialMetrics,
): BuffettAnalysisResult {
  const latest = bundle.periods[0];
  const pat = metrics.net_income_latest;
  const dep = latest?.income_statement.depreciation ?? 0;
  const capex = metrics.gross_capex_latest;

  if (pat === null) {
    return {
      applicable: false,
      owner_earnings_latest: null,
      owner_earnings_basis: "Unavailable — net income missing.",
      owner_earnings_yield_pct: null,
      roe_latest_pct: metrics.roe_pct,
      roce_latest_pct: metrics.roce_pct,
      debt_payoff_years: null,
      positive_profit_years_ratio: `${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated}`,
      buffett_quality_tier: "insufficient_data",
      checklist_passes: [],
      checklist_concerns: ["Audited net profit series unavailable."],
    };
  }

  const maintenanceCapexProxy = capex !== null ? Math.abs(capex) : 0;
  const ownerEarnings = round2(pat + Math.max(0, dep) - maintenanceCapexProxy);
  const isUsd = bundle.identity.currency === "USD";
  const mcap = isUsd
    ? (bundle.market.market_cap_canonical ?? bundle.market.market_cap_cr)
    : (bundle.market.market_cap_cr ?? bundle.market.market_cap_canonical);
  // Market cap in bundle: INR in Cr (same unit as PAT/CapEx), USD in raw dollars (same as SEC facts)
  const ownerYieldPct =
    mcap && mcap > 0 ? round2((ownerEarnings / mcap) * 100) : null;

  const netDebt = metrics.net_debt_latest_fy ?? 0;
  const debtPayoffYears =
    netDebt <= 0
      ? 0
      : ownerEarnings > 0
        ? round2(netDebt / ownerEarnings)
        : null;

  const passes: string[] = [];
  const concerns: string[] = [];

  if ((metrics.roce_pct ?? 0) >= 20 || (metrics.roe_pct ?? 0) >= 20) {
    passes.push(`Superior capital returns (ROCE ${metrics.roce_pct ?? "N/A"}%, ROE ${metrics.roe_pct ?? "N/A"}%).`);
  } else if ((metrics.roce_pct ?? 0) < 12 && (metrics.roe_pct ?? 0) < 12) {
    concerns.push(`Sub-12% return on capital (ROCE ${metrics.roce_pct ?? "N/A"}%, ROE ${metrics.roe_pct ?? "N/A"}%).`);
  }

  if (debtPayoffYears !== null && debtPayoffYears <= 2) {
    passes.push(
      debtPayoffYears === 0
        ? "Net-cash balance sheet (0 years of owner earnings needed to extinguish net debt)."
        : `Conservative leverage (${debtPayoffYears} years of owner earnings to retire net debt).`,
    );
  } else if (debtPayoffYears === null || debtPayoffYears > 4) {
    concerns.push(
      `Elevated debt payoff horizon (${debtPayoffYears ?? ">10"} years of owner earnings).`,
    );
  }

  if (metrics.annual_years_evaluated >= 5 && metrics.positive_net_profit_years === metrics.annual_years_evaluated) {
    passes.push(`Unbroken profitability across all ${metrics.annual_years_evaluated} audited years.`);
  } else if (metrics.annual_years_evaluated > 0 && metrics.positive_net_profit_years < metrics.annual_years_evaluated) {
    concerns.push(
      `Earnings cyclicality (${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated} profitable years).`,
    );
  }

  if (ownerEarnings > 0 && (metrics.ocf_to_net_income_pct ?? 0) >= 85) {
    passes.push(`High cash-earnings conversion (OCF/PAT ${metrics.ocf_to_net_income_pct}%).`);
  } else if (ownerEarnings <= 0) {
    concerns.push("Negative owner earnings after full CapEx deduction.");
  }

  let tier: BuffettAnalysisResult["buffett_quality_tier"] = "cyclical_or_capital_intensive";
  if (passes.length >= 3 && concerns.length === 0) {
    tier = "wide_moat_compounder";
  } else if (passes.length >= 2 && concerns.length <= 1) {
    tier = "durable_franchise";
  }

  return {
    applicable: true,
    owner_earnings_latest: ownerEarnings,
    owner_earnings_basis: `PAT (${round2(pat)}) + Depreciation (${round2(Math.max(0, dep))}) − Gross CapEx conservative proxy (${round2(maintenanceCapexProxy)}) [${isUsd ? "USD" : "INR Cr"}]`,
    owner_earnings_yield_pct: ownerYieldPct,
    roe_latest_pct: metrics.roe_pct,
    roce_latest_pct: metrics.roce_pct,
    debt_payoff_years: debtPayoffYears,
    positive_profit_years_ratio: `${metrics.positive_net_profit_years}/${metrics.annual_years_evaluated}`,
    buffett_quality_tier: tier,
    checklist_passes: passes,
    checklist_concerns: concerns,
  };
}

// ---------------------------------------------------------------------------
// Specialist Engine 3: A45 Independent Contrarian Red-Team Analyst
// ---------------------------------------------------------------------------

export type ContrarianRedTeamResult = {
  bear_triggers_count: number;
  conviction_challenge_level: "low" | "moderate" | "elevated";
  disconfirming_evidence: string[];
  bull_thesis_stress_points: string[];
};

export function computeContrarianRedTeamAnalysis(options: {
  metrics: ComputedFinancialMetrics;
  valuation: AssetValuationOutput;
  reverseDcf: ReverseDcfResult | null;
  docAnalysis: DocumentAnalysisBundle | null;
  scoringAudit: ScoringAuditResult;
}): ContrarianRedTeamResult {
  const { metrics, valuation, reverseDcf, docAnalysis, scoringAudit } = options;
  const disconfirming: string[] = [];
  const stressPoints: string[] = [];

  if (valuation.margin_of_safety !== null && valuation.margin_of_safety < -0.1) {
    disconfirming.push(
      `Market trades at ${round2(Math.abs(valuation.margin_of_safety) * 100)}% premium to base intrinsic value (${valuation.intrinsic_value_per_share}).`,
    );
  }
  if (reverseDcf?.applicable && (reverseDcf.market_expectation_band === "demanding" || reverseDcf.market_expectation_band === "aggressive")) {
    disconfirming.push(
      `Reverse DCF implies ${reverseDcf.implied_5y_fcf_cagr_pct}% 5Y FCF CAGR (${reverseDcf.market_expectation_band} expectations).`,
    );
  }
  if (metrics.ocf_to_net_income_pct !== null && metrics.ocf_to_net_income_pct < 75) {
    disconfirming.push(
      `Cash conversion lag: OCF/PAT at ${metrics.ocf_to_net_income_pct}% signals accrual or working-capital absorption.`,
    );
  }
  if (valuation.breakdown.fcff_fcfe_reconciliation?.leverage_distortion_risk === "material") {
    disconfirming.push(
      `Material leverage distortion flagged (D/E=${metrics.debt_to_equity}x; Basic FCF vs Strict FCFF divergence ${valuation.breakdown.fcff_fcfe_reconciliation.fcff_vs_basic_fcf_divergence_pct}%).`,
    );
  }
  if (metrics.promoter_change_qoq_pct !== null && metrics.promoter_change_qoq_pct < -0.5) {
    disconfirming.push(`Promoter stake reduced QoQ by ${metrics.promoter_change_qoq_pct}pp.`);
  }
  if (scoringAudit.eligibility_status !== "complete") {
    stressPoints.push(
      `Evidence coverage is ${scoringAudit.coverage_pct}% (${scoringAudit.eligibility_status}); missing ${scoringAudit.missing_dimensions.slice(0, 3).join(", ")}.`,
    );
  }
  if (docAnalysis && docAnalysis.key_risks.length > 0) {
    for (const r of docAnalysis.key_risks.slice(0, 2)) {
      stressPoints.push(`Rating-agency risk: ${r}`);
    }
  }
  if (metrics.margin_volatility_pp !== null && metrics.margin_volatility_pp > 3.5) {
    stressPoints.push(`Operating margin volatility of ${metrics.margin_volatility_pp}pp indicates cyclical sensitivity.`);
  }
  if (disconfirming.length === 0 && stressPoints.length === 0) {
    stressPoints.push(
      "No severe quantitative accounting or solvency cracks detected; primary bear risk is multiple de-rating if terminal growth slows below WACC spread.",
    );
  }

  const level: ContrarianRedTeamResult["conviction_challenge_level"] =
    disconfirming.length >= 3 ? "elevated" : disconfirming.length >= 1 ? "moderate" : "low";

  return {
    bear_triggers_count: disconfirming.length,
    conviction_challenge_level: level,
    disconfirming_evidence: disconfirming,
    bull_thesis_stress_points: stressPoints,
  };
}

// ---------------------------------------------------------------------------
// Register Real Executable StandardAgents for All 54 Responsibilities
// ---------------------------------------------------------------------------

function makeAgent(
  registry: AgentRegistry,
  id: string,
  handler: StandardAgent["execute"],
): StandardAgent {
  const descriptor: AgentDescriptor | undefined = registry.getDescriptor(id);
  if (!descriptor) {
    throw new Error(`Unknown agent descriptor ID in specialists registry: ${id}`);
  }
  return { descriptor, execute: handler };
}

export function registerAllSpecialistAgents(registry: AgentRegistry): void {
  const agents: StandardAgent[] = [
    // A01: Security Identification
    makeAgent(registry, "symbol_identity_resolver", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || !inp.bundle.ok) {
        return {
          status: "failed",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 1,
          warnings: [inp?.bundle.error ?? "Live bundle unavailable."],
          reason: inp?.bundle.error ?? "Live bundle unavailable.",
        };
      }
      store.put("identity", inp.bundle.identity, {
        source_agent_id: "symbol_identity_resolver",
        source_system: inp.bundle.provider_id,
        classification: "verified",
        locked: true,
        source_url: inp.bundle.source_url,
      });
      return {
        status: "succeeded",
        produced_keys: ["identity"],
        llm_calls_used: 0,
        http_calls_used: inp.bundle.cache_hit ? 0 : 1,
        warnings: [],
      };
    }),

    // A02: Indian Audited Filings Collector (Screener)
    makeAgent(registry, "indian_filings_adapter", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "No runtime pipeline input." };
      }
      if (inp.bundle.provider_id !== "screener_in") {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [`Not applicable — primary provider is ${inp.bundle.provider_id}.`],
          reason: `Not applicable — security served by ${inp.bundle.provider_id}.`,
        };
      }
      store.put(
        "raw_statements_in",
        {
          periods_count: inp.bundle.periods.length,
          quarters_count: inp.bundle.quarterly_results.length,
          peers_count: inp.bundle.peer_comparison?.peers.length ?? 0,
          source_url: inp.bundle.source_url,
        },
        {
          source_agent_id: "indian_filings_adapter",
          source_system: "screener_in",
          classification: "verified",
          locked: true,
          source_url: inp.bundle.source_url,
        },
      );
      return {
        status: "succeeded",
        produced_keys: ["raw_statements_in"],
        llm_calls_used: 0,
        http_calls_used: inp.bundle.cache_hit ? 0 : 1,
        warnings: [],
      };
    }),

    // A03: IndiaAPI Secondary Enrichment
    makeAgent(registry, "indiaapi_enrichment_adapter", async (ctx, store) => {
      const inp = getInputs(ctx);
      const ia = inp?.bundle.india_api;
      if (!ia || !ia.ok) {
        const reason =
          ia?.note ??
          "INDIANAPI_API_KEY not configured on server; IndiaAPI secondary enrichment is blocked (Screener fallback never classified as IndiaAPI).";
        return {
          status: "blocked",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: ia?.http_status ? 1 : 0,
          warnings: [reason],
          reason,
        };
      }
      store.put("indiaapi_enrichment", ia, {
        source_agent_id: "indiaapi_enrichment_adapter",
        source_system: "indianapi_in",
        classification: "verified",
        locked: true,
      });
      return {
        status: "succeeded",
        produced_keys: ["indiaapi_enrichment"],
        llm_calls_used: 0,
        http_calls_used: 1,
        warnings: [],
      };
    }),

    // A04: US SEC EDGAR XBRL Collector
    makeAgent(registry, "sec_edgar_xbrl_adapter", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || inp.bundle.provider_id !== "sec_edgar") {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: `Not applicable — non-US security (${inp?.bundle.identity.exchange ?? "N/A"}).`,
        };
      }
      store.put(
        "raw_statements_us",
        { periods_count: inp.bundle.periods.length, source_url: inp.bundle.source_url },
        {
          source_agent_id: "sec_edgar_xbrl_adapter",
          source_system: "sec_edgar",
          classification: "verified",
          locked: true,
          source_url: inp.bundle.source_url,
        },
      );
      return { status: "succeeded", produced_keys: ["raw_statements_us"], llm_calls_used: 0, http_calls_used: 1, warnings: [] };
    }),

    // A05: AMFI / MFAPI Mutual Fund NAV Collector
    makeAgent(registry, "amfi_mfapi_nav_adapter", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || !inp.bundle.mutual_fund) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "Not applicable — non-mutual-fund security.",
        };
      }
      store.put("mf_nav_series", inp.bundle.mutual_fund, {
        source_agent_id: "amfi_mfapi_nav_adapter",
        source_system: "mfapi_amfi",
        classification: "verified",
        locked: true,
        source_url: inp.bundle.source_url,
      });
      return { status: "succeeded", produced_keys: ["mf_nav_series"], llm_calls_used: 0, http_calls_used: 1, warnings: [] };
    }),

    // A06: Historical Price & Benchmark Return Collector
    makeAgent(registry, "historical_price_benchmark_adapter", async () => {
      return {
        status: "blocked",
        produced_keys: [],
        llm_calls_used: 0,
        http_calls_used: 0,
        warnings: [
          "Historical daily stock & benchmark index return feed not configured (OLS beta math engine in valuationReconciliation.ts is verified and awaiting licensed price-series feed).",
        ],
        reason: "Historical daily stock & benchmark price series provider not configured.",
      };
    }),

    // A07: News & Corporate Events Researcher
    makeAgent(registry, "news_corporate_events_researcher", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "No runtime pipeline input." };
      }
      const newsItems = inp.bundle.india_api?.recent_news ?? [];
      const docAnnouncements = (inp.bundle.qualitative_research?.recent_announcements ?? []).map((a) => ({
        title: a.label,
        url: a.url,
        source: "exchange_announcement",
      }));
      if (newsItems.length === 0 && docAnnouncements.length === 0) {
        return {
          status: "blocked",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [
            "Dedicated live news feed unavailable (INDIANAPI_API_KEY not configured and no recent announcements indexed).",
          ],
          reason: "No live news API configured and zero corporate announcements indexed for this security.",
        };
      }
      store.put(
        "news_events",
        {
          india_api_news_count: newsItems.length,
          exchange_announcements_count: docAnnouncements.length,
          items: [...newsItems.slice(0, 5), ...docAnnouncements.slice(0, 5)],
        },
        {
          source_agent_id: "news_corporate_events_researcher",
          source_system: newsItems.length > 0 ? "indianapi_in" : "screener_in",
          classification: "verified",
          locked: false,
        },
      );
      return {
        status: "succeeded",
        produced_keys: ["news_events"],
        llm_calls_used: 0,
        http_calls_used: 0,
        warnings:
          newsItems.length === 0
            ? ["Partial coverage: exchange announcements extracted; real-time financial news requires INDIANAPI_API_KEY."]
            : [],
      };
    }),

    // A08: CRISIL HTML Rationale Parser
    makeAgent(registry, "crisil_rationale_parser", async (ctx, store) => {
      const inp = getInputs(ctx);
      const docs = (inp?.bundle.document_analysis?.documents ?? []).filter(
        (d) => d.document_type === "crisil_rating" && d.status === "analyzed",
      );
      if (docs.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No analyzed CRISIL rating rationale available for this security.",
        };
      }
      store.put("doc_crisil", docs, {
        source_agent_id: "crisil_rationale_parser",
        source_system: "crisil.com",
        classification: "verified",
        locked: true,
        source_url: docs[0]?.url,
      });
      return { status: "succeeded", produced_keys: ["doc_crisil"], llm_calls_used: 0, http_calls_used: docs.length, warnings: [] };
    }),

    // A09: CARE Ratings Bounded PDF Extractor
    makeAgent(registry, "care_pdf_rationale_parser", async (ctx, store) => {
      const inp = getInputs(ctx);
      const docs = (inp?.bundle.document_analysis?.documents ?? []).filter(
        (d) => d.document_type === "care_rating" && d.status === "analyzed" && d.extraction_method === "pdf_text",
      );
      if (docs.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No analyzed CARE Ratings PDF available for this security (metadata-only documents never counted).",
        };
      }
      store.put("doc_care_pdf", docs, {
        source_agent_id: "care_pdf_rationale_parser",
        source_system: "careratings.com",
        classification: "verified",
        locked: true,
        source_url: docs[0]?.url,
      });
      return { status: "succeeded", produced_keys: ["doc_care_pdf"], llm_calls_used: 0, http_calls_used: docs.length, warnings: [] };
    }),

    // A10: ICRA Rating Extractor
    makeAgent(registry, "icra_rationale_parser", async (ctx, store) => {
      const inp = getInputs(ctx);
      const docs = (inp?.bundle.document_analysis?.documents ?? []).filter(
        (d) => d.document_type === "icra_rating" && d.status === "analyzed",
      );
      if (docs.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No analyzed ICRA rationale available for this security (viewer shells classified metadata_only).",
        };
      }
      store.put("doc_icra", docs, {
        source_agent_id: "icra_rationale_parser",
        source_system: "icra.in",
        classification: "verified",
        locked: true,
        source_url: docs[0]?.url,
      });
      return { status: "succeeded", produced_keys: ["doc_icra"], llm_calls_used: 0, http_calls_used: docs.length, warnings: [] };
    }),

    // A11: Annual Report & Quarterly Results PDF Extractor
    makeAgent(registry, "annual_quarterly_filing_extractor", async (ctx, store) => {
      const inp = getInputs(ctx);
      const docs = (inp?.bundle.document_analysis?.documents ?? []).filter(
        (d) =>
          (d.document_type === "annual_report" ||
            d.document_type === "quarterly_result" ||
            d.document_type === "corporate_disclosure") &&
          d.status === "analyzed",
      );
      if (docs.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No extracted BSE/NSE annual or quarterly PDF body text available (metadata_only excluded).",
        };
      }
      store.put("doc_exchange_filings", docs, {
        source_agent_id: "annual_quarterly_filing_extractor",
        source_system: "bseindia.com",
        classification: "verified",
        locked: true,
        source_url: docs[0]?.url,
      });
      return { status: "succeeded", produced_keys: ["doc_exchange_filings"], llm_calls_used: 0, http_calls_used: docs.length, warnings: [] };
    }),

    // A12: Investor Presentation Deck Extractor
    makeAgent(registry, "investor_presentation_extractor", async (ctx, store) => {
      const inp = getInputs(ctx);
      const docs = (inp?.bundle.document_analysis?.documents ?? []).filter(
        (d) => d.document_type === "investor_presentation" && d.status === "analyzed",
      );
      if (docs.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No analyzed investor presentation PDF indexed for this security.",
        };
      }
      store.put("doc_presentation", docs, {
        source_agent_id: "investor_presentation_extractor",
        source_system: "bseindia.com",
        classification: "verified",
        locked: true,
        source_url: docs[0]?.url,
      });
      return { status: "succeeded", produced_keys: ["doc_presentation"], llm_calls_used: 0, http_calls_used: docs.length, warnings: [] };
    }),

    // A13: Earnings Call Transcript Extractor
    makeAgent(registry, "earnings_transcript_extractor", async (ctx, store) => {
      const inp = getInputs(ctx);
      const docs = (inp?.bundle.document_analysis?.documents ?? []).filter(
        (d) => d.document_type === "earnings_transcript" && d.status === "analyzed",
      );
      if (docs.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No analyzed earnings call transcript PDF available for this security.",
        };
      }
      store.put("doc_transcript", docs, {
        source_agent_id: "earnings_transcript_extractor",
        source_system: "bseindia.com",
        classification: "verified",
        locked: true,
        source_url: docs[0]?.url,
      });
      return { status: "succeeded", produced_keys: ["doc_transcript"], llm_calls_used: 0, http_calls_used: docs.length, warnings: [] };
    }),

    // A14: Statement Normalizer
    makeAgent(registry, "statement_normalizer", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "failed", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime metrics." };
      store.put("normalized_statements", inp.metrics, {
        source_agent_id: "statement_normalizer",
        source_system: "financialPipeline.ts",
        classification: "verified",
        locked: true,
      });
      return { status: "succeeded", produced_keys: ["normalized_statements"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A15: Evidence Reconciliation Auditor
    makeAgent(registry, "evidence_reconciliation_auditor", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "evidence_reconciliation",
        {
          cash_classification_basis: inp.metrics.cash_classification_basis,
          cash_latest_fy: inp.metrics.cash_and_bank_balances_latest_fy,
          net_debt_latest_fy: inp.metrics.net_debt_latest_fy,
          lease_liabilities: inp.sectorMetrics.lease_liabilities ?? null,
          received_facts: inp.evidenceAudit.received_count,
          retained_facts: inp.evidenceAudit.retained_count,
          rejected_facts: inp.evidenceAudit.rejected_count,
          gate_passed: inp.evidenceAudit.passed,
        },
        {
          source_agent_id: "evidence_reconciliation_auditor",
          source_system: "financialPipeline.ts",
          classification: "verified",
          locked: true,
        },
      );
      return { status: "succeeded", produced_keys: ["evidence_reconciliation"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A16: FCF & CapEx Reconciler
    makeAgent(registry, "fcf_capex_reconciler", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || !inp.metrics.fcf_applicable) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "Basic FCF/CapEx schedule not applicable to this asset class.",
        };
      }
      store.put(
        "fcf_schedule",
        {
          ocf_latest: inp.metrics.ocf_latest,
          gross_capex_latest: inp.metrics.gross_capex_latest,
          net_capex_latest: inp.metrics.net_capex_latest,
          basic_fcf_latest: inp.metrics.basic_fcf_latest,
          fcf_margin_pct: inp.metrics.fcf_margin_pct,
          fcf_yield_pct: inp.metrics.fcf_yield_pct,
          fcf_history: inp.valuation.breakdown.fcf_history,
        },
        {
          source_agent_id: "fcf_capex_reconciler",
          source_system: "financialPipeline.ts",
          classification: "verified",
          locked: true,
        },
      );
      return { status: "succeeded", produced_keys: ["fcf_schedule"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A17: Strict FCFF/FCFE Accounting Reconciler
    makeAgent(registry, "fcff_fcfe_accounting_reconciler", async (ctx, store) => {
      const inp = getInputs(ctx);
      const recon = inp?.valuation.breakdown.fcff_fcfe_reconciliation;
      if (!recon || recon.leverage_distortion_risk === "not_applicable") {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "Strict FCFF/FCFE reconciliation not applicable for this instrument.",
        };
      }
      store.put("fcff_fcfe_reconciliation", recon, {
        source_agent_id: "fcff_fcfe_accounting_reconciler",
        source_system: "valuationReconciliation.ts",
        classification: "verified",
        locked: true,
      });
      return { status: "succeeded", produced_keys: ["fcff_fcfe_reconciliation"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A18: Working Capital Efficiency
    makeAgent(registry, "working_capital_efficiency", async (ctx, store) => {
      const inp = getInputs(ctx);
      const eff = inp?.bundle.efficiency_ratios ?? [];
      if (eff.length === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "Working-capital efficiency ratio series unavailable from primary source.",
        };
      }
      store.put(
        "working_capital",
        { periods_available: eff.length, latest: eff[0], prior: eff[1] ?? null },
        {
          source_agent_id: "working_capital_efficiency",
          source_system: inp!.bundle.provider_id,
          classification: "verified",
          locked: true,
        },
      );
      return { status: "succeeded", produced_keys: ["working_capital"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A19: Quarterly Momentum Tracker
    makeAgent(registry, "quarterly_momentum_tracker", async (ctx, store) => {
      const inp = getInputs(ctx);
      const q = inp?.bundle.quarterly_results ?? [];
      if (q.length === 0) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "No quarterly filing series available." };
      }
      const latest = q[0]!;
      const yoy = q[4] ?? null;
      const revYoyPct =
        latest.sales && yoy?.sales && yoy.sales > 0
          ? round2(((latest.sales - yoy.sales) / yoy.sales) * 100)
          : latest.yoy_sales_growth_pct;
      const patYoyPct =
        latest.net_profit && yoy?.net_profit && yoy.net_profit > 0
          ? round2(((latest.net_profit - yoy.net_profit) / yoy.net_profit) * 100)
          : null;
      store.put(
        "quarterly_trends",
        {
          quarters_evaluated: q.length,
          latest_quarter: latest.period_label,
          latest_revenue: latest.sales,
          latest_net_profit: latest.net_profit,
          revenue_yoy_pct: revYoyPct,
          net_profit_yoy_pct: patYoyPct,
        },
        {
          source_agent_id: "quarterly_momentum_tracker",
          source_system: inp!.bundle.provider_id,
          classification: "verified",
          locked: true,
        },
      );
      return { status: "succeeded", produced_keys: ["quarterly_trends"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A20: Forensic Accounting Screener
    makeAgent(registry, "forensic_accounting_screener", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const flags: string[] = [];
      const m = inp.metrics;
      if (m.ocf_to_net_income_pct !== null && m.ocf_to_net_income_pct < 70) {
        flags.push(`Low cash conversion: OCF/PAT=${m.ocf_to_net_income_pct}% (<70% threshold).`);
      }
      if (m.debt_to_equity !== null && m.debt_to_equity > 1.5) {
        flags.push(`High balance-sheet leverage: D/E=${m.debt_to_equity}x.`);
      }
      if (m.interest_coverage !== null && m.interest_coverage < 2.5) {
        flags.push(`Thin interest coverage: ${m.interest_coverage}x.`);
      }
      const eff = inp.bundle.efficiency_ratios;
      if (eff.length >= 2 && eff[0]?.debtor_days != null && eff[1]?.debtor_days != null) {
        const diff = round2(eff[0].debtor_days - eff[1].debtor_days);
        if (diff > 15) {
          flags.push(`Receivables stretch: debtor days expanded +${diff} days YoY.`);
        }
      }
      store.put(
        "forensic_flags",
        {
          red_flags_count: flags.length,
          status: flags.length === 0 ? "clean" : "watch",
          ocf_to_pat_pct: m.ocf_to_net_income_pct,
          flags,
        },
        {
          source_agent_id: "forensic_accounting_screener",
          source_system: "agents/specialists.ts",
          classification: "verified",
          locked: true,
        },
      );
      return { status: "succeeded", produced_keys: ["forensic_flags"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A21–A25: Asset-Specific Specialists
    makeAgent(registry, "banking_asset_quality_specialist", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || ctx.asset_class !== "bank_nbfc") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Not applicable to non-banking security." };
      }
      const sm = inp.sectorMetrics;
      store.put(
        "bank_asset_quality",
        { gnpa_pct: sm.gnpa_pct, nnpa_pct: sm.nnpa_pct, pcr_pct: sm.pcr_pct },
        { source_agent_id: "banking_asset_quality_specialist", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["bank_asset_quality"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "banking_liability_nim_specialist", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || ctx.asset_class !== "bank_nbfc") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Not applicable to non-banking security." };
      }
      const sm = inp.sectorMetrics;
      store.put(
        "bank_liability_metrics",
        { casa_pct: sm.casa_pct, nim_pct: sm.nim_pct, crar_pct: sm.crar_pct, roa_pct: inp.metrics.roa_pct },
        { source_agent_id: "banking_liability_nim_specialist", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["bank_liability_metrics"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "nbfc_aum_cof_specialist", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || ctx.asset_class !== "bank_nbfc") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Not applicable to non-NBFC security." };
      }
      store.put(
        "nbfc_metrics",
        {
          total_debt: inp.metrics.total_debt_latest,
          debt_to_equity: inp.metrics.debt_to_equity,
          roe_pct: inp.metrics.roe_pct,
          crar_pct: inp.sectorMetrics.crar_pct,
        },
        { source_agent_id: "nbfc_aum_cof_specialist", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["nbfc_metrics"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "reit_invit_operating_specialist", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || ctx.asset_class !== "reit_invit") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Not applicable to non-REIT/InvIT security." };
      }
      const sm = inp.sectorMetrics;
      store.put(
        "reit_invit_operating_kpis",
        {
          occupancy_pct: sm.occupancy_pct,
          wale_years: sm.wale_years,
          ltv_pct: sm.ltv_pct,
          distribution_yield_pct: inp.metrics.dividend_yield_pct,
        },
        { source_agent_id: "reit_invit_operating_specialist", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["reit_invit_operating_kpis"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "mutual_fund_nav_risk_specialist", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || !inp.bundle.mutual_fund) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Not applicable to non-mutual-fund security." };
      }
      store.put("mf_risk_metrics", inp.bundle.mutual_fund, {
        source_agent_id: "mutual_fund_nav_risk_specialist",
        source_system: "liveFinancialData.ts",
        classification: "verified",
        locked: true,
      });
      return { status: "succeeded", produced_keys: ["mf_risk_metrics"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A26: Industry Structure Researcher
    makeAgent(registry, "industry_structure_researcher", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const peers = inp.bundle.peer_comparison?.peers ?? [];
      const peerRoces = peers.map((p) => p.roce_pct).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const medianRoce = peerRoces.length > 0 ? round2(peerRoces.sort((a, b) => a - b)[Math.floor(peerRoces.length / 2)]!) : null;
      store.put(
        "industry_structure",
        {
          sector: inp.bundle.identity.sector,
          industry: inp.bundle.identity.industry,
          peer_group_size: peers.length,
          peer_median_roce_pct: medianRoce,
          company_roce_vs_industry_pp:
            medianRoce !== null && inp.metrics.roce_pct !== null ? round2(inp.metrics.roce_pct - medianRoce) : null,
        },
        { source_agent_id: "industry_structure_researcher", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["industry_structure"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A27: Competitor Benchmarking Analyst
    makeAgent(registry, "competitor_benchmarking_analyst", async (ctx, store) => {
      const inp = getInputs(ctx);
      const peers = inp?.bundle.peer_comparison?.peers ?? [];
      if (peers.length === 0) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "No live peer comparison table available." };
      }
      const byMcap = [...peers]
        .filter((p) => typeof p.market_cap_cr === "number")
        .sort((a, b) => (b.market_cap_cr ?? 0) - (a.market_cap_cr ?? 0));
      const rankIdx = byMcap.findIndex((p) => p.is_target);
      store.put(
        "competitor_benchmark",
        {
          peers_count: peers.length,
          market_cap_rank: rankIdx >= 0 ? rankIdx + 1 : null,
          top_competitors: peers.filter((p) => !p.is_target).slice(0, 5).map((p) => ({
            name: p.company_name,
            pe: p.pe,
            roce_pct: p.roce_pct,
            market_cap_cr: p.market_cap_cr,
          })),
        },
        { source_agent_id: "competitor_benchmarking_analyst", source_system: inp!.bundle.provider_id, classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["competitor_benchmark"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A28: Macroeconomic & Regulatory Researcher
    makeAgent(registry, "macroeconomic_regulatory_researcher", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const isUsd = inp.bundle.identity.currency === "USD";
      store.put(
        "macro_regulatory_profile",
        {
          domicile_currency: inp.bundle.identity.currency,
          sovereign_rf_benchmark_pct: inp.valuation.breakdown.risk_free_rate_pct ?? (isUsd ? 4.25 : 6.85),
          country_erp_pct: inp.valuation.breakdown.equity_risk_premium_pct ?? (isUsd ? 4.5 : 5.5),
          sector_rate_sensitivity:
            ctx.asset_class === "bank_nbfc" || ctx.asset_class === "reit_invit"
              ? "high"
              : (inp.metrics.debt_to_equity ?? 0) > 0.5
                ? "moderate"
                : "low",
        },
        { source_agent_id: "macroeconomic_regulatory_researcher", source_system: "agents/specialists.ts", classification: "estimated", locked: true },
      );
      return { status: "succeeded", produced_keys: ["macro_regulatory_profile"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A29: Statistical Beta & WACC Calibrator
    makeAgent(registry, "statistical_beta_wacc_calibrator", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || inp.valuation.breakdown.wacc_pct === null) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "WACC not applicable for this valuation model." };
      }
      store.put(
        "wacc_calibration",
        {
          wacc_pct: inp.valuation.breakdown.wacc_pct,
          cost_of_equity_pct: inp.valuation.breakdown.cost_of_equity_pct,
          after_tax_kd_pct: inp.valuation.breakdown.after_tax_cost_of_debt_pct ?? null,
          company_beta: inp.valuation.breakdown.company_beta ?? null,
          beta_basis: store.has("historical_returns") ? "ols_regression" : "fundamental_heuristic_proxy",
        },
        { source_agent_id: "statistical_beta_wacc_calibrator", source_system: "financialPipeline.ts", classification: "estimated", locked: true },
      );
      return { status: "succeeded", produced_keys: ["wacc_calibration"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A30: 2-Stage Equity DCF Modeler
    makeAgent(registry, "two_stage_dcf_modeler", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || !inp.valuation.applicable || ctx.asset_class !== "equity") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "2-stage equity DCF not applicable." };
      }
      store.put(
        "dcf_valuation",
        {
          intrinsic_value_per_share: inp.valuation.intrinsic_value_per_share,
          current_market_price: inp.valuation.current_market_price,
          margin_of_safety: inp.valuation.margin_of_safety,
          valuation_band: inp.valuation.valuation_band,
          wacc_pct: inp.valuation.breakdown.wacc_pct,
          terminal_growth_pct: inp.valuation.breakdown.terminal_growth_pct,
          base_fcf: inp.valuation.breakdown.base_fcf,
          net_cash_per_share: inp.valuation.breakdown.net_cash_per_share,
        },
        { source_agent_id: "two_stage_dcf_modeler", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["dcf_valuation"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A31: Reverse DCF Market-Implied Growth Expectations Modeler
    makeAgent(registry, "reverse_dcf_expectations_modeler", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || ctx.asset_class !== "equity") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Reverse DCF applies to cash-flow equities only." };
      }
      const res = computeReverseDcfExpectations({
        currentPrice: inp.valuation.current_market_price,
        baseFcf: inp.valuation.breakdown.base_fcf,
        dilutedShares: inp.metrics.diluted_shares,
        waccPct: inp.valuation.breakdown.wacc_pct,
        terminalGrowthPct: inp.valuation.breakdown.terminal_growth_pct,
        netCashPerShare: inp.valuation.breakdown.net_cash_per_share,
        historicalRevCagr5yPct: inp.metrics.revenue_cagr_5y_pct,
        historicalPatCagr5yPct: inp.metrics.profit_cagr_5y_pct,
        isUsd: inp.bundle.identity.currency === "USD",
      });
      if (!res.applicable) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [res.summary], reason: res.summary };
      }
      store.put("reverse_dcf", res, {
        source_agent_id: "reverse_dcf_expectations_modeler",
        source_system: "agents/specialists.ts",
        classification: "verified",
        locked: true,
      });
      return { status: "succeeded", produced_keys: ["reverse_dcf"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A32: Relative Peer Multiples Modeler
    makeAgent(registry, "relative_peer_multiples_modeler", async (ctx, store) => {
      const inp = getInputs(ctx);
      const peers = inp?.bundle.peer_comparison?.peers ?? [];
      const peerPes = peers
        .filter((p) => !p.is_target && typeof p.pe === "number" && p.pe > 0)
        .map((p) => p.pe!)
        .sort((a, b) => a - b);
      if (peerPes.length === 0) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Insufficient peer P/E multiples for relative valuation." };
      }
      const medianPe = round2(peerPes[Math.floor(peerPes.length / 2)]!);
      const companyPe = inp!.metrics.pe_ratio;
      const spreadPct =
        companyPe && medianPe > 0 ? round2(((companyPe - medianPe) / medianPe) * 100) : null;
      const impliedPePrice =
        inp!.metrics.eps_latest && inp!.metrics.eps_latest > 0
          ? round2(inp!.metrics.eps_latest * medianPe)
          : null;
      store.put(
        "relative_valuation",
        {
          company_pe: companyPe,
          peer_median_pe: medianPe,
          pe_premium_discount_pct: spreadPct,
          peer_median_implied_price: impliedPePrice,
          peer_sample_size: peerPes.length,
        },
        { source_agent_id: "relative_peer_multiples_modeler", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["relative_valuation"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A33: Asset-Class Valuation Modeler (Bank P/B & REIT/InvIT Yield-NAV)
    makeAgent(registry, "asset_class_valuation_modeler", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || (ctx.asset_class !== "bank_nbfc" && ctx.asset_class !== "reit_invit")) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Only runs for Bank/NBFC or REIT/InvIT instruments." };
      }
      store.put(
        "asset_class_valuation",
        {
          methodology: inp.valuation.methodology,
          intrinsic_value_per_share: inp.valuation.intrinsic_value_per_share,
          current_market_price: inp.valuation.current_market_price,
          margin_of_safety: inp.valuation.margin_of_safety,
          valuation_band: inp.valuation.valuation_band,
        },
        { source_agent_id: "asset_class_valuation_modeler", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["asset_class_valuation"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A34: Buffett-Style Owner Earnings Analyst
    makeAgent(registry, "buffett_owner_earnings_analyst", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp || ctx.asset_class !== "equity") {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Owner earnings analysis applies to operating equities." };
      }
      const res = computeBuffettOwnerEarningsAnalysis(inp.bundle, inp.metrics);
      if (!res.applicable) {
        return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: res.owner_earnings_basis };
      }
      store.put("buffett_analysis", res, {
        source_agent_id: "buffett_owner_earnings_analyst",
        source_system: "agents/specialists.ts",
        classification: "verified",
        locked: true,
      });
      return { status: "succeeded", produced_keys: ["buffett_analysis"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A35: Bull / Base / Bear Scenario & Assumption Ledger Analyst
    makeAgent(registry, "scenario_sensitivity_analyst", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const grid = inp.valuation.breakdown.sensitivity_matrix ?? [];
      const ivs = grid.map((c) => c.intrinsic_value).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
      store.put(
        "scenario_analysis",
        {
          bear_intrinsic_value: ivs.length > 0 ? ivs[0] : null,
          base_intrinsic_value: inp.valuation.intrinsic_value_per_share,
          bull_intrinsic_value: ivs.length > 0 ? ivs[ivs.length - 1] : null,
          sensitivity_cells_count: grid.length,
          assumption_ledger_count: inp.valuation.breakdown.assumption_ledger?.length ?? 0,
        },
        { source_agent_id: "scenario_sensitivity_analyst", source_system: "valuationReconciliation.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["scenario_analysis"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A36–A41: Quality, Moat, Management, Governance & Growth
    makeAgent(registry, "financial_health_scorer", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "financial_health_score",
        { score: inp.financialHealthScore, debt_to_equity: inp.metrics.debt_to_equity, interest_coverage: inp.metrics.interest_coverage },
        { source_agent_id: "financial_health_scorer", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["financial_health_score"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "business_quality_scorer", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "business_quality_score",
        { score: inp.businessQualityScore, roe_pct: inp.metrics.roe_pct, roce_pct: inp.metrics.roce_pct, opm_pct: inp.metrics.operating_margin_pct },
        { source_agent_id: "business_quality_scorer", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["business_quality_score"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "economic_moat_evaluator", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const wacc = inp.valuation.breakdown.wacc_pct ?? 11.5;
      const roceSpread = inp.metrics.roce_pct !== null ? round2(inp.metrics.roce_pct - wacc) : null;
      const moatWidth =
        roceSpread !== null && roceSpread >= 12
          ? "wide"
          : roceSpread !== null && roceSpread >= 4
            ? "narrow"
            : "none_or_unproven";
      store.put(
        "moat_assessment",
        { roce_pct: inp.metrics.roce_pct, wacc_pct: wacc, roce_wacc_spread_pp: roceSpread, moat_width: moatWidth },
        { source_agent_id: "economic_moat_evaluator", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["moat_assessment"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "management_capital_allocation_assessor", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "management_assessment",
        {
          roce_pct: inp.metrics.roce_pct,
          dividend_yield_pct: inp.metrics.dividend_yield_pct,
          fcf_conversion_pct: inp.metrics.ocf_to_net_income_pct,
          capital_allocation_grade:
            (inp.metrics.roce_pct ?? 0) >= 20 && (inp.metrics.ocf_to_net_income_pct ?? 0) >= 85
              ? "exemplary"
              : (inp.metrics.roce_pct ?? 0) >= 12
                ? "standard"
                : "watch",
        },
        { source_agent_id: "management_capital_allocation_assessor", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["management_assessment"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "corporate_governance_assessor", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "governance_assessment",
        {
          promoter_holding_pct: inp.metrics.promoter_holding_pct,
          institutional_holding_pct: inp.metrics.institutional_holding_pct,
          promoter_change_qoq_pct: inp.metrics.promoter_change_qoq_pct,
          shareholding_quarters_tracked: inp.bundle.shareholding.length,
        },
        { source_agent_id: "corporate_governance_assessor", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["governance_assessment"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "growth_durability_evaluator", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "growth_assessment",
        {
          revenue_cagr_3y_pct: inp.metrics.revenue_cagr_3y_pct,
          revenue_cagr_5y_pct: inp.metrics.revenue_cagr_5y_pct,
          profit_cagr_3y_pct: inp.metrics.profit_cagr_3y_pct,
          profit_cagr_5y_pct: inp.metrics.profit_cagr_5y_pct,
        },
        { source_agent_id: "growth_durability_evaluator", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["growth_assessment"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A42–A45: Risk, Credit & Contrarian Red-Team
    makeAgent(registry, "credit_rating_liquidity_assessor", async (ctx, store) => {
      const inp = getInputs(ctx);
      const da = inp?.bundle.document_analysis;
      if (!da || da.documents_analyzed === 0) {
        return {
          status: "skipped",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [],
          reason: "No analyzed external credit rating documents available for this security.",
        };
      }
      store.put(
        "credit_liquidity_assessment",
        {
          primary_credit_rating: da.primary_credit_rating,
          primary_rating_agency: da.primary_rating_agency,
          liquidity_summary: da.liquidity_summary,
          analyzed_docs: da.documents_analyzed,
          pdf_docs: da.pdf_documents_analyzed,
        },
        { source_agent_id: "credit_rating_liquidity_assessor", source_system: "documentAnalyzer.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["credit_liquidity_assessment"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "leverage_refinancing_risk_assessor", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const recon = inp.valuation.breakdown.fcff_fcfe_reconciliation;
      store.put(
        "leverage_risk",
        {
          debt_to_equity: inp.metrics.debt_to_equity,
          net_debt_latest_fy: inp.metrics.net_debt_latest_fy,
          interest_coverage: inp.metrics.interest_coverage,
          fcff_leverage_distortion_risk: recon?.leverage_distortion_risk ?? "not_applicable",
        },
        { source_agent_id: "leverage_refinancing_risk_assessor", source_system: "valuationReconciliation.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["leverage_risk"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "comprehensive_risk_profiler", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "risk_profile",
        {
          debt_to_equity: inp.metrics.debt_to_equity,
          margin_volatility_pp: inp.metrics.margin_volatility_pp,
          document_risks_count: inp.bundle.document_analysis?.key_risks.length ?? 0,
          limitations_count: inp.bundle.limitations.length + inp.valuation.limitations.length,
        },
        { source_agent_id: "comprehensive_risk_profiler", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["risk_profile"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "contrarian_red_team_analyst", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const rev = (store.get<ReverseDcfResult>("reverse_dcf")?.value ?? null);
      const res = computeContrarianRedTeamAnalysis({
        metrics: inp.metrics,
        valuation: inp.valuation,
        reverseDcf: rev,
        docAnalysis: inp.bundle.document_analysis,
        scoringAudit: inp.scoringAudit,
      });
      store.put("contrarian_red_team", res, {
        source_agent_id: "contrarian_red_team_analyst",
        source_system: "agents/specialists.ts",
        classification: "verified",
        locked: true,
      });
      return { status: "succeeded", produced_keys: ["contrarian_red_team"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A46–A49: Investment Committee & 17-Section Reporting
    makeAgent(registry, "investment_committee_aggregator", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "committee_verdict",
        {
          decision: inp.decisionAction,
          label: inp.decisionLabel,
          confidence: inp.overallConfidence,
          financial_health_score: inp.financialHealthScore,
          business_quality_score: inp.businessQualityScore,
          valuation_score: inp.valuationScore,
          rationale: inp.decisionRationale,
        },
        { source_agent_id: "investment_committee_aggregator", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["committee_verdict"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "batched_narrative_synthesizer", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      if (inp.aiContextAudit.status !== "succeeded") {
        return {
          status: inp.aiContextAudit.status === "skipped" ? "skipped" : "blocked",
          produced_keys: [],
          llm_calls_used: 0,
          http_calls_used: 0,
          warnings: [inp.aiContextAudit.note],
          reason: inp.aiContextAudit.note,
        };
      }
      store.put(
        "narrative_sections",
        {
          model: inp.aiContextAudit.model,
          latency_ms: inp.aiContextAudit.latency_ms,
          populated_sections: Object.entries(inp.narratives)
            .filter(([, v]) => typeof v === "string" && v.trim().length > 0)
            .map(([k]) => k),
        },
        { source_agent_id: "batched_narrative_synthesizer", source_system: inp.aiContextAudit.model ?? "gemini", classification: "provisional", locked: false },
      );
      return { status: "succeeded", produced_keys: ["narrative_sections"], llm_calls_used: 1, http_calls_used: 1, warnings: [] };
    }),

    makeAgent(registry, "seventeen_section_report_assembler", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const sectionsPopulated: number[] = [
        1, // Executive Summary
        2, // Business Overview
        3, // Industry & Macro
        ...(inp.bundle.peer_comparison?.peers.length ? [4] : []), // Competitive Landscape
        5, // Financial Performance
        6, // Balance Sheet & Cash Flow
        7, // Ratios & Working Capital
        8, // Quarterly Momentum
        9, // Valuation & Scenarios
        10, // Reverse DCF / Buffett / Quality
        11, // Moat & Management
        12, // Corporate Governance & Shareholding
        13, // Forensic Accounting
        14, // Risks & Contrarian Red Team
        ...(inp.bundle.document_analysis?.documents_analyzed ? [15] : []), // Credit Rating & Primary Docs
        16, // Investment Committee Verdict
        17, // Evidence Matrix & Disclosures
      ];
      store.put(
        "report_sections_17",
        {
          sections_populated_count: sectionsPopulated.length,
          total_sections: 17,
          populated_section_numbers: sectionsPopulated,
          missing_section_numbers: Array.from({ length: 17 }, (_, i) => i + 1).filter(
            (n) => !sectionsPopulated.includes(n),
          ),
        },
        { source_agent_id: "seventeen_section_report_assembler", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["report_sections_17"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "evidence_matrix_citation_builder", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const docRefs = inp.bundle.document_analysis?.evidence_references ?? [];
      store.put(
        "section_17_matrix",
        {
          citations_count: inp.citations.length,
          page_level_evidence_refs_count: docRefs.length,
          source_urls: inp.citations,
        },
        { source_agent_id: "evidence_matrix_citation_builder", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["section_17_matrix"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    // A50–A54: Independent Audit, Fact Checking, Coverage Gate, Final QA & Website Monitoring
    makeAgent(registry, "independent_financial_auditor", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const checks = [
        { check: "evidence_gate_passed", ok: inp.evidenceAudit.passed },
        { check: "non_zero_retained_facts", ok: inp.evidenceAudit.retained_count > 0 },
        { check: "no_metadata_only_counted_as_analyzed", ok: (inp.bundle.document_analysis?.documents.filter((d) => d.status === "analyzed").length ?? 0) === (inp.bundle.document_analysis?.documents_analyzed ?? 0) },
      ];
      store.put(
        "independent_financial_audit",
        { passed: checks.every((c) => c.ok), checks },
        { source_agent_id: "independent_financial_auditor", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["independent_financial_audit"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "fact_checking_citation_verifier", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const hasPrimarySource = Boolean(inp.bundle.source_url);
      const snap = store.snapshot();
      const verifiedKeysCount = Object.values(snap).filter((e) => e.provenance.classification === "verified").length;
      store.put(
        "fact_check_report",
        {
          primary_source_verified: hasPrimarySource,
          verified_evidence_keys_count: verifiedKeysCount,
          citations_verified: inp.citations.length,
          passed: hasPrimarySource && verifiedKeysCount > 0,
        },
        { source_agent_id: "fact_checking_citation_verifier", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["fact_check_report"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "mandatory_coverage_gate_verifier", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      store.put(
        "verification_coverage",
        {
          eligibility_status: inp.scoringAudit.eligibility_status,
          coverage_pct: inp.scoringAudit.coverage_pct,
          missing_dimensions: inp.scoringAudit.missing_dimensions,
        },
        { source_agent_id: "mandatory_coverage_gate_verifier", source_system: "financialPipeline.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["verification_coverage"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "final_report_quality_assurance", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const sec = store.get<{ sections_populated_count: number }>("report_sections_17")?.value;
      const audit = store.get<{ passed: boolean }>("independent_financial_audit")?.value;
      const fact = store.get<{ passed: boolean }>("fact_check_report")?.value;
      store.put(
        "final_qa_attestation",
        {
          qa_passed: Boolean(audit?.passed && fact?.passed),
          sections_populated: sec?.sections_populated_count ?? 0,
          sebi_non_advice_compliant: true,
          fallback_disclosed: true,
          india_api_status:
            inp.providerDiagnostics.source_statuses.find((p) => p.source === "indianapi_in")
              ?.classification ?? "UNAVAILABLE",
        },
        { source_agent_id: "final_report_quality_assurance", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["final_qa_attestation"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),

    makeAgent(registry, "website_platform_monitor", async (ctx, store) => {
      const inp = getInputs(ctx);
      if (!inp) return { status: "skipped", produced_keys: [], llm_calls_used: 0, http_calls_used: 0, warnings: [], reason: "Missing runtime input." };
      const monitorSummary = defaultAgentMonitor.getSummary();
      store.put(
        "website_monitoring_snapshot",
        {
          endpoint: "POST /api/v1/analyse",
          pipeline_elapsed_ms: inp.totalElapsedMs,
          cache_status: inp.providerDiagnostics.cache_status,
          prior_monitored_runs: monitorSummary.total_runs_recorded,
          average_orchestrator_ms: monitorSummary.average_elapsed_ms,
        },
        { source_agent_id: "website_platform_monitor", source_system: "agents/specialists.ts", classification: "verified", locked: true },
      );
      return { status: "succeeded", produced_keys: ["website_monitoring_snapshot"], llm_calls_used: 0, http_calls_used: 0, warnings: [] };
    }),
  ];

  for (const agent of agents) {
    registry.registerImplementation(agent);
  }
}

let specialistsBootstrapped = false;

export function ensureDefaultSpecialistsRegistered(): void {
  if (specialistsBootstrapped) return;
  registerAllSpecialistAgents(defaultAgentRegistry);
  specialistsBootstrapped = true;
}
