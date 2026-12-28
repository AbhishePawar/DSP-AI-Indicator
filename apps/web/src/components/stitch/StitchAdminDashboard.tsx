"use client";

import {
  Activity,
  Bot,
  CheckCircle2,
  ClipboardList,
  Database,
  FileCheck2,
  FileSearch,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { AgentManagementDashboard } from "@/components/admin/AgentManagementDashboard";
import { GovernanceControlCenter } from "@/components/admin/GovernanceControlCenter";
import { api } from "@/lib/api/client";
import { PRODUCT_EDITIONS } from "@/lib/commercial/editions";

type HealthSummary = {
  status: string;
  platformVersion: string;
  pipelineVersion: string;
  checks: Array<{ name: string; status: string; message?: string }>;
};

type ProviderRecord = {
  id: string;
  name: string;
  category: string;
  status: "active" | "requires_config" | "intentionally_disabled";
  note: string;
};

const PROVIDER_REGISTRY: ProviderRecord[] = [
  {
    id: "fred",
    name: "FRED Macro Data",
    category: "Macroeconomic Series",
    status: "active",
    note: "Configured macro provider for inflation, yields, and GDP indicators.",
  },
  {
    id: "market_quote",
    name: "Authenticated Live Market Quote Provider",
    category: "Equities & Market Quotes",
    status: "requires_config",
    note: "Requires DSP_MARKET_QUOTE_API_KEY and DSP_MARKET_QUOTE_BASE_URL on FastAPI production host (P1-03).",
  },
  {
    id: "upstox",
    name: "Upstox Broker Feed",
    category: "Broker / Market Feed",
    status: "intentionally_disabled",
    note: "Intentionally disabled per platform policy. Do not reactivate without operator approval.",
  },
];

export function StitchAdminDashboard() {
  const [activeTab, setActiveTab] = useState<
    "agents" | "diagnostics" | "evidence" | "registry" | "providers" | "health" | "plans" | "governance"
  >("agents");
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.health();
      setHealth({
        status: res.status || "unknown",
        platformVersion: res.platform_version || "unknown",
        pipelineVersion: res.pipeline_version || "unknown",
        checks: Array.isArray(res.checks)
          ? res.checks.map((c) => ({
              name: String(c.name ?? "check"),
              status: String(c.status ?? "unknown"),
              message: c.message ? String(c.message) : undefined,
            }))
          : [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load backend health telemetry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <div data-testid="stitch-admin-dashboard" className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <p className="section-label">Platform Administration · Control Plane</p>
          <h1 className="font-display text-[30px] font-semibold leading-tight text-[var(--fg)]">
            Admin Dashboard &amp; API Provider Management
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Live health diagnostics, provider compliance registry, authoritative plan matrix, and RBAC governance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHealth()}
          disabled={loading}
          className="inline-flex min-h-10 items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)] disabled:opacity-60"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden />
          <span>Refresh Telemetry</span>
        </button>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="dsp-card">
          <p className="section-label">Backend Health</p>
          <p className="stat-value text-[var(--fg)]">{health?.status ?? "Checking…"}</p>
          <p className="mt-1 font-mono text-xs text-[var(--muted)]">
            Platform {health?.platformVersion ?? "—"}
          </p>
        </div>
        <div className="dsp-card">
          <p className="section-label">Pipeline Version</p>
          <p className="stat-value text-[var(--accent)]">{health?.pipelineVersion ?? "—"}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">Authoritative research engine</p>
        </div>
        <div className="dsp-card">
          <p className="section-label">Provider Registry</p>
          <p className="stat-value text-[var(--fg)]">{PROVIDER_REGISTRY.length}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">1 active · 1 pending config · 1 disabled</p>
        </div>
        <div className="dsp-card">
          <p className="section-label">Commercial Editions</p>
          <p className="stat-value text-[var(--fg)]">{PRODUCT_EDITIONS.length}</p>
          <p className="mt-1 text-xs text-[var(--muted)]">Synchronized single source of truth</p>
        </div>
      </div>

      <div role="tablist" aria-label="Admin sections" className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-2">
        {(
          [
            { id: "agents", label: "Agent Control Plane", icon: Bot },
            { id: "diagnostics", label: "Security Diagnostics", icon: FileSearch },
            { id: "evidence", label: "Evidence & Review Queue", icon: FileCheck2 },
            { id: "registry", label: "68-Agent Registry & Storage", icon: ClipboardList },
            { id: "providers", label: "API Providers", icon: KeyRound },
            { id: "health", label: "Health Checks", icon: Activity },
            { id: "plans", label: "Authoritative Plans", icon: Database },
            { id: "governance", label: "RBAC Governance", icon: Users },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-3.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
              activeTab === id
                ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                : "border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
            }`}
          >
            <Icon className="size-3.5" aria-hidden />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {error ? (
        <div role="alert" className="rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger-fg)]">
          {error}
        </div>
      ) : null}

      {activeTab === "agents" && <AgentManagementDashboard />}
      {activeTab === "diagnostics" && <GovernanceControlCenter mode="diagnostics" />}
      {activeTab === "evidence" && <GovernanceControlCenter mode="evidence" />}
      {activeTab === "registry" && <GovernanceControlCenter mode="registry" />}

      {activeTab === "providers" && (
        <div className="space-y-3">
          {PROVIDER_REGISTRY.map((provider) => (
            <div
              key={provider.id}
              className="flex flex-wrap items-start justify-between gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Server className="size-4 text-[var(--accent)]" aria-hidden />
                  <h2 className="text-sm font-bold text-[var(--fg)]">{provider.name}</h2>
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                    {provider.category}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">{provider.note}</p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[11px] font-semibold ${
                  provider.status === "active"
                    ? "bg-[var(--success-bg)] text-[var(--success-fg)]"
                    : provider.status === "requires_config"
                      ? "bg-[var(--warning-bg)] text-[var(--warning-fg)]"
                      : "bg-[var(--danger-bg)] text-[var(--danger-fg)]"
                }`}
              >
                {provider.status === "active" ? (
                  <CheckCircle2 className="size-3.5" aria-hidden />
                ) : (
                  <XCircle className="size-3.5" aria-hidden />
                )}
                <span>
                  {provider.status === "active"
                    ? "Active"
                    : provider.status === "requires_config"
                      ? "Config Required (P1-03)"
                      : "Intentionally Disabled"}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      {activeTab === "health" && (
        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-sm font-bold text-[var(--fg)]">Live Backend Health Checks</h2>
          {health?.checks.length ? (
            <div className="mt-4 divide-y divide-[var(--border)]">
              {health.checks.map((check) => (
                <div key={check.name} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                  <div>
                    <p className="font-mono font-semibold text-[var(--fg)]">{check.name}</p>
                    {check.message ? <p className="mt-0.5 text-[var(--muted)]">{check.message}</p> : null}
                  </div>
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 font-mono uppercase text-[var(--fg)]">
                    {check.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[var(--muted)]">No individual subsystem health checks returned.</p>
          )}
        </div>
      )}

      {activeTab === "plans" && (
        <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                <th className="px-4 py-3">Edition</th>
                <th className="px-4 py-3">Monthly (INR)</th>
                <th className="px-4 py-3">Annual (INR)</th>
                <th className="px-4 py-3">Analyses / Mo</th>
                <th className="px-4 py-3">Exports / Mo</th>
                <th className="px-4 py-3">Seats</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {PRODUCT_EDITIONS.map((edition) => (
                <tr key={edition.id}>
                  <td className="px-4 py-3 font-semibold text-[var(--fg)]">{edition.name}</td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    {edition.monthlyPriceInr === null ? "Custom" : `₹${edition.monthlyPriceInr.toLocaleString("en-IN")}`}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">
                    {edition.annualPriceInr === null ? "Custom" : `₹${edition.annualPriceInr.toLocaleString("en-IN")}`}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums">{String(edition.analysesPerMonth)}</td>
                  <td className="px-4 py-3 font-mono tabular-nums">{String(edition.exportsPerMonth)}</td>
                  <td className="px-4 py-3 font-mono tabular-nums">{String(edition.seatsIncluded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === "governance" && (
        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3 text-xs text-[var(--muted)]">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg)]">
            <ShieldCheck className="size-4 text-[var(--accent)]" aria-hidden />
            <span>Fail-Closed RBAC Policy Active</span>
          </div>
          <p>
            Administrative surfaces (<span className="font-mono">/admin</span>, <span className="font-mono">/ops</span>,{" "}
            <span className="font-mono">/saas</span>, <span className="font-mono">/control-center</span>,{" "}
            <span className="font-mono">/portal</span>) require verified platform administrator roles.
            Paid subscription plans and preview sessions cannot access these control planes.
          </p>
        </div>
      )}
    </div>
  );
}
