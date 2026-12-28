/**
 * Complete Machine-Readable 68-Agent Inventory & Runtime Verification Registry (Phase 3).
 *
 * Inspects the live AgentRegistry, AgentControlPlane, and provider configuration
 * to produce a deterministic, strictly honest audit record for every agent (A01–A68).
 *
 * Honesty Invariant:
 * - Never classifies an agent as `implemented_runtime_verified` merely because its
 *   source file exists. An agent is only `implemented_runtime_verified` when actual
 *   runtime execution succeeded (`stats.succeeded > 0`).
 */

import {
  defaultAgentControlPlane,
  defaultAgentRegistry,
  MANDATORY_AGENT_IDS,
} from "./agents/foundation";
import type { AgentDescriptor } from "./agents/contracts";
import { ensureDefaultSpecialistsRegistered } from "./agents/specialists";
import { getIndiaApiStatus } from "./indiaApiAdapter";
import type { PythonBackendProbeStatus } from "./pythonBackendBridge";

export type AgentAuditClassification =
  | "implemented_runtime_verified"
  | "implemented_disconnected"
  | "partially_implemented"
  | "configuration_blocked"
  | "missing"
  | "disabled_intentionally"
  | "duplicate"
  | "failed_verification";

export type AgentInventoryEntry = {
  agent_id: string;
  agent_code: string;
  agent_name: string;
  domain: string;
  responsibility: string;
  source_file: string;
  input_schema: {
    required_context_fields: string[];
    upstream_evidence_dependencies: string[];
    asset_classes: string[];
  };
  output_schema: {
    produced_evidence_keys: string[];
    execution_mode: string;
  };
  dependencies: string[];
  connected_providers: string[];
  execution_status: string;
  classification: AgentAuditClassification;
  runtime_evidence: {
    total_executions: number;
    succeeded: number;
    failed: number;
    blocked: number;
    skipped: number;
    evidence_keys_produced: number;
    last_provider: string | null;
  };
  failure_reason: string | null;
  estimated_api_consumption: {
    india_api_credits_per_run: number;
    llm_calls_per_run: number;
    external_http_calls_per_run: number;
    reuses_shared_evidence_store: boolean;
  };
  last_successful_execution: string | null;
  contributes_to_final_report: boolean;
  mandatory: boolean;
  enabled: boolean;
};

export type CompleteAgentInventoryReport = {
  generated_at: string;
  total_agents: number;
  classification_counts: Record<AgentAuditClassification, number>;
  report_contributing_agents: number;
  agents: AgentInventoryEntry[];
};

const NON_REPORT_OPS_AGENTS = new Set([
  "website_monitoring_agent",
  "ai_cost_optimizer_agent",
  "api_health_monitor_agent",
  "error_diagnostics_agent",
  "website_qa_agent",
  "security_privacy_auditor_agent",
]);

function inferSourceFile(desc: AgentDescriptor): string {
  const mod = desc.backing_module || "";
  if (mod.includes("indiaApiAdapter")) return "apps/web/src/lib/server/indiaApiAdapter.ts";
  if (mod.includes("documentAnalyzer") || mod.includes("pdfTextExtractor")) {
    return "apps/web/src/lib/server/documentAnalyzer.ts";
  }
  if (mod.includes("historicalMarketData")) return "apps/web/src/lib/server/historicalMarketData.ts";
  if (mod.includes("pythonBackendBridge")) return "apps/web/src/lib/server/pythonBackendBridge.ts";
  if (mod.includes("liveFinancialData")) return "apps/web/src/lib/server/liveFinancialData.ts";
  if (mod.includes("valuationReconciliation")) {
    return "apps/web/src/lib/server/valuationReconciliation.ts";
  }
  if (mod.includes("financialPipeline")) return "apps/web/src/lib/server/financialPipeline.ts";
  if (mod.includes("specialists")) return "apps/web/src/lib/server/agents/specialists.ts";
  return "apps/web/src/lib/server/agents/specialists.ts";
}

