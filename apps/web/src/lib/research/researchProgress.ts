/**
 * Honest, workflow-truthful research progress definitions for DSP AI Indicator.
 *
 * Rules:
 * - Never fabricate stage completion using client timers.
 * - Only mark a stage "completed" when client pre-flight or real backend payload
 *   confirms completion.
 * - Only display stages applicable to the requested security and workflow mode.
 */

export type ResearchWorkflowMode = "simple" | "detailed";

export type ResearchProgressStatus =
  | "running"
  | "completed"
  | "cancelled"
  | "error"
  | "timeout"
  | "partial";

export type ResearchStageStatus =
  | "pending"
  | "active"
  | "completed"
  | "error"
  | "skipped";

export interface ResearchProgressStage {
  id: string;
  label: string;
  detail?: string;
  status: ResearchStageStatus;
}

export type ResearchInstrumentClass =
  | "equity"
  | "bank_nbfc"
  | "reit_invit"
  | "mutual_fund"
  | "etf"
  | "fixed_income";

const FINANCIAL_SECTOR_PATTERN =
  /bank|nbfc|financ|insur|brok|asset management|housing finance|capital market/i;
const REIT_INVIT_PATTERN =
  /\b(?:reit|invit)\b|pginvit|mindspace|embassy|bioret|indigrid|real estate investment trust|infrastructure investment trust/i;
const ETF_PATTERN = /\betf\b|exchange traded fund|bees\b/i;
const MUTUAL_FUND_PATTERN =
  /\bmutual fund\b|\bdirect plan\b|\bregular plan\b|\bidcw\b|\bamfi\b|\bindex fund\b|\bnifty\s*50\b.*\bfund\b|\bmf:\d{6}\b|^\d{6}$|\bfund\b.*\b(?:scheme|nav)\b/i;
const FIXED_INCOME_PATTERN =
  /\bbond\b|\bncd\b|\bdebenture\b|\bg-?sec\b|\bt-?bill\b|\bfixed income\b|\bsovereign gold\b|\btreasury\b/i;

export function isFinancialServicesSector(sector?: string | null): boolean {
  if (!sector) return false;
  return FINANCIAL_SECTOR_PATTERN.test(sector);
}

export function classifyInstrumentClass(options: {
  instrumentClass?: ResearchInstrumentClass | null;
  symbol?: string | null;
  companyName?: string | null;
  sector?: string | null;
}): ResearchInstrumentClass {
  if (options.instrumentClass) return options.instrumentClass;
  const combined = [options.sector, options.companyName, options.symbol]
    .filter(Boolean)
    .join(" ");
  if (REIT_INVIT_PATTERN.test(combined)) return "reit_invit";
  if (ETF_PATTERN.test(combined)) return "etf";
  if (MUTUAL_FUND_PATTERN.test(combined)) return "mutual_fund";
  if (FIXED_INCOME_PATTERN.test(combined)) return "fixed_income";
  if (isFinancialServicesSector(options.sector) || FINANCIAL_SECTOR_PATTERN.test(combined)) {
    return "bank_nbfc";
  }
  return "equity";
}

