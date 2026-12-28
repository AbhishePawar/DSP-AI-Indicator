"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Lock,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Sliders,
  Terminal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useAuth } from "@/lib/auth/AuthProvider";

type AgentStats = {
  total_executions: number;
  succeeded: number;
  blocked: number;
  failed: number;
  skipped: number;
  success_rate_pct: number | null;
  avg_elapsed_ms: number | null;
  avg_upstream_ms: number | null;
  total_tokens: number;
  total_cost_inr: number;
  evidence_keys_produced: number;
  last_status: string;
  last_provider: string | null;
  last_success_at: string | null;
  last_reason: string | null;
};

type AgentOverviewRow = {
  code: string;
  id: string;
  name: string;
  domain: string;
  responsibility: string;
  execution_mode: string;
  implementation_status: string;
  activity_class: string;
  mandatory: boolean;
  enabled: boolean;
  uses_llm: boolean;
  actual_data_provider: string;
  backing_module: string;
  asset_classes: string[];
  produced_evidence_keys: string[];
  stats: AgentStats;
};

type ProviderStatusRow = {
  id: string;
  name: string;
  priority: string;
  status: string;
  detail: string;
};

type IndiaApiEndpointSpecRow = {
  endpoint: string;
  path: string;
  domains: string[];
  credits_per_call: number;
  free_plan_supported: boolean;
  enabled_under_current_config: boolean;
  fallback_provider: string;
  note: string;
};

type IndiaApiUsagePanelData = {
  plan_tier: "free" | "starter" | "pro" | "enterprise";
  base_url: string;
  configured: boolean;
  live_verified: boolean;
  auth_status: string;
  auto_upgrade_allowed: boolean;
  requests_made_total: number;
  requests_made_today: number;
  requests_made_month: number;
  daily_credit_limit: number;
  monthly_credit_limit: number;
  remaining_daily_credits: number;
  remaining_monthly_credits: number;
  upstream_ratelimit_limit: number | null;
  upstream_ratelimit_remaining: number | null;
  upstream_ratelimit_reset: string | null;
  cache_hits: number;
  coalesced_duplicates_avoided: number;
  conserved_endpoint_skips: number;
  credits_saved_estimate: number;
  fallback_activations: number;
  quota_exhausted: boolean;
  cooldown_active: boolean;
  cooldown_reason: string | null;
  last_http_status: number | null;
  last_error: string | null;
  last_checked_at: string | null;
  last_verified_at: string | null;
  cached_symbols_count: number;
  endpoint_usage: Record<string, number>;
  freshness_policy: {
    quote_ttl_sec: number;
    fundamentals_ttl_sec: number;
    news_ttl_sec: number;
    historical_ttl_sec: number;
    conserve_quote_refreshes: boolean;
  };
  endpoints: IndiaApiEndpointSpecRow[];
};

type MissingCredentialRow = {
  env_var: string;
  provider: string;
  affected_agents: string[];
  impact: string;
};

type SanitizedTraceRow = {
  trace_id: string;
  run_id: string;
  symbol: string;
  agent_id: string;
  code: string;
  status: string;
  elapsed_ms: number;
  upstream_stage_ms: number;
  provider_used: string | null;
  produced_keys: string[];
  llm_calls_used: number;
  http_calls_used: number;
  estimated_tokens: number;
  estimated_cost_inr: number;
  reason: string | null;
  recorded_at: string;
};

type IncompleteRunRow = {
  run_id: string;
  symbol: string;
  asset_class: string;
  research_mode: string;
  started_at: string;
  elapsed_ms: number;
  applicable_agents: number;
  agents_succeeded: number;
  agents_failed: number;
  agents_blocked: number;
  agents_skipped: number;
  verified: boolean;
};

type ModelRoutingConfig = {
  narrative_model: string;
  copilot_model: string;
  thinking_level: "low" | "medium";
  inr_per_usd: number;
};

type BudgetLimits = {
  mode: string;
  max_wall_clock_ms: number;
  max_llm_calls: number;
  max_http_calls: number;
  max_pdf_bytes: number;
};

type ControlPlaneOverview = {
  summary: {
    total_agents: number;
    active_verified_agents: number;
    blocked_agents: number;
    mandatory_locked_agents: number;
    disabled_optional_agents: number;
    total_runs_recorded: number;
    incomplete_runs_count: number;
    total_ai_tokens: number;
    total_ai_cost_inr: number;
  };
  model_routing: ModelRoutingConfig;
  allowed_models: string[];
  research_mode_budgets: Record<string, BudgetLimits>;
  providers: ProviderStatusRow[];
  india_api_usage?: IndiaApiUsagePanelData | null;
  missing_credentials: MissingCredentialRow[];
  agents: AgentOverviewRow[];
  recent_traces: SanitizedTraceRow[];
  incomplete_research: IncompleteRunRow[];
};

