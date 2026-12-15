/** Editable research recipes. These are requests, not calculations or claims
 * that a particular backend tool is operational. Preserve existing APIs.
 */
export const RESEARCH_CATEGORIES = [
  "Companies", "Compare", "Valuation", "Screening", "Markets",
  "Funds & income", "Portfolio", "Documents", "Backtesting",
] as const;

export type ResearchCategory = (typeof RESEARCH_CATEGORIES)[number];
export type ResearchRecipe = {
  id: string;
  category: ResearchCategory;
  title: string;
  description: string;
  prompt: string;
};

export const RESEARCH_RECIPES: readonly ResearchRecipe[] = [
  { id: "owner", category: "Companies", title: "Business owner analysis",
    description: "Business model, segments, moat, growth and capital allocation.",
    prompt: "Research [company / ticker] using the complete DSP protocol. Explain segment economics, durable competitive advantages, industry drivers, five years of financial trends, cash conversion, capital allocation, governance, risks and valuation. Separate disclosed facts from interpretation." },
  { id: "earnings", category: "Companies", title: "Earnings quality",
    description: "Understand what really changed in the latest results.",
    prompt: "Review [company / ticker] across eight comparable quarters. Bridge volume, pricing, mix, currency and acquisitions; reconcile operating profit to PAT, exceptional items, margins, working capital, cash flow and management guidance. Identify thesis changes." },
  { id: "bank", category: "Companies", title: "Bank or NBFC research",
    description: "Asset quality, funding, profitability and capital.",
    prompt: "Research [bank / NBFC] using relevant sector metrics: NIM, loan growth, funding costs, deposits if applicable, GNPA, NNPA, credit cost, capital adequacy, ROA, ROE, book value and appropriate valuation. Do not use industrial-company cash flow valuation blindly." },
  { id: "compare", category: "Compare", title: "Compare businesses",
    description: "Like-for-like financial periods and independent scores.",
    prompt: "Compare [security A] and [security B] on matched periods, currency, units and accounting basis. Show business model, growth, financial strength, capital efficiency, cash conversion, valuation, risks and separately verified DSP scores. Explain non-comparable metrics." },
  { id: "dcf", category: "Valuation", title: "Intrinsic value",
    description: "Conservative valuation with scenarios and sensitivity.",
    prompt: "Estimate intrinsic value for [security] using the existing asset-appropriate valuation engine. Show verified inputs, forecasts, discount rate, terminal assumptions, bear/base/bull scenarios and sensitivity. Withhold value if critical inputs are unavailable." },
  { id: "screen", category: "Screening", title: "Quality and growth",
    description: "Translate criteria into a reproducible financial screen.",
    prompt: "Screen the supported Indian equity universe for five-year revenue CAGR above 15%, ROCE above 20%, positive free cash flow and debt-to-equity below 0.5. State universe coverage, periods, exclusions and missing data. Do not invent matching stocks." },
  { id: "technical", category: "Markets", title: "Price and trend research",
    description: "Price history, indicators and market context.",
    prompt: "Research price action for [security] with timestamped, adjusted market data. Where supported show moving averages, RSI, MACD, Bollinger Bands, volume, momentum and volatility. Separate technical observations from fundamental valuation. No trading instructions." },
  { id: "news", category: "Markets", title: "What changed?",
    description: "Recent material news and changes to fundamentals.",
    prompt: "Explain recent developments for [security]. Separate event date from publication date, verify material announcements, and assess implications for financial drivers, risk and valuation. Do not attribute price movements without evidence." },
  { id: "fund", category: "Funds & income", title: "Fund and ETF research",
    description: "NAV, benchmarks, cost and risk.",
    prompt: "Research [fund / ETF] using exact scheme, plan, option and ISIN. Show NAV date, total returns, benchmark, costs, tracking metrics, drawdown and available holdings; identify missing data and avoid comparing unmatched plans." },
  { id: "trust", category: "Funds & income", title: "REIT and InvIT analysis",
    description: "Distribution quality, asset life and debt.",
    prompt: "Research [REIT / InvIT] using distribution components, distributable cash flow, leverage, refinancing, asset quality, remaining asset life, NAV and appropriate cash flow valuation. Distinguish distributions from earnings." },
  { id: "bond", category: "Funds & income", title: "Fixed income research",
    description: "Cash flows, credit quality and interest-rate exposure.",
    prompt: "Research [bond ISIN] with verified coupon, maturity, cash flow schedule, price, credit terms, yield convention, duration and credit risk. Withhold yield if price or terms are missing." },
  { id: "portfolio", category: "Portfolio", title: "Portfolio diagnostics",
    description: "Exposure, overlap and risk, not personalized advice.",
    prompt: "Review my authorized portfolio data for concentration, sector exposure, overlapping holdings, liquidity and risk. Use only holdings available to this account and identify missing information. Provide descriptive research, not personalized trading advice." },
  { id: "filing", category: "Documents", title: "Read a filing",
    description: "Extract material disclosures with traceable evidence.",
    prompt: "Summarize available approved filings for [security]. Cite document, reporting period and page for important metrics. Separate verified evidence from unverified candidates. Identify changes, inconsistencies and missing disclosures." },
  { id: "backtest", category: "Backtesting", title: "Test an investment hypothesis",
    description: "Explicit rules, historical data and bias controls.",
    prompt: "Evaluate whether this strategy can be tested: [rules and universe]. Specify dates, point-in-time inputs, benchmark, rebalancing, costs, corporate actions, survivorship and look-ahead controls, and out-of-sample validation. Run only an available approved backtest tool; otherwise return a test plan, not simulated results." },
];

export function recipesFor(category: ResearchCategory): readonly ResearchRecipe[] {
  return RESEARCH_RECIPES.filter((recipe) => recipe.category === category);
}

export const DSP_EVIDENCE_GUARDRAIL_PREFIX = "DSP research requirements:";

const DSP_EVIDENCE_GUARDRAIL_TEXT =
  `${DSP_EVIDENCE_GUARDRAIL_PREFIX} use available authorized sources and existing calculation engines; identify security, period, currency, units and accounting basis; cite traceable evidence, distinguish verified facts from estimates, and explicitly report unavailable or conflicting inputs. Do not fabricate scores, market prices, valuations, screen results or backtests. Do not imply investment advice.`;

export function evidenceAwareQuestion(question: string): string {
  const text = question.trim();
  if (!text) return "";
  return `${text}\n\n${DSP_EVIDENCE_GUARDRAIL_TEXT}`;
}

/**
 * Append DSP evidence guardrails once on outbound submission while keeping
 * composer text concise and editable for the analyst.
 */
export function appendEvidenceGuardrails(question: string): string {
  const text = question.trim();
  if (!text) return "";
  if (text.includes(DSP_EVIDENCE_GUARDRAIL_PREFIX)) {
    return text;
  }
  return `${text}\n\n${DSP_EVIDENCE_GUARDRAIL_TEXT}`;
}