function getInstrumentValuationSpec(instrumentClass: ResearchInstrumentClass): {
  calculationsDetail: string;
  valuationLabel: string;
  valuationPendingDetail: string;
} {
  switch (instrumentClass) {
    case "bank_nbfc":
      return {
        calculationsDetail:
          "NIM, ROA/ROE, asset quality (GNPA/NNPA), capital adequacy, and leverage computed.",
        valuationLabel: "Banking & NBFC valuation (P/B, ROE & excess return)",
        valuationPendingDetail:
          "Applies financial-sector methodology (no industrial DCF).",
      };
    case "reit_invit":
      return {
        calculationsDetail:
          "NDCF, occupancy, WALE, distribution yield, and leverage ratios computed.",
        valuationLabel: "REIT / InvIT valuation (NDCF, distribution yield & NAV)",
        valuationPendingDetail:
          "Applies cash-distribution and NAV methodology (no industrial DCF).",
      };
    case "mutual_fund":
      return {
        calculationsDetail:
          "NAV history, rolling returns, expense ratio, drawdowns, and portfolio overlap computed.",
        valuationLabel: "Mutual fund evaluation (NAV, rolling returns & alpha)",
        valuationPendingDetail:
          "Applies AMFI scheme & risk-adjusted return methodology.",
      };
    case "etf":
      return {
        calculationsDetail:
          "Tracking error, expense ratio, liquidity spread, and underlying index concentration computed.",
        valuationLabel: "ETF evaluation (tracking error, liquidity & expense ratio)",
        valuationPendingDetail:
          "Applies index-tracking & cost-efficiency methodology.",
      };
    case "fixed_income":
      return {
        calculationsDetail:
          "Yield to maturity (YTM), credit rating, interest coverage, duration, and maturity profile computed.",
        valuationLabel: "Fixed-income evaluation (YTM, credit quality & duration)",
        valuationPendingDetail:
          "Applies yield, credit spread & maturity-profile methodology.",
      };
    default:
      return {
        calculationsDetail:
          "Profitability, cash conversion, leverage, and growth computed.",
        valuationLabel: "Applicable intrinsic valuation (DCF & margin of safety)",
        valuationPendingDetail:
          "Applies intrinsic valuation if eligibility gates pass.",
      };
  }
}

/**
 * Lightweight stages for Simple Search (quick questions, document Q&A, Copilot).
 * While the single-response endpoint is in-flight, only "Question interpretation"
 * is truthfully marked completed client-side; server-side retrieval/verification/
 * preparation remain honestly in-progress or pending until the response arrives.
 */
export function buildSimpleSearchStages(options: {
  status: ResearchProgressStatus;
  hasDocument?: boolean;
  hasSymbol?: boolean;
  hasCitations?: boolean;
}): ResearchProgressStage[] {
  const { status, hasDocument = false, hasSymbol = false, hasCitations = false } =
    options;

  if (status === "completed") {
    return [
      {
        id: "interpret",
        label: "Question interpretation",
        detail: hasSymbol
          ? "Security context and query intent validated."
          : "Research question scope validated.",
        status: "completed",
      },
      {
        id: "retrieve",
        label: hasDocument ? "Document & data retrieval" : "Data retrieval",
        detail: hasDocument
          ? "Uploaded document parsed with research context."
          : "Grounded market and financial context retrieved.",
        status: "completed",
      },
      {
        id: "verify",
        label: "Source verification",
        detail: hasCitations
          ? "External source citations attached for inspection."
          : "Response checked against DSP evidence guardrails.",
        status: "completed",
      },
      {
        id: "prepare",
        label: "Answer preparation",
        detail: "Response formatted for review.",
        status: "completed",
      },
    ];
  }

  if (status === "partial") {
    return [
      {
        id: "interpret",
        label: "Question interpretation",
        status: "completed",
      },
      {
        id: "retrieve",
        label: hasDocument ? "Document & data retrieval" : "Data retrieval",
        detail: "Partial evidence returned; some requested fields were unavailable.",
        status: "completed",
      },
      {
        id: "verify",
        label: "Source verification",
        detail: "Missing or unverified inputs flagged honestly.",
        status: "error",
      },
      {
        id: "prepare",
        label: "Answer preparation",
        detail: "Partial response displayed with limitations.",
        status: "completed",
      },
    ];
  }

  if (status === "error" || status === "timeout" || status === "cancelled") {
    const endDetail =
      status === "cancelled"
        ? "Client stopped waiting before a response returned."
        : status === "timeout"
          ? "Request exceeded client wait threshold."
          : "Research service returned an error.";
    return [
      {
        id: "interpret",
        label: "Question interpretation",
        detail: "Request prepared and dispatched.",
        status: "completed",
      },
      {
        id: "retrieve",
        label: hasDocument ? "Document & data retrieval" : "Data retrieval",
        detail: endDetail,
        status: status === "cancelled" ? "skipped" : "error",
      },
      {
        id: "verify",
        label: "Source verification",
        status: "skipped",
      },
      {
        id: "prepare",
        label: "Answer preparation",
        status: "skipped",
      },
    ];
  }

  // Running (honest indeterminate state: backend returns a single JSON response)
  return [
    {
      id: "interpret",
      label: "Question interpretation",
      detail: hasSymbol
        ? "Request prepared with detected security context."
        : "Query prepared with DSP evidence guardrails.",
      status: "completed",
    },
    {
      id: "retrieve",
      label: hasDocument ? "Document & data retrieval" : "Data retrieval",
      detail: hasDocument
        ? "Awaiting document extraction and financial context from server…"
        : "Awaiting live search and financial context from server…",
      status: "active",
    },
    {
      id: "verify",
      label: "Source verification",
      detail: "Runs server-side before returning verified links.",
      status: "pending",
    },
    {
      id: "prepare",
      label: "Answer preparation",
      detail: "Awaiting final response payload.",
      status: "pending",
    },
  ];
}

