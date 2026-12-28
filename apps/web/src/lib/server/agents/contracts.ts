/**
 * Standard Multi-Agent Contract & Extended 68-Responsibility Institutional Research Taxonomy (A01–A68).
 *
 * Architectural Constraints:
 * - Zero duplicate financial engines: active agents invoke/verify deterministic
 *   engines & data adapters rather than re-implementing calculations.
 * - Zero LLM fanout: deterministic computation, document parsing, and verification run
 *   without LLM calls; narrative synthesis is strictly batched under budget controls.
 * - Preserves all 54 core responsibilities (A01–A54) and extends cleanly with 14
 *   lightweight specialist & control-plane agents (A55–A68) for ETF, fixed-income,
 *   G-Sec, international equities, MF overlap, AI cost, API health, freshness, error
 *   diagnostics, website QA, security/privacy, plain-language explanation, portfolio
 *   analysis, and field-level provider reconciliation.
 * - Never returns fake success on missing feeds: agents honestly emit `blocked` or `skipped`
 *   with explicit reasons so partial completion is always transparent.
 */

export type AgentDomain =
  | "data_acquisition"
  | "document_intelligence"
  | "financial_accounting"
  | "sector_specialists"
  | "valuation_modeling"
  | "quality_governance"
  | "risk_forensics"
  | "synthesis_reporting"
  | "verification_compliance";

export type AgentExecutionMode =
  | "deterministic_engine"
  | "provider_adapter"
  | "document_parser"
  | "batched_llm_synthesis"
  | "verifier";

export type AgentActivityClass =
  | "external_collector"
  | "document_extractor"
  | "deterministic_engine"
  | "original_analysis"
  | "qualitative_synthesizer"
  | "independent_verifier"
  | "monitoring_control";

export type AgentAssetClassScope =
  | "all"
  | "equity"
  | "bank_nbfc"
  | "reit_invit"
  | "mutual_fund"
  | "etf"
  | "fixed_income";

export type AgentImplementationStatus =
  | "active_engine"
  | "active_adapter"
  | "ready_slot";

export type ResearchBudgetMode =
  | "simple_search"
  | "detailed_dsp_analysis"
  | "deep_research"
  | "company_comparison"
  | "portfolio_analysis";

export type AgentDescriptor = {
  code: string; // A01..A68
  id: string;
  name: string;
  responsibility: string;
  domain: AgentDomain;
  execution_mode: AgentExecutionMode;
  implementation_status: AgentImplementationStatus;
  activity_class?: AgentActivityClass;
  mandatory?: boolean;
  backing_module: string;
  executable_function: string;
  actual_data_provider: string;
  permitted_tools: string[];
  depends_on: string[];
  required_evidence_keys: string[];
  produced_evidence_keys: string[];
  asset_classes: AgentAssetClassScope[];
  uses_llm: boolean;
};

export type EvidenceProvenance = {
  source_agent_id: string;
  source_system: string;
  recorded_at: string;
  classification: "verified" | "estimated" | "provisional" | "unavailable";
  locked: boolean;
  source_url?: string | null;
};

export type EvidenceEntry<T = unknown> = {
  key: string;
  value: T;
  provenance: EvidenceProvenance;
};

export type AgentExecutionContext = {
  run_id: string;
  correlation_id: string;
  symbol: string;
  asset_class: AgentAssetClassScope;
  research_mode?: ResearchBudgetMode;
  bypass_cache?: boolean;
  runtime_inputs?: Record<string, unknown>;
};

export type AgentTaskResult = {
  agent_id: string;
  code: string;
  name?: string;
  activity_class?: AgentActivityClass;
  status: "succeeded" | "skipped" | "failed" | "blocked" | "budget_blocked";
  elapsed_ms: number;
  upstream_stage_ms?: number;
  provider_used?: string;
  estimated_tokens?: number;
  estimated_cost_inr?: number;
  produced_keys: string[];
  consumed_keys?: string[];
  llm_calls_used: number;
  http_calls_used: number;
  warnings: string[];
  reason?: string;
  error?: string;
};

export interface StandardAgent {
  readonly descriptor: AgentDescriptor;
  execute(
    context: AgentExecutionContext,
    store: SharedEvidenceStoreReaderWriter,
  ): Promise<Omit<AgentTaskResult, "agent_id" | "code" | "elapsed_ms">>;
}

export interface SharedEvidenceStoreReaderWriter {
  put<T>(key: string, value: T, provenance: Omit<EvidenceProvenance, "recorded_at">): void;
  get<T = unknown>(key: string): EvidenceEntry<T> | undefined;
  has(key: string): boolean;
  keys(): string[];
  snapshot(): Record<string, EvidenceEntry>;
}
