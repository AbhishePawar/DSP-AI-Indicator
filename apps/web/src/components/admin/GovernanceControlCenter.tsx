"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCheck2,
  FileSearch,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/lib/auth/AuthProvider";

type AgentInventoryItem = {
  agent_code: string;
  agent_id: string;
  agent_name: string;
  domain: string;
  source_file: string;
  classification: string;
  execution_status: string;
  connected_providers: string[];
  failure_reason: string | null;
  last_successful_execution: string | null;
  contributes_to_final_report: boolean;
  estimated_api_consumption: {
    india_api_credits_per_run: number;
    llm_calls_per_run: number;
  };
};

type AgentInventoryPayload = {
  total_agents: number;
  report_contributing_agents: number;
  classification_counts: Record<string, number>;
  agents: AgentInventoryItem[];
};

type ReviewQueueItem = {
  queue_id: string;
  filing: {
    filing_id: string;
    symbol: string;
    company_name: string;
    financial_period: string;
    period_type: string;
    consolidation_basis: string;
    document_url: string;
  };
  release: {
    status: "pending_review" | "approved" | "rejected" | "revoked";
    rationale: string;
    permissions: {
      internal_research: boolean;
      financial_calculation: boolean;
      customer_display: boolean;
      valuation: boolean;
      investment_recommendation: boolean;
    };
  };
  verification: { passed: boolean; rejections: string[] };
  conflicts_detected: Array<{
    metric_key: string;
    india_api_value: number | null;
    document_value: number | null;
    variance_pct: number | null;
    note: string;
  }>;
};

type AuditLogRow = {
  audit_id: string;
  symbol: string;
  action: string;
  actor: string;
  previous_status: string | null;
  new_status: string;
  rationale: string;
  recorded_at: string;
};

type GovernancePayload = {
  python_backend: {
    configured: boolean;
    connected: boolean;
    execution_layer: string;
    detail: string;
  };
  india_api: {
    configured: boolean;
    enabled: boolean;
    access_authorized: boolean;
    plan_tier: string;
    quota_source: string;
    usage: {
      requests_made_today: number;
      daily_credit_limit: number;
      requests_made_month: number;
      monthly_credit_limit: number;
      credits_saved_estimate: number;
      cached_symbols_count: number;
    };
  };
  database_and_storage: {
    postgres_configured: boolean;
    object_storage_configured: boolean;
    temporary_cache_max_hours: number;
    durable_migration_ready: boolean;
    durable_tables_defined: number;
    migration_file: string;
    india_api_cached_symbols: number;
  };
  source_utilization_pct: {
    sample_size: number;
    indianapi_in_pct: number;
    screener_in_pct: number;
    verified_documents_pct: number;
  };
  recent_securities: Array<{
    symbol: string;
    company_name: string;
    asset_class: string;
    recorded_at: string;
    overall_reconciliation: string;
    verified_sections: number;
    provisional_sections: number;
    unavailable_sections: number;
    providers_responded: string[];
  }>;
  review_queue: ReviewQueueItem[];
  audit_history: AuditLogRow[];
};

type SecurityDiagnosticPayload = {
  symbol: string;
  found_in_cache: boolean;
  note: string;
  dossier: {
    symbol: string;
    company_name: string;
    asset_class: string;
    recorded_at: string;
    providers_responded: string[];
    documents_discovered_count: number;
    documents_verified_count: number;
    document_titles: Array<{ title: string; status: string; agency_or_source: string }>;
    agents_executed_count: number;
    agents_succeeded_count: number;
    agents_failed_or_blocked: Array<{
      code: string;
      agent_id: string;
      status: string;
      reason: string | null;
    }>;
    calculations_succeeded: string[];
    calculations_unavailable: string[];
    india_api_field_matrix: {
      total_received_fields: number;
      utilized_count: number;
      unused_count: number;
      rejected_count: number;
      rows: Array<{ field_name: string; domain: string; status: string; reason: string }>;
    };
    financial_reconciliation: {
      overall_status: string;
      status_counts: Record<string, number>;
      material_conflicts: Array<{
        metric_key: string;
        india_api_value: number | null;
        independent_value: number | null;
        percentage_difference: number | null;
        explanation: string;
      }>;
      permissions: Record<string, boolean>;
    };
    seventeen_section_matrix: {
      verified_sections: number;
      provisional_sections: number;
      unavailable_sections: number;
      unsupported_sections: number;
      sections: Array<{
        section_number: number;
        section_title: string;
        verification_status: string;
        incomplete_reason: string | null;
      }>;
    };
  } | null;
};