type AgentTestResultPayload = {
  tested_agent: {
    code: string;
    id: string;
    name: string;
    activity_class: string;
    mandatory: boolean;
  };
  ticker: string;
  asset_class: string;
  run_id: string;
  result: Record<string, unknown>;
  produced_evidence_preview: Record<string, unknown>;
};

const ACTIVITY_LABELS: Record<string, string> = {
  live_data_fetcher: "Live Fetcher",
  original_analysis: "Original Analysis",
  independent_verifier: "Independent Verifier",
  llm_synthesizer: "Batched LLM",
  monitoring_control: "Monitoring",
  wrapper_readback: "Pipeline Bridge",
};

const DOMAIN_LABELS: Record<string, string> = {
  data_acquisition: "Data Acquisition",
  document_intelligence: "Document Intelligence",
  statement_normalization: "Statement Normalization",
  sector_specialists: "Sector & Asset Specialists",
  valuation_modeling: "Valuation Modeling",
  quality_governance: "Quality & Governance",
  synthesis_reporting: "Synthesis & Reporting",
  verification_compliance: "Verification & Control",
};

export function AgentManagementDashboard() {
  const { session } = useAuth();
  const [data, setData] = useState<ControlPlaneOverview | null>(null);
  const [writeAuthorized, setWriteAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; message: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [domainFilter, setDomainFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "blocked" | "mandatory" | "disabled">("all");
  const [testTicker, setTestTicker] = useState("TCS");
  const [testingAgentId, setTestingAgentId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<AgentTestResultPayload | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const [routingDraft, setRoutingDraft] = useState<ModelRoutingConfig>({
    narrative_model: "gemini-2.5-flash",
    copilot_model: "gemini-2.5-flash",
    thinking_level: "low",
    inr_per_usd: 84,
  });
  const [selectedBudgetMode, setSelectedBudgetMode] = useState("detailed_dsp_analysis");
  const [budgetDraft, setBudgetDraft] = useState<BudgetLimits>({
    mode: "detailed_dsp_analysis",
    max_wall_clock_ms: 45_000,
    max_llm_calls: 2,
    max_http_calls: 16,
    max_pdf_bytes: 8_000_000,
  });

  const buildAuthHeaders = useCallback((): HeadersInit => {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    if (session?.accessToken && session.authMethod !== "preview") {
      headers.Authorization = `Bearer ${session.accessToken}`;
    }
    return headers;
  }, [session]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = buildAuthHeaders();
      const adminRes = await fetch("/api/v1/admin/agents/overview", {
        method: "GET",
        headers,
        cache: "no-store",
      });
      if (adminRes.ok) {
        const json = (await adminRes.json()) as ControlPlaneOverview;
        setData(json);
        setWriteAuthorized(true);
        setRoutingDraft(json.model_routing);
        const modeBudget = json.research_mode_budgets[selectedBudgetMode];
        if (modeBudget) setBudgetDraft(modeBudget);
        return;
      }

      // Fail-closed server RBAC returned 403 -> fall back to sanitized read-only telemetry
      const diagRes = await fetch("/api/v1/diagnostics/agents", {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!diagRes.ok) {
        throw new Error(`Unable to load agent diagnostics (HTTP ${diagRes.status}).`);
      }
      const diag = (await diagRes.json()) as {
        control_plane_summary?: ControlPlaneOverview["summary"];
        model_routing?: ModelRoutingConfig;
        research_mode_budgets?: Record<string, BudgetLimits>;
        providers?: ProviderStatusRow[];
        india_api_usage?: IndiaApiUsagePanelData | null;
        missing_credentials?: MissingCredentialRow[];
        agents?: AgentOverviewRow[];
        recent_traces?: SanitizedTraceRow[];
        incomplete_research?: IncompleteRunRow[];
      };
      const normalized: ControlPlaneOverview = {
        summary: diag.control_plane_summary ?? {
          total_agents: diag.agents?.length ?? 0,
          active_verified_agents: 0,
          blocked_agents: 0,
          mandatory_locked_agents: 0,
          disabled_optional_agents: 0,
          total_runs_recorded: 0,
          incomplete_runs_count: 0,
          total_ai_tokens: 0,
          total_ai_cost_inr: 0,
        },
        model_routing: diag.model_routing ?? {
          narrative_model: "gemini-2.5-flash",
          copilot_model: "gemini-2.5-flash",
          thinking_level: "low",
          inr_per_usd: 84,
        },
        allowed_models: [
          "gemini-2.5-flash",
          "gemini-2.5-flash-lite",
          "gemini-2.5-pro",
          "gemini-2.0-flash",
        ],
        research_mode_budgets: diag.research_mode_budgets ?? {},
        providers: diag.providers ?? [],
        india_api_usage: diag.india_api_usage ?? null,
        missing_credentials: diag.missing_credentials ?? [],
        agents: diag.agents ?? [],
        recent_traces: diag.recent_traces ?? [],
        incomplete_research: diag.incomplete_research ?? [],
      };
      setData(normalized);
      setWriteAuthorized(false);
      setRoutingDraft(normalized.model_routing);
      const modeBudget = normalized.research_mode_budgets[selectedBudgetMode];
      if (modeBudget) setBudgetDraft(modeBudget);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Agent Control Plane.");
    } finally {
      setLoading(false);
    }
  }, [buildAuthHeaders, selectedBudgetMode]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const nextBudget = data?.research_mode_budgets?.[selectedBudgetMode];
    if (nextBudget) {
      setBudgetDraft(nextBudget);
    }
  }, [data, selectedBudgetMode]);

  const filteredAgents = useMemo(() => {
    const list = data?.agents ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((agent) => {
      if (domainFilter !== "all" && agent.domain !== domainFilter) return false;
      if (statusFilter === "active" && agent.stats.succeeded === 0) return false;
      if (
        statusFilter === "blocked" &&
        agent.implementation_status !== "blocked_missing_provider" &&
        agent.stats.last_status !== "blocked"
      ) {
        return false;
      }
      if (statusFilter === "mandatory" && !agent.mandatory) return false;
      if (statusFilter === "disabled" && agent.enabled) return false;
      if (!q) return true;
      return (
        agent.code.toLowerCase().includes(q) ||
        agent.name.toLowerCase().includes(q) ||
        agent.id.toLowerCase().includes(q) ||
        agent.responsibility.toLowerCase().includes(q) ||
        agent.actual_data_provider.toLowerCase().includes(q)
      );
    });
  }, [data, domainFilter, searchQuery, statusFilter]);

  const handleToggleAgent = async (agent: AgentOverviewRow) => {
    if (agent.mandatory || !writeAuthorized) return;
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/admin/agents/config", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          action: "toggle_agent",
          agent_id: agent.id,
          enabled: !agent.enabled,
        }),
      });
      const json = (await res.json()) as { ok: boolean; detail?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.detail || `Toggle failed (HTTP ${res.status}).`);
      }
      setFeedback({
        tone: "ok",
        message: `${agent.code} (${agent.name}) ${!agent.enabled ? "enabled" : "disabled"}.`,
      });
      await loadOverview();
    } catch (err) {
      setFeedback({
        tone: "err",
        message: err instanceof Error ? err.message : "Failed to update agent toggle.",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleTestAgent = async (agent: AgentOverviewRow) => {
    if (!writeAuthorized) return;
    setTestingAgentId(agent.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/admin/agents/test", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          agent_id: agent.id,
          ticker: testTicker.trim() || "TCS",
        }),
      });
      const json = (await res.json()) as AgentTestResultPayload & { ok?: boolean; detail?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.detail || `Agent test failed (HTTP ${res.status}).`);
      }
      setTestResult(json);
      await loadOverview();
    } catch (err) {
      setFeedback({
        tone: "err",
        message: err instanceof Error ? err.message : "Failed to run agent test.",
      });
    } finally {
      setTestingAgentId(null);
    }
  };

  const handleSaveModelRouting = async () => {
    if (!writeAuthorized) return;
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/admin/agents/config", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          action: "update_model_routing",
          narrative_model: routingDraft.narrative_model,
          copilot_model: routingDraft.copilot_model,
          thinking_level: routingDraft.thinking_level,
        }),
      });
      const json = (await res.json()) as { ok: boolean; detail?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.detail || `Model routing save failed (HTTP ${res.status}).`);
      }
      setFeedback({ tone: "ok", message: "AI model routing updated." });
      await loadOverview();
    } catch (err) {
      setFeedback({
        tone: "err",
        message: err instanceof Error ? err.message : "Failed to update model routing.",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSaveBudget = async () => {
    if (!writeAuthorized) return;
    setSavingConfig(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/v1/admin/agents/config", {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          action: "update_budget",
          mode: selectedBudgetMode,
          max_wall_clock_ms: Number(budgetDraft.max_wall_clock_ms),
          max_llm_calls: Number(budgetDraft.max_llm_calls),
          max_http_calls: Number(budgetDraft.max_http_calls),
          max_pdf_bytes: Number(budgetDraft.max_pdf_bytes),
        }),
      });
      const json = (await res.json()) as { ok: boolean; detail?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.detail || `Budget update failed (HTTP ${res.status}).`);
      }
      setFeedback({
        tone: "ok",
        message: `Execution budget updated for ${selectedBudgetMode.replace(/_/g, " ")}.`,
      });
      await loadOverview();
    } catch (err) {
      setFeedback({
        tone: "err",
        message: err instanceof Error ? err.message : "Failed to save research budget.",
      });
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <section
      data-testid="agent-management-dashboard"
      className="space-y-6 text-[var(--fg)]"
    >
      {/* Top Banner & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#0D9488]">
            Institutional Multi-Agent Control Plane · 68 Responsibilities
          </p>
          <h2 className="mt-0.5 font-display text-xl font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
            Agent Execution, Provider Routing &amp; Cost Governance
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Mandatory financial, evidence, audit, and security validators are strictly locked ON.
            {writeAuthorized
              ? " Verified server admin session active."
              : " Read-only telemetry mode — administrative mutations require verified server-side admin credentials (DSP_ADMIN_API_TOKEN or signed admin JWT)."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex min-h-9 items-center gap-2 rounded-[6px] border border-[#0B1F3A]/20 bg-[var(--surface)] px-3.5 text-xs font-semibold text-[#0B1F3A] transition-colors hover:border-[#0D9488] hover:text-[#0D9488] disabled:opacity-50 dark:border-[var(--border)] dark:text-[var(--fg)]"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
          <span>Refresh Control Plane</span>
        </button>
      </div>

      {!writeAuthorized && !loading ? (
        <div className="flex items-start gap-3 rounded-[6px] border border-[#C9A227]/40 bg-[#C9A227]/8 px-4 py-3 text-xs text-[var(--fg)]">
          <Lock className="mt-0.5 size-4 shrink-0 text-[#C9A227]" aria-hidden />
          <p className="leading-relaxed">
            <strong className="font-semibold">Fail-Closed RBAC Active:</strong> Write actions
            (toggling optional agents, running live single-agent probes, editing model routing or
            research budgets) are enforced server-side on{" "}
            <span className="font-mono">/api/v1/admin/agents/*</span> and remain locked until a
            verified platform administrator token is presented.
          </p>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-[6px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-fg)]"
        >
          {error}
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className={`rounded-[6px] border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === "ok"
              ? "border-[#0D9488]/40 bg-[#0D9488]/10 text-[#0D9488]"
              : "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]"
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {/* KPI Strip — Clean Institutional Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Registered Agents
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0B1F3A] dark:text-[var(--fg)]">
            {data?.summary.total_agents ?? 68}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {data?.summary.mandatory_locked_agents ?? 12} mandatory locked ·{" "}
            {data?.summary.disabled_optional_agents ?? 0} disabled
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Verified Executions
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0D9488]">
            {data?.summary.active_verified_agents ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {data?.summary.total_runs_recorded ?? 0} orchestrator runs
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Blocked / Missing Creds
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#C9A227]">
            {data?.summary.blocked_agents ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {data?.missing_credentials.length ?? 0} env credentials unset
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            AI Token &amp; INR Cost
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0B1F3A] dark:text-[var(--fg)]">
            ₹{(data?.summary.total_ai_cost_inr ?? 0).toFixed(3)}
          </p>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-[var(--muted)]">
            {(data?.summary.total_ai_tokens ?? 0).toLocaleString("en-IN")} est. tokens
          </p>
        </div>
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Incomplete Research
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[var(--fg)]">
            {data?.summary.incomplete_runs_count ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Partial or blocked runs logged
          </p>
        </div>
      </div>

      {/* Providers & Missing Credentials */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <Server className="size-4 text-[#0D9488]" aria-hidden />
              <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                Data Provider Priority &amp; Availability
              </h3>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
              IndiaAPI Primary Routing
            </span>
          </div>
          <div className="mt-3 divide-y divide-[var(--border)]">
            {(data?.providers ?? []).map((p) => (
              <div key={p.id} className="py-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--fg)]">{p.name}</span>
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase tracking-[0.04em] ${
                      p.status === "live_active" ||
                      p.status === "live_verified" ||
                      p.status === "connected"
                        ? "text-[#0D9488]"
                        : p.status === "not_configured"
                          ? "text-[#C9A227]"
                          : "text-[var(--danger-fg)]"
                    }`}
                  >
                    {p.status.replace(/_/g, " ")}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                  {p.detail}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-[#C9A227]" aria-hidden />
              <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                Missing Credentials &amp; Fallback Disclosure
              </h3>
            </div>
            <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
              Zero Secrets Exposed
            </span>
          </div>
          {data?.missing_credentials.length ? (
            <div className="mt-3 divide-y divide-[var(--border)]">
              {data.missing_credentials.map((cred) => (
                <div key={cred.env_var} className="py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                      {cred.env_var}
                    </span>
                    <span className="font-mono text-[10px] text-[#C9A227]">
                      Affects: {cred.affected_agents.join(" · ")}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] font-medium text-[var(--fg)]">{cred.provider}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                    {cred.impact}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 flex items-center gap-2 text-xs text-[#0D9488]">
              <CheckCircle2 className="size-4" aria-hidden />
              <span>All configured external provider credentials are present.</span>
            </div>
          )}
        </div>
      </div>

      {/* IndiaAPI Free Plan & Credit Monitor */}
      {data?.india_api_usage ? (
        <div
          data-testid="india-api-usage-panel"
          className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Server className="size-4 text-[#0D9488]" aria-hidden />
                <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                  IndiaAPI Provider Usage &amp; Quota Governance
                </h3>
                <span className="rounded-[4px] border border-[#0D9488]/30 bg-[#0D9488]/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#0D9488]">
                  {data.india_api_usage.plan_tier} plan
                </span>
                <span
                  className={`rounded-[4px] border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] ${
                    data.india_api_usage.auth_status === "live_verified"
                      ? "border-[#0D9488]/40 bg-[#0D9488]/10 text-[#0D9488]"
                      : data.india_api_usage.auth_status === "not_configured" ||
                          data.india_api_usage.auth_status === "configured_unverified"
                        ? "border-[#C9A227]/40 bg-[#C9A227]/10 text-[#C9A227]"
                        : "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]"
                  }`}
                >
                  {data.india_api_usage.auth_status.replace(/_/g, " ")}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                Endpoint: {data.india_api_usage.base_url} · Auto-Upgrade: Disabled · Plan upgrades
                controlled via INDIANAPI_PLAN_TIER env config
              </p>
            </div>
            <div className="text-right font-mono text-[11px] text-[var(--muted)]">
              <p>
                Last HTTP:{" "}
                <span className="font-semibold text-[var(--fg)]">
                  {data.india_api_usage.last_http_status ?? "—"}
                </span>
              </p>
              <p className="text-[10px]">
                {data.india_api_usage.last_verified_at
                  ? `Verified ${new Date(data.india_api_usage.last_verified_at).toLocaleTimeString()}`
                  : data.india_api_usage.last_checked_at
                    ? `Checked ${new Date(data.india_api_usage.last_checked_at).toLocaleTimeString()}`
                    : "No upstream call yet"}
              </p>
            </div>
          </div>

          {/* 4 Quota & Efficiency KPIs */}
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Daily Credits Remaining
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0B1F3A] dark:text-[var(--fg)]">
                {data.india_api_usage.remaining_daily_credits}{" "}
                <span className="text-xs font-normal text-[var(--muted)]">
                  / {data.india_api_usage.daily_credit_limit}
                </span>
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
                <div
                  className="h-full bg-[#0D9488]"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (data.india_api_usage.requests_made_today /
                          Math.max(1, data.india_api_usage.daily_credit_limit)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
              <p className="mt-1.5 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                {data.india_api_usage.requests_made_today} calls today ·{" "}
                {data.india_api_usage.requests_made_total} session total
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Monthly Quota Remaining
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0B1F3A] dark:text-[var(--fg)]">
                {data.india_api_usage.remaining_monthly_credits}{" "}
                <span className="text-xs font-normal text-[var(--muted)]">
                  / {data.india_api_usage.monthly_credit_limit}
                </span>
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-2)]">
                <div
                  className={`h-full ${
                    data.india_api_usage.quota_exhausted ? "bg-rose-500" : "bg-[#0D9488]"
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (data.india_api_usage.requests_made_month /
                          Math.max(1, data.india_api_usage.monthly_credit_limit)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>
              <p className="mt-1.5 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                {data.india_api_usage.upstream_ratelimit_remaining !== null
                  ? `Upstream header: ${data.india_api_usage.upstream_ratelimit_remaining}/${data.india_api_usage.upstream_ratelimit_limit ?? "?"} left`
                  : `${data.india_api_usage.requests_made_month} calls this month`}
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Credits Saved (Optimization)
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0D9488]">
                {data.india_api_usage.credits_saved_estimate}
              </p>
              <p className="mt-1.5 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                {data.india_api_usage.cache_hits} cache ·{" "}
                {data.india_api_usage.coalesced_duplicates_avoided} coalesced ·{" "}
                {data.india_api_usage.conserved_endpoint_skips} conserved
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[var(--muted)]">
                {data.india_api_usage.cached_symbols_count} symbol(s) cached in memory
              </p>
            </div>

            <div className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Fallback &amp; Freshness TTLs
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#C9A227]">
                {data.india_api_usage.fallback_activations}{" "}
                <span className="text-xs font-normal text-[var(--muted)]">fallbacks</span>
              </p>
              <p className="mt-1.5 font-mono text-[10px] tabular-nums text-[var(--muted)]">
                Quote {Math.round(data.india_api_usage.freshness_policy.quote_ttl_sec / 60)}m ·
                Fundamentals{" "}
                {Math.round(data.india_api_usage.freshness_policy.fundamentals_ttl_sec / 3600)}h ·
                Hist {Math.round(data.india_api_usage.freshness_policy.historical_ttl_sec / 3600)}h
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-[var(--muted)]">
                Quote conserve:{" "}
                {data.india_api_usage.freshness_policy.conserve_quote_refreshes ? "ON" : "OFF"}
              </p>
            </div>
          </div>

          {/* Endpoint Policy & Conservation Breakdown */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                  <th className="py-2 pr-3">Endpoint</th>
                  <th className="px-3 py-2">Policy</th>
                  <th className="px-3 py-2 text-right">Calls</th>
                  <th className="px-3 py-2">Alternative Fallback</th>
                  <th className="py-2 pl-3">Optimization Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.india_api_usage.endpoints.map((ep) => {
                  const basePath = ep.path.split("?")[0] ?? ep.path;
                  const calls = data.india_api_usage?.endpoint_usage?.[basePath] ?? 0;
                  return (
                    <tr key={ep.path} className="text-[11px]">
                      <td className="py-2 pr-3">
                        <p className="font-semibold text-[var(--fg)]">{ep.endpoint}</p>
                        <p className="font-mono text-[10px] text-[var(--muted)]">{ep.path}</p>
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px] font-semibold uppercase">
                        <span
                          className={
                            ep.enabled_under_current_config
                              ? "text-[#0D9488]"
                              : "text-[#C9A227]"
                          }
                        >
                          {ep.enabled_under_current_config ? "Active" : "Conserved (0 credits)"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--fg)]">
                        {calls}
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px] text-[var(--muted)]">
                        {ep.fallback_provider}
                      </td>
                      <td className="py-2 pl-3 text-[var(--muted)]">{ep.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Model Routing & Research Budget Controls */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
            <Cpu className="size-4 text-[#0D9488]" aria-hidden />
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
              AI Model Routing Configuration
            </h3>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Narrative Model
              </span>
              <select
                value={routingDraft.narrative_model}
                onChange={(e) =>
                  setRoutingDraft((prev) => ({ ...prev, narrative_model: e.target.value }))
                }
                disabled={!writeAuthorized || savingConfig}
                className="mt-1 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-xs text-[var(--fg)] disabled:opacity-60"
              >
                {(data?.allowed_models ?? ["gemini-2.5-flash"]).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Copilot Model
              </span>
              <select
                value={routingDraft.copilot_model}
                onChange={(e) =>
                  setRoutingDraft((prev) => ({ ...prev, copilot_model: e.target.value }))
                }
                disabled={!writeAuthorized || savingConfig}
                className="mt-1 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-xs text-[var(--fg)] disabled:opacity-60"
              >
                {(data?.allowed_models ?? ["gemini-2.5-flash"]).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Thinking Level
              </span>
              <select
                value={routingDraft.thinking_level}
                onChange={(e) =>
                  setRoutingDraft((prev) => ({
                    ...prev,
                    thinking_level: e.target.value === "medium" ? "medium" : "low",
                  }))
                }
                disabled={!writeAuthorized || savingConfig}
                className="mt-1 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-xs text-[var(--fg)] disabled:opacity-60"
              >
                <option value="low">low (cost-optimal)</option>
                <option value="medium">medium (deeper synthesis)</option>
              </select>
            </label>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[var(--muted)]">
              Batched synthesis strictly enforces ≤ 4 LLM calls per report.
            </span>
            <button
              type="button"
              onClick={() => void handleSaveModelRouting()}
              disabled={!writeAuthorized || savingConfig}
              className="rounded-[6px] bg-[#0B1F3A] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              Save Routing
            </button>
          </div>
        </div>

        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="size-4 text-[#0D9488]" aria-hidden />
              <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                Research Mode Execution Budgets
              </h3>
            </div>
            <select
              aria-label="Research mode"
              value={selectedBudgetMode}
              onChange={(e) => setSelectedBudgetMode(e.target.value)}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono text-[11px] text-[var(--fg)]"
            >
              {Object.keys(data?.research_mode_budgets ?? { detailed_dsp_analysis: budgetDraft }).map(
                (mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ),
              )}
            </select>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Wall Clock (ms)
              </span>
              <input
                type="number"
                min={5000}
                max={180000}
                step={5000}
                value={budgetDraft.max_wall_clock_ms}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    max_wall_clock_ms: Number(e.target.value),
                  }))
                }
                disabled={!writeAuthorized || savingConfig}
                className="mt-1 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-xs tabular-nums text-[var(--fg)] disabled:opacity-60"
              />
            </label>
            <label className="block text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Max LLM Calls (0–4)
              </span>
              <input
                type="number"
                min={0}
                max={4}
                value={budgetDraft.max_llm_calls}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    max_llm_calls: Number(e.target.value),
                  }))
                }
                disabled={!writeAuthorized || savingConfig}
                className="mt-1 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-xs tabular-nums text-[var(--fg)] disabled:opacity-60"
              />
            </label>
            <label className="block text-xs">
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                Max HTTP Calls
              </span>
              <input
                type="number"
                min={2}
                max={60}
                value={budgetDraft.max_http_calls}
                onChange={(e) =>
                  setBudgetDraft((prev) => ({
                    ...prev,
                    max_http_calls: Number(e.target.value),
                  }))
                }
                disabled={!writeAuthorized || savingConfig}
                className="mt-1 w-full rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 font-mono text-xs tabular-nums text-[var(--fg)] disabled:opacity-60"
              />
            </label>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">
              Max PDF Cap: {(budgetDraft.max_pdf_bytes / 1_000_000).toFixed(1)} MB
            </span>
            <button
              type="button"
              onClick={() => void handleSaveBudget()}
              disabled={!writeAuthorized || savingConfig}
              className="rounded-[6px] bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              Save Budget
            </button>
          </div>
        </div>
      </div>

      {/* 68-Agent Control Registry Table */}
      <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-[var(--muted)]"
                aria-hidden
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search code, agent, provider…"
                className="w-56 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--fg)]"
              />
            </div>
            <select
              aria-label="Filter by domain"
              value={domainFilter}
              onChange={(e) => setDomainFilter(e.target.value)}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
            >
              <option value="all">All Domains ({data?.agents.length ?? 0})</option>
              {Object.entries(DOMAIN_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--fg)]"
            >
              <option value="all">All Statuses</option>
              <option value="active">Executed &amp; Verified</option>
              <option value="blocked">Blocked / Missing Creds</option>
              <option value="mandatory">Mandatory Locked</option>
              <option value="disabled">Disabled Optional</option>
            </select>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="admin-test-ticker" className="font-mono text-[10px] uppercase text-[var(--muted)]">
              Test Ticker
            </label>
            <input
              id="admin-test-ticker"
              type="text"
              value={testTicker}
              onChange={(e) => setTestTicker(e.target.value.toUpperCase())}
              className="w-24 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 font-mono text-xs uppercase text-[var(--fg)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Agent &amp; Responsibility</th>
                <th className="px-3 py-2.5">Activity · Provider</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Success</th>
                <th className="px-3 py-2.5 text-right">Latency (Graph / Stage)</th>
                <th className="px-3 py-2.5 text-right">AI Cost (₹)</th>
                <th className="px-3 py-2.5 text-right">Evidence</th>
                <th className="px-3 py-2.5 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filteredAgents.map((agent) => (
                <tr key={agent.id} className="hover:bg-[var(--surface-2)]/40">
                  <td className="px-3 py-2.5 font-mono font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                    {agent.code}
                  </td>
                  <td className="max-w-[280px] px-3 py-2.5">
                    <p className="font-semibold text-[var(--fg)]">{agent.name}</p>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--muted)]">
                      {agent.responsibility}
                    </p>
                  </td>
                  <td className="max-w-[210px] px-3 py-2.5">
                    <p className="font-mono text-[10px] font-semibold text-[#0D9488]">
                      {ACTIVITY_LABELS[agent.activity_class] ?? agent.activity_class}
                      {agent.uses_llm ? " · LLM" : ""}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                      {agent.stats.last_provider ?? agent.actual_data_provider}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">
                    <span
                      className={
                        agent.stats.last_status === "succeeded"
                          ? "font-semibold text-[#0D9488]"
                          : agent.stats.last_status === "blocked" ||
                              agent.implementation_status === "blocked_missing_provider"
                            ? "font-semibold text-[#C9A227]"
                            : agent.stats.last_status === "failed"
                              ? "font-semibold text-[var(--danger-fg)]"
                              : "text-[var(--muted)]"
                      }
                    >
                      {agent.stats.last_status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {agent.stats.success_rate_pct !== null
                      ? `${agent.stats.success_rate_pct.toFixed(0)}% (${agent.stats.succeeded}/${agent.stats.total_executions})`
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--muted)]">
                    {agent.stats.avg_elapsed_ms !== null
                      ? `${agent.stats.avg_elapsed_ms} ms / ${agent.stats.avg_upstream_ms ?? 0} ms`
                      : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {agent.stats.total_cost_inr > 0
                      ? `₹${agent.stats.total_cost_inr.toFixed(4)}`
                      : "₹0.00"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--muted)]">
                    {agent.stats.evidence_keys_produced}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center justify-end gap-2">
                      {agent.mandatory ? (
                        <span
                          title="Mandatory financial, evidence, audit, or security validator — cannot be disabled"
                          className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-[#0B1F3A] dark:text-[#C9A227]"
                        >
                          <Lock className="size-3" aria-hidden />
                          <span>Locked</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleToggleAgent(agent)}
                          disabled={!writeAuthorized || savingConfig}
                          className={`rounded-[4px] border px-2 py-1 font-mono text-[10px] font-semibold uppercase transition-colors disabled:opacity-40 ${
                            agent.enabled
                              ? "border-[#0D9488]/40 text-[#0D9488] hover:bg-[#0D9488]/10"
                              : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                          }`}
                        >
                          {agent.enabled ? "ON" : "OFF"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTestAgent(agent)}
                        disabled={!writeAuthorized || testingAgentId !== null}
                        title={`Test ${agent.code} on ${testTicker}`}
                        className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--border)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--fg)] hover:border-[#0D9488] hover:text-[#0D9488] disabled:opacity-40"
                      >
                        <Play className="size-2.5" aria-hidden />
                        <span>{testingAgentId === agent.id ? "Running…" : "Test"}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sanitized Single-Agent Test Result Modal / Panel */}
      {testResult ? (
        <div className="rounded-[8px] border border-[#0D9488]/40 bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <Terminal className="size-4 text-[#0D9488]" aria-hidden />
              <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
                Sanitized Execution Trace — {testResult.tested_agent.code} ({testResult.ticker})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setTestResult(null)}
              aria-label="Close trace panel"
              className="rounded p-1 text-[var(--muted)] hover:text-[var(--fg)]"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          <pre className="mt-3 max-h-72 overflow-auto rounded-[6px] bg-[#0B1F3A] p-3.5 font-mono text-[11px] leading-relaxed text-slate-100">
            {JSON.stringify(
              {
                agent: testResult.tested_agent,
                ticker: testResult.ticker,
                asset_class: testResult.asset_class,
                result: testResult.result,
                produced_evidence_preview: testResult.produced_evidence_preview,
              },
              null,
              2,
            )}
          </pre>
        </div>
      ) : null}

      {/* Recent Sanitized Traces & Incomplete Research Review */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h3 className="border-b border-[var(--border)] pb-3 text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
            Recent Sanitized Agent Traces
          </h3>
          {data?.recent_traces.length ? (
            <div className="mt-3 max-h-64 divide-y divide-[var(--border)] overflow-y-auto">
              {data.recent_traces.slice(0, 15).map((t) => (
                <div key={t.trace_id} className="py-2 text-xs">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-[var(--fg)]">
                      {t.code} · {t.symbol}
                    </span>
                    <span
                      className={
                        t.status === "succeeded"
                          ? "text-[#0D9488]"
                          : t.status === "blocked"
                            ? "text-[#C9A227]"
                            : "text-[var(--danger-fg)]"
                      }
                    >
                      {t.status} · {t.elapsed_ms}ms
                      {t.upstream_stage_ms > 0 ? ` (stage ${t.upstream_stage_ms}ms)` : ""}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                    {t.provider_used ?? "internal"}
                    {t.produced_keys.length > 0 ? ` · keys: ${t.produced_keys.join(", ")}` : ""}
                    {t.reason ? ` · ${t.reason}` : ""}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[var(--muted)]">
              No live executions recorded yet in this server process.
            </p>
          )}
        </div>

        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
            <AlertTriangle className="size-4 text-[#C9A227]" aria-hidden />
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-[var(--fg)]">
              Incomplete &amp; Partially Blocked Research Runs
            </h3>
          </div>
          {data?.incomplete_research.length ? (
            <div className="mt-3 max-h-64 divide-y divide-[var(--border)] overflow-y-auto">
              {data.incomplete_research.map((run) => (
                <div key={run.run_id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="font-semibold text-[var(--fg)]">
                      {run.symbol} ({run.asset_class})
                    </span>
                    <span className="text-[#C9A227]">
                      {run.agents_succeeded}/{run.applicable_agents} ok · {run.agents_blocked} blocked
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-[var(--muted)]">
                    Mode: {run.research_mode} · Failed: {run.agents_failed} · Skipped:{" "}
                    {run.agents_skipped} · {run.started_at}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[var(--muted)]">
              No incomplete or partially blocked research runs recorded yet.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
