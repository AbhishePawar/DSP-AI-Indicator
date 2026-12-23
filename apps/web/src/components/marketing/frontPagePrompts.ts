import type { ResearchModeId } from "@/lib/copilot/researchModes";

export type FrontPageCategoryId =
  | "stocks"
  | "compare"
  | "screeners"
  | "valuation"
  | "buffett"
  | "mutual_funds"
  | "portfolio";

export interface FrontPageCategory {
  id: FrontPageCategoryId;
  label: string;
}

export interface FrontPagePromptCard {
  id: string;
  category: FrontPageCategoryId;
  title: string;
  description: string;
  prompt: string;
  mode: ResearchModeId;
  symbol?: string;
  icon:
    | "file"
    | "trend"
    | "pie"
    | "activity"
    | "target"
    | "chart"
    | "compare"
    | "filter"
    | "shield"
    | "layers"
    | "briefcase";
}

export const FRONT_PAGE_CATEGORIES: FrontPageCategory[] = [
  { id: "stocks", label: "Stocks" },
  { id: "compare", label: "Compare" },
  { id: "screeners", label: "Screeners" },
  { id: "valuation", label: "Valuation" },
  { id: "buffett", label: "DSP Buffett" },
  { id: "mutual_funds", label: "Mutual Funds" },
  { id: "portfolio", label: "Portfolio" },
];

