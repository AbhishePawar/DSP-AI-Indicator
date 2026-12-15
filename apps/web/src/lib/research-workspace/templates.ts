export const PUBLISH_STATUSES = [
  "draft",
  "review",
  "approved",
  "published",
  "archived",
] as const;

export type PublishStatus = (typeof PUBLISH_STATUSES)[number];

export type ResearchWorkspaceAiAction = {
  id: string;
  instruction: string;
};

export const RESEARCH_WORKSPACE_AI_ACTIONS: ResearchWorkspaceAiAction[] = [
  {
    id: "Summarize",
    instruction: "Summarize key evidence and thesis risks in bullet points.",
  },
  {
    id: "Challenge",
    instruction: "Identify bear-case flaws and missing disclosures in this thesis.",
  },
  {
    id: "Checklist",
    instruction: "Generate an evidence-backed due diligence checklist.",
  },
];

export type ResearchWorkspaceTemplate = {
  id: string;
  label: string;
};

export const RESEARCH_WORKSPACE_TEMPLATES: ResearchWorkspaceTemplate[] = [
  { id: "investment_memo", label: "Investment Memo" },
  { id: "moat_deep_dive", label: "Moat Deep Dive" },
  { id: "earnings_review", label: "Earnings Review" },
  { id: "risk_register", label: "Risk Register" },
];
