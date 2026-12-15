export type PortfolioSectionId =
  | "summary"
  | "allocation"
  | "performance"
  | "quality"
  | "valuation"
  | "risk"
  | "research"
  | "watchlist"
  | "opportunities"
  | "rebalancing"
  | "explainability"
  | "export"
  | "holdings"
  | "compliance"
  | "scenarios"
  | "drift"
  | "timeline"
  | "integrations";

export type PortfolioSectionMeta = {
  id: PortfolioSectionId;
  label: string;
  description: string;
  shortcut: string;
};

export const PORTFOLIO_SECTIONS: PortfolioSectionMeta[] = [
  {
    id: "summary",
    label: "Summary",
    description: "Portfolio overview and research coverage facts",
    shortcut: "1",
  },
  {
    id: "allocation",
    label: "Allocation",
    description: "Sector holding counts and session distribution",
    shortcut: "2",
  },
  {
    id: "performance",
    label: "Performance",
    description: "Certified performance metrics when linked",
    shortcut: "3",
  },
  {
    id: "quality",
    label: "Quality",
    description: "Quality ratings pass-through from linked research",
    shortcut: "4",
  },
  {
    id: "valuation",
    label: "Valuation",
    description: "Margin of Safety pass-through from /portfolio/intelligence",
    shortcut: "5",
  },
  {
    id: "risk",
    label: "Risk",
    description: "Concentration and structural risk pass-through",
    shortcut: "6",
  },
  {
    id: "research",
    label: "Research",
    description: "Research coverage and session activity",
    shortcut: "7",
  },
  {
    id: "watchlist",
    label: "Watchlist",
    description: "Local investigation watchlist",
    shortcut: "8",
  },
  {
    id: "opportunities",
    label: "Opportunities",
    description: "Investigation candidates from coverage and MoS",
    shortcut: "9",
  },
  {
    id: "rebalancing",
    label: "Rebalancing",
    description: "Review queue based on coverage and concentration",
    shortcut: "R",
  },
  {
    id: "explainability",
    label: "Explainability",
    description: "Evidence provenance and API notes",
    shortcut: "E",
  },
  {
    id: "holdings",
    label: "Holdings",
    description: "Filterable and sortable session holdings table",
    shortcut: "H",
  },
  {
    id: "compliance",
    label: "Compliance",
    description: "Research Mode and mode flags",
    shortcut: "C",
  },
  {
    id: "export",
    label: "Export",
    description: "Export session portfolio snapshot",
    shortcut: "0",
  },
  {
    id: "scenarios",
    label: "Scenarios",
    description: "Portfolio scenario overlays",
    shortcut: "S",
  },
  {
    id: "drift",
    label: "Drift",
    description: "Allocation drift checks",
    shortcut: "D",
  },
  {
    id: "timeline",
    label: "Timeline",
    description: "Session portfolio activity timeline",
    shortcut: "T",
  },
  {
    id: "integrations",
    label: "Integrations",
    description: "Deep links to Company Analysis and Comparison",
    shortcut: "I",
  },
];

const VALID_IDS = new Set<string>(PORTFOLIO_SECTIONS.map((s) => s.id));

export function isPortfolioSectionId(
  value: string | null | undefined,
): value is PortfolioSectionId {
  return typeof value === "string" && VALID_IDS.has(value);
}

export function asPortfolioSectionId(
  value: string | null | undefined,
): PortfolioSectionId {
  return isPortfolioSectionId(value) ? value : "summary";
}
