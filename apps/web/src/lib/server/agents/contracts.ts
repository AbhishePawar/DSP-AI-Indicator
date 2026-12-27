/**
 * Standard Multi-Agent Contract & 54-Responsibility Institutional Research Taxonomy.
 *
 * Architectural Constraints:
 * - Zero duplicate financial engines: active agents wrap existing verified deterministic
 *   engines & data adapters rather than re-implementing calculations.
 * - Zero 54-LLM fanout: deterministic computation, document parsing, and verification run
 *   without LLM calls; narrative synthesis is strictly batched under budget controls.
 * - Compatible with all 54 specialized logical research responsibilities (A01–A54).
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

export type AgentAssetClassScope =
  | "all"
  | "equity"
  | "bank_nbfc"
  | "reit_invit"
  | "mutual_fund";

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
  code: string; // A01..A54
  id: string;
  name: string;
  responsibility: string;
  domain: AgentDomain;
  execution_mode: AgentExecutionMode;
  implementation_status: AgentImplementationStatus;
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
  status: "succeeded" | "skipped" | "failed" | "blocked" | "budget_blocked";
  elapsed_ms: number;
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
