import type { ResearchMode } from "@/lib/analysis/intents";
import { RESEARCH_RECIPES, type ResearchCategory } from "@/lib/copilot/researchRecipes";

export type PublicationStatus = "published" | "draft" | "archived";
export type PublicationVisibility = "public" | "private" | "internal";

export type ResearchSuggestionCategory =
  | "All"
  | "Equity Research"
  | "Sector Deep Dive"
  | "Valuation & Quality"
  | "Banking & Financials"
  | "Screening & Compare";

export const SUGGESTION_CATEGORIES: readonly ResearchSuggestionCategory[] = [
  "All",
  "Equity Research",
  "Valuation & Quality",
  "Banking & Financials",
  "Sector Deep Dive",
  "Screening & Compare",
] as const;

export interface PublishedArticleSection {
  heading: string;
  body: string;
}

export interface PublishedArticleTable {
  caption: string;
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

export interface PublishedArticleCitation {
  label: string;
  url?: string;
}

/**
 * Canonical read-only published research article contract (G05D V4.0 Section 8).
 * Only articles with status === "published" and visibility === "public" may be
 * surfaced as research suggestion cards on public or authenticated homepages.
 */
export interface PublishedResearchArticle {
  id: string;
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  category: Exclude<ResearchSuggestionCategory, "All">;
  status: PublicationStatus;
  visibility: PublicationVisibility;
  canonicalUrl: string;
  symbol?: string | null;
  suggestedQuestion: string;
  recommendedMode: ResearchMode;
  editorialPriority?: number;
  readingMinutes: number;
  authorName?: string;
  authorRole?: string;
  dataAsOf?: string;
  disclosure?: string;
  evidenceTable?: PublishedArticleTable;
  citations?: readonly PublishedArticleCitation[];
  sections: readonly PublishedArticleSection[];
}

export interface ResearchSuggestionCard {
  id: string;
  slug: string | null;
  title: string;
  description: string;
  category: Exclude<ResearchSuggestionCategory, "All">;
  publishedAt: string | null;
  canonicalUrl: string | null;
  symbol: string | null;
  suggestedQuestion: string;
  recommendedMode: ResearchMode;
  source: "publication" | "template";
}

/**
 * Isolated frontend development fixture for the DSP Research Publications feed.
 * Used only when no live backend publications endpoint is configured or reachable.
 * Never claims real-time market metrics or live production CMS coverage.
 */
export const DEV_PUBLISHED_RESEARCH_ARTICLES: readonly PublishedResearchArticle[] = [
  {
    id: "pub-it-services-cash-conversion",
    slug: "evaluating-indian-it-services-cash-conversion-and-capital-allocation",
    title: "Evaluating Indian IT Services: Cash Conversion & Capital Allocation",
    description:
      "How the DSP protocol distinguishes durable free cash flow generation and payout discipline from cyclical deal-pipeline volatility.",
    publishedAt: "2026-12-12T09:00:00Z",
    updatedAt: "2026-12-14T11:30:00Z",
    category: "Equity Research",
    status: "published",
    visibility: "public",
    canonicalUrl:
      "/blog/evaluating-indian-it-services-cash-conversion-and-capital-allocation",
    symbol: "INFY",
    suggestedQuestion:
      "Evaluate Infosys (INFY) cash conversion, ROCE consistency, capital allocation, and margin resilience under the complete DSP protocol.",
    recommendedMode: "full",
    editorialPriority: 100,
    readingMinutes: 6,
    sections: [
      {
        heading: "Why cash conversion anchors IT services quality",
        body: "Large-cap IT services franchises typically exhibit asset-light balance sheets, making operating cash flow to net profit (OCF/PAT) and free cash flow conversion critical checks against aggressive revenue recognition or lengthening receivables.",
      },
      {
        heading: "Separating deal TCV from near-term revenue ramp",
        body: "Large multi-year total contract value announcements often ramp gradually over several quarters. The DSP framework separates disclosed order backlog from realized constant-currency revenue growth before assessing valuation.",
      },
      {
        heading: "How to investigate further in DSP AI Indicator",
        body: "Use Detailed DSP AI Analysis on any covered IT services issuer to inspect five-year financial trends, verified filings, governance checks, and asset-appropriate valuation ranges.",
      },
    ],
  },
  {
    id: "pub-banking-nbfc-framework",
    slug: "bank-and-nbfc-research-why-industrial-dcf-fails",
    title: "Bank & NBFC Research: Why Industrial Cash-Flow Models Fall Short",
    description:
      "Why net interest margins, asset quality, deposit franchise strength, and return on assets govern financial-sector analysis.",
    publishedAt: "2026-12-10T08:30:00Z",
    category: "Banking & Financials",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/bank-and-nbfc-research-why-industrial-dcf-fails",
    symbol: "HDFCBANK",
    suggestedQuestion:
      "Research HDFC Bank (HDFCBANK) focusing on NIM trajectory, deposit funding mix, GNPA/NNPA asset quality, capital adequacy, and P/B valuation.",
    recommendedMode: "full",
    editorialPriority: 95,
    readingMinutes: 5,
    sections: [
      {
        heading: "Debt is raw material for lenders",
        body: "Unlike manufacturing or software firms, financial institutions treat deposits and borrowings as operating inventory. Applying standard enterprise-value or unlevered free cash flow formulas produces misleading valuations.",
      },
      {
        heading: "Core banking indicators inside DSP AI Indicator",
        body: "DSP evaluates asset-class appropriate banking metrics including net interest margin, CASA deposit share, credit cost through the cycle, provisioning coverage, capital adequacy, and price-to-book relative to sustainable ROE.",
      },
    ],
  },
  {
    id: "pub-valuation-eligibility-guide",
    slug: "margin-of-safety-and-valuation-eligibility-in-dsp",
    title: "Margin of Safety & Valuation Eligibility: When to Withhold a Target",
    description:
      "Why transparent valuation ranges, explicit assumptions, and withholding unreliable point targets protect long-term investors.",
    publishedAt: "2026-12-08T10:15:00Z",
    category: "Valuation & Quality",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/margin-of-safety-and-valuation-eligibility-in-dsp",
    symbol: null,
    suggestedQuestion:
      "Explain how to verify valuation assumptions, discount rates, and margin of safety for an Indian large-cap compounder without relying on black-box targets.",
    recommendedMode: "simple",
    editorialPriority: 90,
    readingMinutes: 5,
    sections: [
      {
        heading: "Ranges over false precision",
        body: "Single-point price targets obscure sensitivity to terminal growth and discount rates. DSP expresses intrinsic value alongside verified inputs, scenario bands, and explicit data-coverage confidence.",
      },
      {
        heading: "When DSP withholds valuation",
        body: "When critical historical financial statements are missing, restated, or structurally incompatible with cash-flow discounting, DSP explicitly flags missing inputs rather than fabricating a number.",
      },
    ],
  },
  {
    id: "pub-fmcg-roce-durability",
    slug: "consumer-staples-moat-pricing-power-and-working-capital",
    title: "Consumer Staples Moats: Pricing Power, Distribution & Negative Working Capital",
    description:
      "Examining volume growth versus price-led revenue growth, gross margin cycles, and reinvestment discipline across Indian FMCG.",
    publishedAt: "2026-12-05T07:45:00Z",
    category: "Sector Deep Dive",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/consumer-staples-moat-pricing-power-and-working-capital",
    symbol: "HINDUNILVR",
    suggestedQuestion:
      "Analyze Hindustan Unilever (HINDUNILVR) volume vs pricing growth, gross margin resilience, working capital efficiency, and valuation multiples.",
    recommendedMode: "full",
    editorialPriority: 85,
    readingMinutes: 6,
    sections: [
      {
        heading: "Separating volume recovery from input-cost deflation",
        body: "Headline sales growth in consumer staples can mask sluggish underlying unit volumes during inflationary periods. Tracing volume mix alongside advertising spend reveals whether brand equity is strengthening.",
      },
      {
        heading: "High ROCE still requires valuation discipline",
        body: "Even franchises with exceptional return on capital employed can deliver muted forward returns when entry multiples embed decades of uninterrupted growth.",
      },
    ],
  },
  {
    id: "pub-like-for-like-peer-comparison",
    slug: "like-for-like-peer-comparison-checklist",
    title: "Like-for-Like Peer Comparison: Avoiding Accounting & Fiscal Traps",
    description:
      "A practical checklist for matching reporting periods, accounting standards, and capital structure when comparing two companies.",
    publishedAt: "2026-12-02T12:00:00Z",
    category: "Screening & Compare",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/like-for-like-peer-comparison-checklist",
    symbol: "TCS",
    suggestedQuestion:
      "Compare TCS and Infosys on matched reporting periods across growth, EBIT margin, cash conversion, capital return, and valuation multiples.",
    recommendedMode: "simple",
    editorialPriority: 80,
    readingMinutes: 4,
    sections: [
      {
        heading: "Match periods and units first",
        body: "Comparing trailing twelve-month results for one company against prior fiscal-year figures for a peer distorts relative valuation and margin trends.",
      },
      {
        heading: "Adjust for balance-sheet structure",
        body: "P/E ratios ignore net cash or high leverage. Pairing P/E with EV/EBITDA, ROCE, and net debt coverage gives a far clearer side-by-side comparison.",
      },
    ],
  },
  {
    id: "pub-earnings-quality-red-flags",
    slug: "spotting-earnings-quality-divergences-in-quarterly-filings",
    title: "Spotting Earnings Quality Divergences in Quarterly Filings",
    description:
      "How to reconcile operating profit to PAT, inspect exceptional items, and verify working-capital cash drains before acting on headlines.",
    publishedAt: "2026-11-28T09:00:00Z",
    category: "Valuation & Quality",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/spotting-earnings-quality-divergences-in-quarterly-filings",
    symbol: null,
    suggestedQuestion:
      "What key balance-sheet and cash-flow checks should I run on a company's latest quarterly results to spot earnings quality red flags?",
    recommendedMode: "simple",
    editorialPriority: 75,
    readingMinutes: 5,
    sections: [
      {
        heading: "Reconcile operating profit to cash flow",
        body: "Sustained divergence between reported profit after tax and operating cash flow often signals rising receivables, inventory buildup, or capitalized operating expenses.",
      },
      {
        heading: "Audit promoter pledge and related-party notes",
        body: "Governance checks—including share pledging trends, auditor remarks, and contingent liabilities—are mandatory stages inside the DSP protocol.",
      },
    ],
  },
];

function mapRecipeCategoryToSuggestion(
  category: ResearchCategory,
): Exclude<ResearchSuggestionCategory, "All"> {
  switch (category) {
    case "Companies":
      return "Equity Research";
    case "Valuation":
    case "Documents":
      return "Valuation & Quality";
    case "Compare":
    case "Screening":
      return "Screening & Compare";
    case "Markets":
    case "Funds & income":
    case "Portfolio":
    case "Backtesting":
      return "Sector Deep Dive";
  }
}

/**
 * Strictly filters and deterministically sorts published public research articles.
 * Never surfaces draft, archived, internal, or private records.
 */
export function selectEligibleResearchArticles(
  articles: readonly PublishedResearchArticle[],
  options?: {
    category?: ResearchSuggestionCategory;
    limit?: number;
  },
): PublishedResearchArticle[] {
  const seen = new Set<string>();
  const eligible = articles.filter((article) => {
    if (article.status !== "published" || article.visibility !== "public") {
      return false;
    }
    if (!article.id?.trim() || !article.slug?.trim() || !article.title?.trim()) {
      return false;
    }
    if (
      options?.category &&
      options.category !== "All" &&
      article.category !== options.category
    ) {
      return false;
    }
    const dedupeKey = `${article.id.toLowerCase()}::${article.slug.toLowerCase()}`;
    if (seen.has(dedupeKey)) {
      return false;
    }
    seen.add(dedupeKey);
    return true;
  });

  eligible.sort((a, b) => {
    const priorityDiff = (b.editorialPriority ?? 0) - (a.editorialPriority ?? 0);
    if (priorityDiff !== 0) return priorityDiff;
    const dateDiff =
      new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    if (!Number.isNaN(dateDiff) && dateDiff !== 0) return dateDiff;
    return a.slug.localeCompare(b.slug);
  });

  if (options?.limit && options.limit > 0) {
    return eligible.slice(0, options.limit);
  }
  return eligible;
}

export function articlesToSuggestionCards(
  articles: readonly PublishedResearchArticle[],
  options?: {
    category?: ResearchSuggestionCategory;
    limit?: number;
  },
): ResearchSuggestionCard[] {
  return selectEligibleResearchArticles(articles, options).map((article) => ({
    id: article.id,
    slug: article.slug,
    title: article.title,
    description: article.description,
    category: article.category,
    publishedAt: article.publishedAt,
    canonicalUrl: article.canonicalUrl || `/blog/${article.slug}`,
    symbol: article.symbol ?? null,
    suggestedQuestion: article.suggestedQuestion,
    recommendedMode: article.recommendedMode,
    source: "publication",
  }));
}

/**
 * Graceful fallback derived strictly from generic researchRecipes.ts templates
 * when no published public articles are available for a category or feed fails.
 */
export function buildFallbackResearchSuggestions(
  category: ResearchSuggestionCategory = "All",
  limit = 6,
): ResearchSuggestionCard[] {
  const mapped = RESEARCH_RECIPES.map((recipe) => ({
    id: `recipe-${recipe.id}`,
    slug: null,
    title: recipe.title,
    description: recipe.description,
    category: mapRecipeCategoryToSuggestion(recipe.category),
    publishedAt: null,
    canonicalUrl: null,
    symbol: null,
    suggestedQuestion: recipe.prompt,
    recommendedMode: (recipe.id === "owner" || recipe.id === "bank" || recipe.id === "dcf"
      ? "full"
      : "simple") as ResearchMode,
    source: "template" as const,
  }));

  const filtered =
    category === "All"
      ? mapped
      : mapped.filter((card) => card.category === category);

  return (filtered.length > 0 ? filtered : mapped).slice(0, limit);
}

export function getPublishedArticleBySlug(
  slug: string,
  articles: readonly PublishedResearchArticle[] = DEV_PUBLISHED_RESEARCH_ARTICLES,
): PublishedResearchArticle | null {
  const normalized = slug.trim().toLowerCase();
  const eligible = selectEligibleResearchArticles(articles);
  return eligible.find((a) => a.slug.toLowerCase() === normalized) ?? null;
}

export function formatPublicationDate(isoDate: string | null): string {
  if (!isoDate) return "";
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
