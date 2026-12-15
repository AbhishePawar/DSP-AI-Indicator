/** Shared DSP product copy, disclaimers, screening prompts, and section ordering. */

export const RESEARCH_DISCLAIMER =
  "DSP AI Indicator operates in Research Mode for educational investigation only. Outputs reflect server-returned pipeline data and do not constitute personalized investment advice, solicitation, or a recommendation to buy or sell any security.";

export const SCREEN_QUESTIONS = [
  "Does the company demonstrate durable business quality and return on capital?",
  "Is there an identifiable economic moat backed by financial evidence?",
  "Is the balance sheet conservative relative to cash generation?",
  "Does the current market price offer an adequate margin of safety?",
  "Are management capital allocation decisions aligned with long-term owners?",
] as const;

export const ANALYSIS_PAGE_ORDER = [
  { id: "summary", title: "Executive Summary" },
  { id: "business_quality", title: "Business Quality" },
  { id: "moat", title: "Economic Moat" },
  { id: "financial_strength", title: "Financial Strength" },
  { id: "management", title: "Management Quality" },
  { id: "earnings", title: "Earnings Quality" },
  { id: "growth", title: "Growth Durability" },
  { id: "valuation", title: "Valuation & Margin of Safety" },
  { id: "valuationTransparency", title: "Valuation Transparency" },
  { id: "ratings", title: "Institutional Ratings" },
  { id: "buffett", title: "Buffett Indicator" },
  { id: "explainability", title: "Explainability" },
  { id: "committee", title: "Investment Committee" },
  { id: "risk", title: "Risk Assessment" },
  { id: "evidence", title: "Evidence & Sources" },
  { id: "report", title: "Report Transparency" },
  { id: "export", title: "Export & Archive" },
] as const;