export const FRONT_PAGE_PROMPTS: FrontPagePromptCard[] = [
  // Stocks (matching user reference layout)
  {
    id: "stocks-reliance",
    category: "stocks",
    title: "Analyze Reliance Industries",
    description:
      "Analyze Reliance Industries across revenue growth, margins, balance sheet strength, and key catalysts",
    prompt:
      "Analyze Reliance Industries (RELIANCE) across revenue growth, operating margins, balance sheet strength, valuation, and key catalysts.",
    mode: "buffett",
    symbol: "RELIANCE",
    icon: "file",
  },
  {
    id: "stocks-high-roce",
    category: "stocks",
    title: "High Growth + High ROCE",
    description:
      "Find Indian companies with revenue CAGR >15%, ROCE >20%, low debt, and strong cash conversion",
    prompt:
      "Screen Indian listed companies with revenue CAGR >15%, ROCE >20%, low debt-to-equity, and consistent free cash flow generation.",
    mode: "quick",
    icon: "trend",
  },
  {
    id: "stocks-hdfc-valuation",
    category: "stocks",
    title: "Is HDFC Bank Undervalued?",
    description:
      "Analyze HDFC Bank using P/E, P/B, ROE, asset quality, NIM trends, and long-term valuation comfort",
    prompt:
      "Is HDFC Bank (HDFCBANK) undervalued? Evaluate P/E, P/B, ROE, asset quality, NIM trajectory, and margin of safety.",
    mode: "dcf",
    symbol: "HDFCBANK",
    icon: "pie",
  },
  {
    id: "stocks-tata-motors",
    category: "stocks",
    title: "Why Did Tata Motors Fall?",
    description:
      "Break down Tata Motors recent drawdown across JLR demand, EV margins, debt reduction, and valuation",
    prompt:
      "Break down Tata Motors (TATAMOTORS) recent performance across JLR demand, domestic EV margins, deleveraging progress, and key risks.",
    mode: "deep",
    symbol: "TATAMOTORS",
    icon: "activity",
  },
  {
    id: "stocks-tcs-earnings",
    category: "stocks",
    title: "TCS Earnings Quality",
    description:
      "Review TCS cash flow conversion, ROCE, deal pipeline durability, and dividend payout consistency",
    prompt:
      "Evaluate TCS earnings quality, FCF/PAT conversion, ROCE durability, deal pipeline visibility, and valuation multiples.",
    mode: "buffett",
    symbol: "TCS",
    icon: "target",
  },
  {
    id: "stocks-infy-outlook",
    category: "stocks",
    title: "Infosys Growth Outlook",
    description:
      "Examine Infosys guidance, large-deal TCV, AI services adoption, margins, and peer valuation gap",
    prompt:
      "Analyze Infosys (INFY) growth outlook, guidance, large-deal TCV, operating margin levers, and valuation versus IT peers.",
    mode: "buffett",
    symbol: "INFY",
    icon: "chart",
  },

  // Compare
  {
    id: "compare-tcs-infy",
    category: "compare",
    title: "TCS vs Infosys",
    description:
      "Head-to-head comparison of growth, EBIT margins, ROCE, deal wins, and relative valuation multiples",
    prompt:
      "Compare TCS vs Infosys (INFY) head-to-head on revenue growth, operating margins, ROCE, cash conversion, and P/E valuation.",
    mode: "compare",
    symbol: "TCS",
    icon: "compare",
  },
  {
    id: "compare-hdfc-icici",
    category: "compare",
    title: "HDFC Bank vs ICICI Bank",
    description:
      "Compare credit growth, CASA ratio, ROA, asset quality, and P/B valuation across India's top private banks",
    prompt:
      "Compare HDFC Bank (HDFCBANK) vs ICICI Bank (ICICIBANK) across loan growth, NIMs, ROA, GNPA/NNPA, and valuation.",
    mode: "compare",
    symbol: "HDFCBANK",
    icon: "compare",
  },
  {
    id: "compare-it-peers",
    category: "compare",
    title: "Large-Cap IT Peer Matrix",
    description:
      "Benchmark TCS, Infosys, HCL Tech, and Wipro on valuation discount, dividend yield, and capital returns",
    prompt:
      "Benchmark TCS, INFY, HCLTECH, and WIPRO on P/E, ROCE, ROE, operating margin, and dividend yield.",
    mode: "compare",
    symbol: "INFY",
    icon: "chart",
  },

  // Screeners
  {
    id: "screen-debt-free-compounders",
    category: "screeners",
    title: "Debt-Free Compounders",
    description:
      "Filter cash-rich Indian franchises with D/E < 0.2, 5Y PAT CAGR > 15%, and zero promoter pledge",
    prompt:
      "Find debt-free Indian compounders with D/E below 0.2, 5-year PAT CAGR above 15%, ROCE > 20%, and zero promoter pledge.",
    mode: "quick",
    icon: "filter",
  },
  {
    id: "screen-dividend-quality",
    category: "screeners",
    title: "High Yield + Quality",
    description:
      "Screen dividend yield > 3% backed by sustainable free cash flow payout and healthy interest cover",
    prompt:
      "Screen Indian large-cap stocks with dividend yield > 3%, FCF/PAT > 80%, and strong balance sheet coverage.",
    mode: "quick",
    icon: "trend",
  },
  {
    id: "screen-value-below-median",
    category: "screeners",
    title: "Quality Below Peer P/E",
    description:
      "Identify high-ROCE businesses trading at a meaningful discount to their 5-year and sector median P/E",
    prompt:
      "Find high-ROCE Indian stocks trading below their 5-year median P/E and sector median multiple without balance-sheet stress.",
    mode: "dcf",
    icon: "pie",
  },

  // Valuation
  {
    id: "val-dcf-infy",
    category: "valuation",
    title: "Infosys Intrinsic Value",
    description:
      "Check DSP intrinsic value, margin of safety, reverse-DCF growth expectations, and key sensitivity drivers",
    prompt:
      "Assess Infosys (INFY) intrinsic value, margin of safety, implied growth priced into the current multiple, and valuation sensitivity.",
    mode: "dcf",
    symbol: "INFY",
    icon: "pie",
  },
  {
    id: "val-itc-sotp",
    category: "valuation",
    title: "ITC Valuation & Yield",
    description:
      "Evaluate ITC sum-of-the-parts comfort, FMCG margin expansion, cash generation, and dividend support",
    prompt:
      "Evaluate ITC valuation comfort, FMCG margin trajectory, capital allocation, free cash flow, and margin of safety.",
    mode: "dcf",
    symbol: "ITC",
    icon: "target",
  },
  {
    id: "val-bajaj-finance",
    category: "valuation",
    title: "Bajaj Finance Multiple Check",
    description:
      "Examine whether Bajaj Finance growth and ROE justify its current price-to-book valuation band",
    prompt:
      "Analyze Bajaj Finance (BAJFINANCE) valuation multiples versus AUM growth, credit cost trajectory, and ROE sustainability.",
    mode: "dcf",
    symbol: "BAJFINANCE",
    icon: "chart",
  },

  // DSP Buffett
  {
    id: "buffett-moat-tcs",
    category: "buffett",
    title: "TCS Buffett Checklist",
    description:
      "Run the full DSP Buffett-style assessment on TCS covering moat durability, capital allocation, and margin of safety",
    prompt:
      "Run a complete DSP Buffett-style analysis on TCS covering economic moat, return on capital, management discipline, and valuation safety.",
    mode: "buffett",
    symbol: "TCS",
    icon: "shield",
  },
  {
    id: "buffett-asian-paints",
    category: "buffett",
    title: "Asian Paints Moat Stress Test",
    description:
      "Test whether new paint competition threatens Asian Paints distribution moat, pricing power, and ROCE",
    prompt:
      "Run a DSP Buffett moat stress test on Asian Paints (ASIANPAINT) evaluating competitive intensity, pricing power, ROCE, and downside risks.",
    mode: "buffett",
    symbol: "ASIANPAINT",
    icon: "shield",
  },
  {
    id: "buffett-titan",
    category: "buffett",
    title: "Titan Long-Term Compounding",
    description:
      "Assess Titan brand equity, formalisation tailwinds, capital turns, and long-horizon valuation discipline",
    prompt:
      "Evaluate Titan Company (TITAN) through the DSP Buffett framework: brand moat, jewellery formalisation tailwinds, ROCE, and valuation discipline.",
    mode: "buffett",
    symbol: "TITAN",
    icon: "shield",
  },

  // Mutual Funds
  {
    id: "mf-flexi-vs-index",
    category: "mutual_funds",
    title: "Flexi-Cap vs Nifty 500",
    description:
      "Compare active flexi-cap expense drag, downside capture, and consistency versus low-cost index funds",
    prompt:
      "Compare Indian Flexi-Cap active mutual funds versus Nifty 500 index funds on rolling returns, downside capture, and expense ratios.",
    mode: "quick",
    icon: "layers",
  },
  {
    id: "mf-overlap-risk",
    category: "mutual_funds",
    title: "Portfolio Overlap Checklist",
    description:
      "Learn how to spot hidden large-cap concentration when holding multiple Indian equity mutual funds",
    prompt:
      "Explain how to audit Indian mutual fund portfolio overlap across large-cap, flexi-cap, and ELSS schemes to avoid hidden concentration.",
    mode: "quick",
    icon: "layers",
  },
  {
    id: "mf-sip-allocation",
    category: "mutual_funds",
    title: "Core-Satellite Allocation",
    description:
      "Framework for balancing core index holdings with quality mid-cap exposure and debt stability",
    prompt:
      "Outline an educational core-satellite mutual fund allocation framework for long-term Indian equity investors with risk controls.",
    mode: "quick",
    icon: "pie",
  },

  // Portfolio
  {
    id: "port-concentration",
    category: "portfolio",
    title: "Sector Concentration Audit",
    description:
      "Review how to evaluate financial, IT, and cyclical sector tilts against benchmark risk limits",
    prompt:
      "Provide a structured sector concentration and correlation risk checklist for an Indian direct equity portfolio.",
    mode: "deep",
    icon: "briefcase",
  },
  {
    id: "port-quality-upgrade",
    category: "portfolio",
    title: "Quality & Balance Sheet Check",
    description:
      "Audit holdings for weak cash conversion, rising leverage, promoter pledging, and governance red flags",
    prompt:
      "How should I audit my Indian stock portfolio for earnings quality, rising debt, promoter pledge, and valuation risk?",
    mode: "deep",
    icon: "briefcase",
  },
  {
    id: "port-rebalance",
    category: "portfolio",
    title: "Position Sizing Discipline",
    description:
      "Institutional guidelines for sizing conviction positions, trimming stretched multiples, and managing drawdowns",
    prompt:
      "Explain disciplined position sizing and rebalancing rules for a concentrated long-term Indian equity portfolio.",
    mode: "quick",
    icon: "target",
  },
];

export function promptsForFrontPageCategory(
  category: FrontPageCategoryId,
): FrontPagePromptCard[] {
  return FRONT_PAGE_PROMPTS.filter((card) => card.category === category);
}
