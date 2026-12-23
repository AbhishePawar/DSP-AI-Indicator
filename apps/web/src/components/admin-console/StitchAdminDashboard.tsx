"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CreditCard,
  Database,
  FileText,
  KeyRound,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
} from "lucide-react";

import { PRODUCT_EDITIONS } from "@/lib/commercial/editions";
import { env } from "@/lib/env";

type AdminTab =
  | "overview"
  | "providers"
  | "users"
  | "plans"
  | "publications"
  | "audit"
  | "health";

type EndpointProbe = {
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
  detail: string;
};

const TABS: readonly { id: AdminTab; label: string; icon: typeof Activity }[] = [
  { id: "overview", label: "Platform Overview", icon: Activity },
  { id: "providers", label: "API Providers", icon: KeyRound },
  { id: "users", label: "Users & Roles", icon: Users },
  { id: "plans", label: "Plans & Quotas", icon: CreditCard },
  { id: "publications", label: "Research Blog CMS", icon: FileText },
  { id: "audit", label: "Audit & Security", icon: ShieldCheck },
  { id: "health", label: "Infra & Dependencies", icon: Server },
];

async function probeAdminEndpoint(path: string): Promise<EndpointProbe> {
  try {
    const res = await fetch(`${env.apiBaseUrl}${path}`, {
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: json,
        detail:
          (typeof json?.detail === "string" && json.detail) ||
          (typeof json?.message === "string" && json.message) ||
          `Backend returned HTTP ${res.status}`,
      };
    }
    return {
      ok: true,
      status: res.status,
      data: json,
      detail: "Connected",
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      detail: err instanceof Error ? err.message : "Network error",
    };
  }
}