export function GovernanceControlCenter({
  mode,
}: {
  mode: "diagnostics" | "evidence" | "registry";
}) {
  const { session } = useAuth();
  const [governance, setGovernance] = useState<GovernancePayload | null>(null);
  const [registry, setRegistry] = useState<AgentInventoryPayload | null>(null);
  const [searchSymbol, setSearchSymbol] = useState("TCS");
  const [diagnostic, setDiagnostic] = useState<SecurityDiagnosticPayload | null>(null);
  const [rationale, setRationale] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const token = session?.accessToken;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [session?.accessToken]);

  const loadGovernance = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [govRes, regRes] = await Promise.all([
        fetch("/api/v1/admin/control-plane/governance", { headers: authHeaders() }),
        fetch("/api/v1/admin/control-plane/registry", { headers: authHeaders() }),
      ]);
      if (!govRes.ok) {
        const body = (await govRes.json().catch(() => ({}))) as { detail?: string };
        throw new Error(body.detail || `Governance endpoint returned HTTP ${govRes.status}`);
      }
      setGovernance((await govRes.json()) as GovernancePayload);
      if (regRes.ok) {
        setRegistry((await regRes.json()) as AgentInventoryPayload);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load governance telemetry.");
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const inspectSecurity = useCallback(
    async (sym: string) => {
      const clean = sym.trim().toUpperCase();
      if (!clean) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/v1/admin/control-plane/security-diagnostic?symbol=${encodeURIComponent(clean)}`,
          { headers: authHeaders() },
        );
        const data = (await res.json()) as SecurityDiagnosticPayload & { detail?: string; error?: string };
        if (!res.ok) {
          throw new Error(data.detail || data.error || `Diagnostic lookup failed (HTTP ${res.status})`);
        }
        setDiagnostic(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Security diagnostic lookup failed.");
      } finally {
        setLoading(false);
      }
    },
    [authHeaders],
  );

  const submitReviewAction = useCallback(
    async (queueId: string, action: "approve" | "reject" | "revoke") => {
      const reason = rationale.trim() || `Administrator ${action} decision via Control Centre.`;
      setError(null);
      setActionMessage(null);
      try {
        const res = await fetch("/api/v1/admin/evidence/review", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...authHeaders(),
          },
          body: JSON.stringify({
            queue_id: queueId,
            action,
            rationale: reason,
            reviewer_id: session?.subject || "platform_admin",
            reviewer_email: session?.email || "admin@dspaiindicator.com",
          }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `Review action failed (HTTP ${res.status})`);
        }
        setActionMessage(`Recorded governed '${action}' action for ${queueId}.`);
        setRationale("");
        await loadGovernance();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to record review action.");
      }
    },
    [authHeaders, loadGovernance, rationale, session],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadGovernance();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadGovernance]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--fg)]">
            {mode === "diagnostics"
              ? "Security-Specific Diagnostic Inspector"
              : mode === "evidence"
                ? "Document Verification Queue & Reconciliation Governance"
                : "68-Agent Machine-Readable Registry & Storage Health"}
          </h2>
          <p className="text-xs text-[var(--muted)]">
            Live server-owned governance state. Secret credentials are never exposed to browser clients.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadGovernance()}
          disabled={loading}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-60"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
          <span>Sync State</span>
        </button>
      </div>

      {error ? (
        <div role="alert" className="rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3.5 text-xs text-[var(--danger-fg)]">
          {error}
        </div>
      ) : null}

      {actionMessage ? (
        <div className="rounded-[8px] border border-[var(--border)] bg-[var(--success-bg)] p-3.5 text-xs font-medium text-[var(--success-fg)]">
          {actionMessage}
        </div>
      ) : null}

      {mode === "diagnostics" && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void inspectSecurity(searchSymbol);
            }}
            className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="text"
                value={searchSymbol}
                onChange={(e) => setSearchSymbol(e.target.value)}
                placeholder="Search security symbol (e.g. TCS, INFY, HDFCBANK, PGINVIT, AAPL)"
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] py-2 pl-9 pr-3 text-xs text-[var(--fg)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] hover:opacity-90 disabled:opacity-60"
            >
              <FileSearch className="size-3.5" aria-hidden />
              <span>Inspect Security</span>
            </button>
          </form>

          {diagnostic ? (
            diagnostic.dossier ? (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="dsp-card">
                    <p className="section-label">Security &amp; Providers</p>
                    <p className="text-sm font-bold text-[var(--fg)]">
                      {diagnostic.dossier.symbol} · {diagnostic.dossier.asset_class}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                      {diagnostic.dossier.providers_responded.join(", ") || "None"}
                    </p>
                  </div>
                  <div className="dsp-card">
                    <p className="section-label">IndiaAPI Field Matrix</p>
                    <p className="stat-value text-[var(--fg)]">
                      {diagnostic.dossier.india_api_field_matrix.utilized_count}/
                      {diagnostic.dossier.india_api_field_matrix.total_received_fields}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">
                      Unused: {diagnostic.dossier.india_api_field_matrix.unused_count} · Rejected:{" "}
                      {diagnostic.dossier.india_api_field_matrix.rejected_count}
                    </p>
                  </div>
                  <div className="dsp-card">
                    <p className="section-label">Documents &amp; Agents</p>
                    <p className="stat-value text-[var(--accent)]">
                      {diagnostic.dossier.agents_succeeded_count}/{diagnostic.dossier.agents_executed_count}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">
                      Docs verified: {diagnostic.dossier.documents_verified_count}/
                      {diagnostic.dossier.documents_discovered_count}
                    </p>
                  </div>
                  <div className="dsp-card">
                    <p className="section-label">Reconciliation &amp; 17 Sections</p>
                    <p className="text-sm font-bold text-[var(--fg)]">
                      {diagnostic.dossier.financial_reconciliation.overall_status}
                    </p>
                    <p className="mt-1 text-[11px] text-[var(--muted)]">
                      Verified: {diagnostic.dossier.seventeen_section_matrix.verified_sections} · Provisional:{" "}
                      {diagnostic.dossier.seventeen_section_matrix.provisional_sections} · Unavailable:{" "}
                      {diagnostic.dossier.seventeen_section_matrix.unavailable_sections}
                    </p>
                  </div>
                </div>

                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    17-Section Completeness &amp; Incomplete Reasons
                  </h3>
                  <div className="mt-3 divide-y divide-[var(--border)]">
                    {diagnostic.dossier.seventeen_section_matrix.sections.map((sec) => (
                      <div key={sec.section_number} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
                        <div>
                          <span className="font-mono font-semibold text-[var(--fg)]">
                            #{sec.section_number} {sec.section_title}
                          </span>
                          {sec.incomplete_reason ? (
                            <p className="mt-0.5 text-[11px] text-[var(--muted)]">{sec.incomplete_reason}</p>
                          ) : null}
                        </div>
                        <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 font-mono text-[10px] uppercase text-[var(--fg)]">
                          {sec.verification_status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 text-xs text-[var(--muted)]">
                {diagnostic.note}
              </div>
            )
          ) : null}
        </div>
      )}

      {mode === "evidence" && (
        <div className="space-y-4">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="size-4 text-[var(--accent)]" aria-hidden />
                <h3 className="text-sm font-bold text-[var(--fg)]">
                  Governed Evidence Approval Queue ({governance?.review_queue.length ?? 0})
                </h3>
              </div>
              <input
                type="text"
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                placeholder="Mandatory audit rationale for approve / reject / revoke…"
                className="min-w-[260px] rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--fg)]"
              />
            </div>

            {governance?.review_queue.length ? (
              <div className="divide-y divide-[var(--border)]">
                {governance.review_queue.map((item) => (
                  <div key={item.queue_id} className="space-y-2 py-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[var(--fg)]">
                          {item.filing.symbol} — {item.filing.company_name} ({item.filing.financial_period},{" "}
                          {item.filing.period_type}, {item.filing.consolidation_basis})
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--muted)]">{item.release.rationale}</p>
                      </div>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 font-mono text-[10px] uppercase text-[var(--fg)]">
                        {item.release.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void submitReviewAction(item.queue_id, "approve")}
                        className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--success-fg)]"
                      >
                        <CheckCircle2 className="size-3.5" aria-hidden /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void submitReviewAction(item.queue_id, "reject")}
                        className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--danger-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--danger-fg)]"
                      >
                        <XCircle className="size-3.5" aria-hidden /> Reject
                      </button>
                      {item.release.status === "approved" && (
                        <button
                          type="button"
                          onClick={() => void submitReviewAction(item.queue_id, "revoke")}
                          className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--warning-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--warning-fg)]"
                        >
                          <RotateCcw className="size-3.5" aria-hidden /> Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--muted)]">
                No documents currently queued for manual review. Enqueued filings and reconciliation conflicts appear here for governed approval.
              </p>
            )}
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Immutable Governance Audit History ({governance?.audit_history.length ?? 0})
            </h3>
            {governance?.audit_history.length ? (
              <div className="mt-2 divide-y divide-[var(--border)] text-xs">
                {governance.audit_history.slice(0, 12).map((row) => (
                  <div key={row.audit_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <span className="font-mono font-semibold text-[var(--fg)]">
                        [{row.symbol}] {row.action.toUpperCase()}
                      </span>{" "}
                      <span className="text-[var(--muted)]">by {row.actor} — {row.rationale}</span>
                    </div>
                    <span className="font-mono text-[10px] text-[var(--muted)]">{row.recorded_at}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--muted)]">No governance review actions recorded in this session yet.</p>
            )}
          </div>
        </div>
      )}

      {mode === "registry" && (
        <div className="space-y-4">
          {governance && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="dsp-card">
                <p className="section-label">IndiaAPI Free Plan Ledger</p>
                <p className="stat-value text-[var(--fg)]">
                  {governance.india_api.usage.requests_made_today}/
                  {governance.india_api.usage.daily_credit_limit}
                </p>
                <p className="mt-1 text-[11px] text-[var(--muted)]">
                  Saved: {governance.india_api.usage.credits_saved_estimate} · Source:{" "}
                  {governance.india_api.quota_source}
                </p>
              </div>
              <div className="dsp-card">
                <p className="section-label">Durable PostgreSQL Storage</p>
                <p className="text-sm font-bold text-[var(--fg)]">
                  {governance.database_and_storage.durable_tables_defined} Tables Ready
                </p>
                <p className="mt-1 text-[11px] text-[var(--muted)]">
                  Temp cache ≤{governance.database_and_storage.temporary_cache_max_hours}h · DB:{" "}
                  {governance.database_and_storage.postgres_configured ? "Configured" : "Migration Ready"}
                </p>
              </div>
              <div className="dsp-card">
                <p className="section-label">Python FastAPI Backend</p>
                <p className="text-sm font-bold text-[var(--fg)]">
                  {governance.python_backend.connected ? "Connected" : "Fallback Active"}
                </p>
                <p className="mt-1 text-[11px] text-[var(--muted)]">
                  Layer: {governance.python_backend.execution_layer}
                </p>
              </div>
              <div className="dsp-card">
                <p className="section-label">Source Utilization</p>
                <p className="text-sm font-bold text-[var(--accent)]">
                  IndiaAPI {governance.source_utilization_pct.indianapi_in_pct}% · Docs{" "}
                  {governance.source_utilization_pct.verified_documents_pct}%
                </p>
                <p className="mt-1 text-[11px] text-[var(--muted)]">
                  Sample: {governance.source_utilization_pct.sample_size} recent analyses
                </p>
              </div>
            </div>
          )}

          {registry && (
            <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-4">
                <div className="flex items-center gap-2">
                  <Database className="size-4 text-[var(--accent)]" aria-hidden />
                  <h3 className="text-sm font-bold text-[var(--fg)]">
                    Complete {registry.total_agents}-Agent Inventory ({registry.report_contributing_agents} Report-Contributing)
                  </h3>
                </div>
                <div className="flex flex-wrap gap-2 font-mono text-[10px]">
                  {Object.entries(registry.classification_counts)
                    .filter(([, count]) => count > 0)
                    .map(([cls, count]) => (
                      <span
                        key={cls}
                        className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-[var(--fg)]"
                      >
                        {cls}: {count}
                      </span>
                    ))}
                </div>
              </div>
              <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                    <th className="px-3 py-2.5">Code / Agent</th>
                    <th className="px-3 py-2.5">Classification</th>
                    <th className="px-3 py-2.5">Providers</th>
                    <th className="px-3 py-2.5">API Cost</th>
                    <th className="px-3 py-2.5">Report</th>
                    <th className="px-3 py-2.5">Runtime Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {registry.agents.map((a) => (
                    <tr key={a.agent_id}>
                      <td className="px-3 py-2">
                        <p className="font-mono font-semibold text-[var(--fg)]">
                          {a.agent_code} · {a.agent_name}
                        </p>
                        <p className="font-mono text-[10px] text-[var(--muted)]">{a.source_file}</p>
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px]">
                        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5">
                          {a.classification === "implemented_runtime_verified" ? (
                            <ShieldCheck className="size-3 text-[var(--success-fg)]" aria-hidden />
                          ) : (
                            <AlertTriangle className="size-3 text-[var(--warning-fg)]" aria-hidden />
                          )}
                          {a.classification}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[var(--muted)]">
                        {a.connected_providers.join(", ")}
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px] text-[var(--muted)]">
                        IA:{a.estimated_api_consumption.india_api_credits_per_run} · LLM:
                        {a.estimated_api_consumption.llm_calls_per_run}
                      </td>
                      <td className="px-3 py-2 font-mono text-[10px]">
                        {a.contributes_to_final_report ? "Yes" : "Ops"}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[var(--muted)]">
                        {a.failure_reason ?? "Runtime verified"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