/**
 * Security-aware stages for Detailed DSP AI Analysis (/api/v1/analyse).
 *
 * Truthfulness contract:
 * - FastAPI /api/v1/analyse returns a single authoritative JSON payload rather
 *   than streaming SSE stage events.
 * - Client-verified facts (canonical security lookup, independent market quote
 *   and financial statements queries when authenticated) may honestly show as
 *   completed when their own responses arrive; server-side DSP stages stay
 *   active/pending until /api/v1/analyse actually responds.
 */
export function buildDetailedDspStages(options: {
  status: ResearchProgressStatus;
  symbol?: string | null;
  companyName?: string | null;
  exchange?: string | null;
  sector?: string | null;
  instrumentClass?: ResearchInstrumentClass | null;
  marketQuoteLoaded?: boolean;
  statementsLoaded?: boolean;
  valuationEligible?: boolean | null;
}): ResearchProgressStage[] {
  const {
    status,
    symbol,
    companyName,
    exchange,
    sector,
    instrumentClass = null,
    marketQuoteLoaded = false,
    statementsLoaded = false,
    valuationEligible = null,
  } = options;

  const resolvedClass = classifyInstrumentClass({
    instrumentClass,
    symbol,
    companyName,
    sector,
  });
  const { calculationsDetail, valuationLabel, valuationPendingDetail } =
    getInstrumentValuationSpec(resolvedClass);

  const identityDetail = symbol
    ? `${companyName ? `${companyName} · ` : ""}${symbol}${exchange ? ` (${exchange})` : ""}`
    : "Resolving ticker and exchange listing.";

  if (status === "completed") {
    return [
      {
        id: "identity",
        label: "Canonical security identification",
        detail: identityDetail,
        status: "completed",
      },
      {
        id: "acquisition",
        label: "Financial data acquisition",
        detail: "Authoritative filing and market inputs loaded.",
        status: "completed",
      },
      {
        id: "verification",
        label: "Source verification & provenance",
        detail: "Provider provenance and freshness gates checked.",
        status: "completed",
      },
      {
        id: "calculations",
        label: "Deterministic DSP calculations",
        detail: calculationsDetail,
        status: "completed",
      },
      {
        id: "health_score",
        label: "Financial Health Score (out of 100)",
        detail: "Original DSP weights and thresholds applied.",
        status: "completed",
      },
      {
        id: "valuation",
        label: valuationLabel,
        detail:
          valuationEligible === false
            ? "Valuation eligibility gate flagged unavailable inputs honestly."
            : "Intrinsic valuation range evaluated.",
        status: valuationEligible === false ? "skipped" : "completed",
      },
      {
        id: "report",
        label: "Report construction",
        detail: "Investment committee verdict and evidence modules ready.",
        status: "completed",
      },
    ];
  }

  if (status === "partial") {
    return [
      {
        id: "identity",
        label: "Canonical security identification",
        detail: identityDetail,
        status: "completed",
      },
      {
        id: "acquisition",
        label: "Financial data acquisition",
        detail: "Partial data loaded; missing statements are not fabricated.",
        status: "completed",
      },
      {
        id: "verification",
        label: "Source verification & provenance",
        detail: "Some upstream fields were unavailable.",
        status: "error",
      },
      {
        id: "calculations",
        label: "Deterministic DSP calculations",
        detail: "Computed strictly on verified inputs.",
        status: "completed",
      },
      {
        id: "health_score",
        label: "Financial Health Score (out of 100)",
        status: "completed",
      },
      {
        id: "valuation",
        label: valuationLabel,
        detail: "Valuation limited by missing upstream inputs.",
        status: "skipped",
      },
      {
        id: "report",
        label: "Report construction",
        detail: "Partial evidence report rendered with explicit disclosures.",
        status: "completed",
      },
    ];
  }

  if (status === "error" || status === "timeout" || status === "cancelled") {
    const failureDetail =
      status === "cancelled"
        ? "Client stopped waiting; server-side analysis may still finish if already queued."
        : status === "timeout"
          ? "DSP analyse endpoint timed out before returning a complete report."
          : "DSP analyse endpoint returned an error.";
    return [
      {
        id: "identity",
        label: "Canonical security identification",
        detail: identityDetail,
        status: symbol ? "completed" : "error",
      },
      {
        id: "acquisition",
        label: "Financial data acquisition",
        detail: failureDetail,
        status: status === "cancelled" ? "skipped" : "error",
      },
      {
        id: "verification",
        label: "Source verification & provenance",
        status: "skipped",
      },
      {
        id: "calculations",
        label: "Deterministic DSP calculations",
        status: "skipped",
      },
      {
        id: "health_score",
        label: "Financial Health Score (out of 100)",
        status: "skipped",
      },
      {
        id: "valuation",
        label: valuationLabel,
        status: "skipped",
      },
      {
        id: "report",
        label: "Report construction",
        status: "skipped",
      },
    ];
  }

  // Running: only client-confirmed facts show completed; backend pipeline stays
  // truthfully active/pending because FastAPI /api/v1/analyse does not stream SSE events yet.
  const acquisitionParts: string[] = [];
  if (marketQuoteLoaded) acquisitionParts.push("live quote loaded");
  if (statementsLoaded) acquisitionParts.push("statement header loaded");

  return [
    {
      id: "identity",
      label: "Canonical security identification",
      detail: identityDetail,
      status: symbol ? "completed" : "active",
    },
    {
      id: "acquisition",
      label: "Financial data acquisition",
      detail:
        acquisitionParts.length > 0
          ? `Server pipeline running (${acquisitionParts.join(", ")})…`
          : "Running authoritative DSP pipeline via /api/v1/analyse…",
      status: "active",
    },
    {
      id: "verification",
      label: "Source verification & provenance",
      detail: "Executed server-side before scoring.",
      status: "pending",
    },
    {
      id: "calculations",
      label: "Deterministic DSP calculations",
      detail: "Executed server-side by the authoritative DSP engine.",
      status: "pending",
    },
    {
      id: "health_score",
      label: "Financial Health Score (out of 100)",
      detail: "Awaiting deterministic scoring output.",
      status: "pending",
    },
    {
      id: "valuation",
      label: valuationLabel,
      detail: valuationPendingDetail,
      status: "pending",
    },
    {
      id: "report",
      label: "Report construction",
      detail: "Awaiting verified DSP payload.",
      status: "pending",
    },
  ];
}