export function StitchAdminDashboard() {
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [healthProbe, setHealthProbe] = useState<EndpointProbe | null>(null);
  const [providersProbe, setProvidersProbe] = useState<EndpointProbe | null>(null);
  const [opsProbe, setOpsProbe] = useState<EndpointProbe | null>(null);
  const [usersProbe, setUsersProbe] = useState<EndpointProbe | null>(null);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    const [health, providers, ops, users] = await Promise.all([
      probeAdminEndpoint("/health"),
      probeAdminEndpoint("/admin/providers"),
      probeAdminEndpoint("/ops/dashboard"),
      probeAdminEndpoint("/admin/users"),
    ]);
    setHealthProbe(health);
    setProvidersProbe(providers);
    setOpsProbe(ops);
    setUsersProbe(users);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  return (
    <div data-testid="stitch-admin-dashboard" className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--dsp-gold)]/40 bg-[var(--dsp-gold-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#8A6D22] dark:text-[#EAC166]">
            PLATFORM GOVERNANCE
          </span>
          <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            Admin Dashboard &amp; API Provider Management
          </h1>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            Live backend telemetry, provider registry, RBAC user governance, and
            authoritative commercial plans. Display-only when administrative APIs are offline.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshAll()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-[13px] font-bold text-[var(--fg)] transition-colors hover:border-[var(--accent)] disabled:opacity-60"
        >
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} aria-hidden />
          Refresh Status
        </button>
      </header>

      {/* Module Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Admin console modules"
        className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-bold transition-colors ${
                active
                  ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                  : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--fg)]"
              }`}
            >
              <Icon className="size-3.5" aria-hidden />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Overview & Health Summary */}
      {(activeTab === "overview" || activeTab === "health") && (
        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Backend Health
              </span>
              <Database className="size-4 text-[var(--accent)]" aria-hidden />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-[var(--fg)]">
              {healthProbe?.ok ? "Reachable" : `HTTP ${healthProbe?.status ?? "—"}`}
            </p>
            <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
              {healthProbe?.detail || "Checking /api/v1/health…"}
            </p>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Provider Registry
              </span>
              <KeyRound className="size-4 text-[var(--accent)]" aria-hidden />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-[var(--fg)]">
              {providersProbe?.ok ? "Live" : "Requires Prod Auth"}
            </p>
            <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
              {providersProbe?.detail || "Probing /api/v1/admin/providers…"}
            </p>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Operations Telemetry
              </span>
              <Server className="size-4 text-[var(--accent)]" aria-hidden />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-[var(--fg)]">
              {opsProbe?.ok ? "Active" : "Unavailable"}
            </p>
            <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
              {opsProbe?.detail || "Probing /api/v1/ops/dashboard…"}
            </p>
          </div>
        </section>
      )}

      {/* API Providers Governance (Never reactivates Upstox) */}
      {activeTab === "providers" && (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                Data &amp; AI Provider Configuration
              </h2>
              <p className="text-[13px] text-[var(--muted-foreground)]">
                Secrets are stored exclusively on the FastAPI server environment. Intentionally disabled providers remain inactive.
              </p>
            </div>
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1 font-mono text-[11px] text-[var(--muted-foreground)]">
              Server-side secrets only
            </span>
          </div>
          <div className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-low)] p-4 text-[13px] text-[var(--fg)]">
            {providersProbe?.ok ? (
              <pre className="overflow-x-auto font-mono text-[12px]">
                {JSON.stringify(providersProbe.data, null, 2)}
              </pre>
            ) : (
              <p className="text-[var(--muted-foreground)]">
                Live provider registry unavailable from current session:{" "}
                <span className="font-mono text-[var(--fg)]">
                  {providersProbe?.detail}
                </span>
              </p>
            )}
          </div>
        </section>
      )}

      {/* Users & Roles */}
      {activeTab === "users" && (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-3">
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            Users &amp; RBAC Governance
          </h2>
          <p className="text-[13px] text-[var(--muted-foreground)]">
            {usersProbe?.ok
              ? "Connected to /api/v1/admin/users."
              : `Administrative directory unavailable: ${usersProbe?.detail ?? "Waiting for response."}`}
          </p>
        </section>
      )}

      {/* Authoritative Commercial Plans */}
      {activeTab === "plans" && (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              Authoritative Subscription Plans
            </h2>
            <p className="text-[13px] text-[var(--muted-foreground)]">
              Synchronized with the public pricing catalog (PRODUCT_EDITIONS). Paid plans never grant platform admin privileges.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {PRODUCT_EDITIONS.map((edition) => (
              <div
                key={edition.id}
                className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-low)] p-4"
              >
                <p className="font-display text-lg font-bold text-[var(--fg)]">
                  {edition.name}
                </p>
                <p className="mt-1 font-mono text-xl font-bold text-[var(--accent)]">
                  {edition.monthlyPriceInr === null
                    ? "Custom"
                    : edition.monthlyPriceInr === 0
                      ? "₹0 / mo"
                      : `₹${edition.monthlyPriceInr.toLocaleString("en-IN")} / mo`}
                </p>
                <p className="mt-1 font-mono text-[11px] text-[var(--muted-foreground)]">
                  Annual:{" "}
                  {edition.annualPriceInr === null
                    ? "Contracted"
                    : edition.annualPriceInr === 0
                      ? "₹0 / yr"
                      : `₹${edition.annualPriceInr.toLocaleString("en-IN")} / yr`}
                </p>
                <p className="mt-2 text-[12px] text-[var(--muted-foreground)]">
                  Analyses/mo: {String(edition.analysesPerMonth)} · Exports/mo:{" "}
                  {String(edition.exportsPerMonth)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Publications CMS & Audit */}
      {(activeTab === "publications" || activeTab === "audit") && (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-3">
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            {activeTab === "publications"
              ? "Public Research Blog Editorial Pipeline"
              : "Audit Logs & Governance Trail"}
          </h2>
          <p className="text-[13px] text-[var(--muted-foreground)]">
            {activeTab === "publications"
              ? "Only explicitly verified editorial drafts are eligible for public /blog publication. Private user research reports are never auto-published."
              : `Audit stream status: ${opsProbe?.ok ? "Active" : opsProbe?.detail ?? "Requires live FastAPI admin token"}`}
          </p>
        </section>
      )}
    </div>
  );
}