function inferConnectedProviders(desc: AgentDescriptor): string[] {
  const raw = (desc.actual_data_provider || "").trim();
  if (!raw || raw.toLowerCase() === "none" || raw.toLowerCase().includes("internal")) {
    return ["shared_financial_evidence_store"];
  }
  return raw
    .split(/[+,/]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function estimateApiConsumption(desc: AgentDescriptor): AgentInventoryEntry["estimated_api_consumption"] {
  const isIndiaApiPrimary =
    desc.code === "A03" || desc.actual_data_provider.toLowerCase().includes("indianapi");
  const isGemini = desc.uses_llm || desc.code === "A47";
  const isExternalFetch =
    desc.domain === "data_acquisition" &&
    desc.execution_mode !== "deterministic_engine" &&
    !desc.actual_data_provider.toLowerCase().includes("shared");

  return {
    india_api_credits_per_run: desc.code === "A03" ? 1 : 0,
    llm_calls_per_run: isGemini ? 1 : 0,
    external_http_calls_per_run: isIndiaApiPrimary ? 1 : isExternalFetch ? 1 : 0,
    reuses_shared_evidence_store: desc.code !== "A03",
  };
}

export function buildCompleteAgentInventory(options?: {
  pythonBackend?: PythonBackendProbeStatus | null;
  geminiConfigured?: boolean;
}): CompleteAgentInventoryReport {
  ensureDefaultSpecialistsRegistered();
  const descriptors = defaultAgentRegistry.listDescriptors();
  const disabledSet = new Set(defaultAgentControlPlane.getDisabledAgents());
  const indiaApi = getIndiaApiStatus();
  const pyConnected = Boolean(options?.pythonBackend?.connected);
  const geminiReady =
    options?.geminiConfigured ??
    Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);

  const counts: Record<AgentAuditClassification, number> = {
    implemented_runtime_verified: 0,
    implemented_disconnected: 0,
    partially_implemented: 0,
    configuration_blocked: 0,
    missing: 0,
    disabled_intentionally: 0,
    duplicate: 0,
    failed_verification: 0,
  };

  const seenIds = new Set<string>();

  const agents: AgentInventoryEntry[] = descriptors.map((desc) => {
    const stats = defaultAgentControlPlane.getAgentStats(desc.id);
    const mandatory = Boolean(desc.mandatory || MANDATORY_AGENT_IDS.has(desc.id));
    const enabled = mandatory || !disabledSet.has(desc.id);
    const totalExec = stats?.total_executions ?? 0;
    const succeeded = stats?.succeeded ?? 0;
    const failed = stats?.failed ?? 0;
    const blocked = stats?.blocked ?? 0;
    const skipped = stats?.skipped ?? 0;
    const lastStatus = stats?.last_status ?? "never_run";
    const isDuplicate = seenIds.has(desc.id);
    seenIds.add(desc.id);

    let classification: AgentAuditClassification;
    let failureReason: string | null = stats?.last_reason ?? null;

    if (isDuplicate) {
      classification = "duplicate";
      failureReason = `Duplicate agent registration detected for id '${desc.id}'.`;
    } else if (!enabled) {
      classification = "disabled_intentionally";
      failureReason = "Disabled by administrator control-plane policy.";
    } else if (desc.code === "A08" && !pyConnected) {
      classification = "configuration_blocked";
      failureReason =
        "DSP_PYTHON_BACKEND_URL is not configured or unreachable; Python FastAPI bridge is inactive (Next.js deterministic fallback active).";
    } else if ((desc.uses_llm || desc.code === "A47") && !geminiReady) {
      classification = "configuration_blocked";
      failureReason = "GEMINI_API_KEY not configured; narrative synthesis uses deterministic fallback.";
    } else if (desc.code === "A03" && (!indiaApi.configured || !indiaApi.enabled || !indiaApi.access_authorized)) {
      classification = "configuration_blocked";
      failureReason = !indiaApi.configured
        ? "INDIANAPI_API_KEY / DSP_INDIANAPI_API_KEY not configured."
        : !indiaApi.enabled
          ? "DSP_INDIANAPI_ENABLED is false."
          : "DSP_INDIANAPI_ACCESS_AUTHORIZED is false.";
    } else if (desc.implementation_status === "ready_slot") {
      classification = "partially_implemented";
      failureReason = failureReason ?? "Registered agent slot awaiting live external data feed.";
    } else if (failed > 0 && succeeded === 0) {
      classification = "failed_verification";
      failureReason = failureReason ?? "Last runtime execution failed.";
    } else if (succeeded > 0) {
      classification = "implemented_runtime_verified";
    } else {
      // Source file exists and is wired, but has NOT yet produced runtime verification evidence in this process
      classification = "implemented_disconnected";
      failureReason =
        failureReason ??
        "Implemented and registered in DAG, awaiting live runtime execution evidence.";
    }

    counts[classification] += 1;
    const contributesToFinalReport = !NON_REPORT_OPS_AGENTS.has(desc.id);

    return {
      agent_id: desc.id,
      agent_code: desc.code,
      agent_name: desc.name,
      domain: desc.domain,
      responsibility: desc.responsibility,
      source_file: inferSourceFile(desc),
      input_schema: {
        required_context_fields: ["symbol", "asset_class", "research_mode", "correlation_id"],
        upstream_evidence_dependencies: [...(desc.depends_on ?? [])],
        asset_classes: [...(desc.asset_classes ?? ["all"])],
      },
      output_schema: {
        produced_evidence_keys: [...(desc.produced_evidence_keys ?? [])],
        execution_mode: desc.execution_mode,
      },
      dependencies: [...(desc.depends_on ?? [])],
      connected_providers: inferConnectedProviders(desc),
      execution_status: lastStatus,
      classification,
      runtime_evidence: {
        total_executions: totalExec,
        succeeded,
        failed,
        blocked,
        skipped,
        evidence_keys_produced: stats?.evidence_keys_produced ?? 0,
        last_provider: stats?.last_provider ?? null,
      },
      failure_reason: failureReason,
      estimated_api_consumption: estimateApiConsumption(desc),
      last_successful_execution: stats?.last_success_at ?? null,
      contributes_to_final_report: contributesToFinalReport,
      mandatory,
      enabled,
    };
  });

  return {
    generated_at: new Date().toISOString(),
    total_agents: agents.length,
    classification_counts: counts,
    report_contributing_agents: agents.filter((a) => a.contributes_to_final_report).length,
    agents,
  };
}
