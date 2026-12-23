/**
 * Backend integration & security validation utilities for the 7-module
 * DSP AI Indicator Admin Dashboard.
 *
 * Security & honesty invariants:
 * - Strict SSRF protection on custom provider endpoint URLs.
 * - Strict secret masking — full API keys are NEVER displayed or stored in UI state.
 * - Disabled providers (including Upstox) are NEVER reactivated without explicit confirmation.
 * - Zero fabricated metrics, prices, clients, invoices, coupons, or referrals.
 */

import { adminApi } from "@/lib/api/adminClient";
import type {
  AdminAuditFilters,
  AdminConfigItem,
  AdminConfiguration,
  AdminDashboard,
  AdminEntity,
  AdminHealthPanel,
  AdminMetrics,
  AdminRole,
  AdminSession,
  AdminTimelineItem,
  AdminUser,
} from "@/lib/api/adminTypes";
import { api } from "@/lib/api/client";
import { enterpriseAuthApi } from "@/lib/api/enterpriseAuth";
import { cookieAuthPreferred, cookieFetchInit } from "@/lib/auth/cookieSession";
import { COOKIE_TOKEN_PLACEHOLDER } from "@/lib/auth/sessionStore";
import { buildApiUrl } from "@/lib/env";

export type ProviderStatusKind =
  | "healthy"
  | "synced"
  | "degraded"
  | "disabled"
  | "unconfigured"
  | "unavailable";

export type AdminProviderRow = {
  id: string;
  name: string;
  category: "ai_model" | "data_feed" | "regulatory_feed";
  roleDescription: string;
  status: ProviderStatusKind;
  keyFingerprint: string;
  calls24h: number | null;
  p95LatencyMs: number | null;
  disabledByPolicy?: boolean;
  source: string;
};

export type AdminRoutingConfig = {
  simpleRoute: string;
  detailedRoute: string;
  marketDataFeed: string;
  failoverEnabled: boolean;
  availableAiModels: string[];
  availableDataFeeds: string[];
};

export type AdminSnapshot = {
  dashboard: AdminDashboard | null;
  metrics: AdminMetrics | null;
  health: AdminHealthPanel | null;
  configuration: AdminConfiguration | null;
  providers: AdminProviderRow[];
  routing: AdminRoutingConfig;
  users: AdminUser[];
  roles: AdminRole[];
  permissions: string[];
  sessions: AdminSession[];
  auditLogs: AdminEntity[];
  timeline: AdminTimelineItem[];
  accessRequests: Record<string, unknown>[];
  saasPlans: Record<string, unknown>[];
  saasOrganizations: Record<string, unknown>[];
  saasDashboard: Record<string, unknown> | null;
  configHistory: Record<string, unknown>[];
  endpointErrors: Record<string, string>;
};

export const PROTECTED_DISABLED_PROVIDERS = new Set(["upstox"]);

const PRIVATE_IPV4_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

/**
 * Validates custom provider endpoints against SSRF, loopback, cloud metadata,
 * private RFC1918 networks, non-HTTPS schemes, and embedded credentials.
 */
export function validateProviderEndpointUrl(rawUrl: string): {
  valid: boolean;
  error?: string;
  normalizedUrl?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: "Base Endpoint URL is required." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Enter a valid HTTPS URL (e.g. https://api.provider.com/v1)." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Only HTTPS endpoints are permitted for external API providers." };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "Embedded credentials in URLs are forbidden." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    host === "169.254.169.254"
  ) {
    return {
      valid: false,
      error: "Loopback, link-local, metadata, and internal hostnames are blocked (SSRF protection).",
    };
  }

  if (PRIVATE_IPV4_PATTERNS.some((re) => re.test(host))) {
    return {
      valid: false,
      error: "Private RFC1918 / loopback IP addresses are blocked (SSRF protection).",
    };
  }

  if (/^\[?(fc|fd|fe80)/i.test(host)) {
    return {
      valid: false,
      error: "Private or link-local IPv6 addresses are blocked (SSRF protection).",
    };
  }

  if (!host.includes(".")) {
    return { valid: false, error: "Endpoint hostname must be a fully qualified public domain." };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Masks any API key/token into an irreversible display fingerprint.
 * Never returns the raw secret.
 */
export function maskSecretFingerprint(rawSecret: string | null | undefined): string {
  const clean = (rawSecret ?? "").trim();
  if (!clean) return "Not configured";
  if (clean.includes("••••")) return clean;
  if (clean.length <= 8) return "••••(redacted)";
  const prefix = clean.slice(0, 4);
  const suffix = clean.slice(-4);
  return `${prefix}••••${suffix}`;
}

function buildAdminHeaders(token?: string | null): Headers {
  const headers = new Headers({
    Accept: "application/json",
    "Content-Type": "application/json",
  });
  if (!cookieAuthPreferred() && token && token !== COOKIE_TOKEN_PLACEHOLDER) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return headers;
}

export async function callAdminMutation(
  path: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body: Record<string, unknown>,
  token?: string | null,
): Promise<{ ok: boolean; status: number; detail: string; data?: unknown }> {
  try {
    const url = buildApiUrl(path);
    const baseInit: RequestInit = {
      method,
      headers: buildAdminHeaders(token),
      body: JSON.stringify(body),
    };
    const res = await fetch(
      url,
      cookieAuthPreferred() ? cookieFetchInit(baseInit) : baseInit,
    );
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok || parsed?.ok === false) {
      const msg =
        (typeof parsed?.message === "string" && parsed.message) ||
        (typeof parsed?.detail === "string" && parsed.detail) ||
        (typeof parsed?.error === "string" && parsed.error) ||
        (res.status === 404 || res.status === 501
          ? `Backend endpoint ${method} /api/v1${path} is not provisioned on FastAPI yet.`
          : `Request failed with HTTP ${res.status}.`);
      return { ok: false, status: res.status, detail: msg, data: parsed };
    }
    return {
      ok: true,
      status: res.status,
      detail:
        (typeof parsed?.message === "string" && parsed.message) ||
        "Backend change applied and audited.",
      data: parsed,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      detail: `Unable to reach backend endpoint ${method} /api/v1${path}. No configuration was changed.`,
    };
  }
}

function inferConfigFingerprint(
  items: AdminConfigItem[] | undefined,
  envKeyPatterns: string[],
): { configured: boolean; fingerprint: string; disabled?: boolean } {
  if (!items || items.length === 0) {
    return { configured: false, fingerprint: "Managed on backend" };
  }
  const matched = items.find((item) => {
    const k = (item.key ?? "").toUpperCase();
    return envKeyPatterns.some((pat) => k.includes(pat));
  });
  if (!matched) {
    return { configured: false, fingerprint: "Not configured" };
  }
  const val = matched.value ?? "";
  if (val.toLowerCase() === "false" || val.toLowerCase() === "disabled") {
    return { configured: false, fingerprint: "Disabled", disabled: true };
  }
  if (!matched.set) {
    return { configured: false, fingerprint: "Not configured" };
  }
  return {
    configured: true,
    fingerprint: matched.secret
      ? "server••••secret"
      : maskSecretFingerprint(val || "configured"),
  };
}

function deriveProvidersFromBackend(args: {
  copilotProviders: Record<string, unknown> | null;
  configuration: AdminConfiguration | null;
  dataHealthMap: Record<string, Record<string, unknown> | null>;
}): { providers: AdminProviderRow[]; routing: AdminRoutingConfig } {
  const rows: AdminProviderRow[] = [];
  const configItems = args.configuration?.items;
  const aiModelChoices: string[] = [];
  const dataFeedChoices: string[] = [];

  // 1. Dynamic AI providers from /api/v1/copilot/providers
  const rawProviders = args.copilotProviders?.providers;
  if (Array.isArray(rawProviders)) {
    for (const p of rawProviders) {
      if (!p || typeof p !== "object") continue;
      const rec = p as Record<string, unknown>;
      const id = String(rec.id ?? rec.name ?? "ai-provider");
      const name = String(rec.label ?? rec.name ?? id);
      const available = Boolean(rec.available ?? rec.configured);
      const degraded = Boolean(rec.degraded);
      const disabled = Boolean(rec.disabled);
      const models = Array.isArray(rec.models)
        ? rec.models.map((m) => String(m))
        : typeof rec.default_model === "string"
          ? [rec.default_model]
          : [];
      for (const m of models) {
        aiModelChoices.push(`${name} · ${m}`);
      }
      const status: ProviderStatusKind = disabled
        ? "disabled"
        : !available
          ? "unconfigured"
          : degraded
            ? "degraded"
            : "healthy";

      rows.push({
        id,
        name,
        category: "ai_model",
        roleDescription:
          models.length > 0
            ? models.slice(0, 2).join(", ")
            : String(rec.description ?? "AI Research Provider"),
        status,
        keyFingerprint:
          typeof rec.key_fingerprint === "string"
            ? maskSecretFingerprint(rec.key_fingerprint)
            : available
              ? "server••••configured"
              : "Not configured",
        calls24h:
          typeof rec.calls_24h === "number" ? rec.calls_24h : null,
        p95LatencyMs:
          typeof rec.p95_latency_ms === "number" ? rec.p95_latency_ms : null,
        disabledByPolicy: disabled,
        source: "/api/v1/copilot/providers",
      });
    }
  } else if (rawProviders && typeof rawProviders === "object") {
    for (const [key, value] of Object.entries(
      rawProviders as Record<string, unknown>,
    )) {
      const rec =
        value && typeof value === "object"
          ? (value as Record<string, unknown>)
          : {};
      const available = Boolean(rec.available ?? rec.configured ?? value === true);
      const disabled = Boolean(rec.disabled);
      const model =
        typeof rec.model === "string"
          ? rec.model
          : typeof rec.default_model === "string"
            ? rec.default_model
            : null;
      if (model) aiModelChoices.push(`${key} · ${model}`);
      rows.push({
        id: key,
        name: key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        category: "ai_model",
        roleDescription: model || "AI Model Provider",
        status: disabled
          ? "disabled"
          : available
            ? "healthy"
            : "unconfigured",
        keyFingerprint:
          typeof rec.key_fingerprint === "string"
            ? maskSecretFingerprint(rec.key_fingerprint)
            : available
              ? "server••••configured"
              : "Not configured",
        calls24h: typeof rec.calls_24h === "number" ? rec.calls_24h : null,
        p95LatencyMs:
          typeof rec.p95_latency_ms === "number" ? rec.p95_latency_ms : null,
        disabledByPolicy: disabled,
        source: "/api/v1/copilot/providers",
      });
    }
  }

  // 2. Dynamic Financial Data Feed Health probes (real endpoints only)
  const dataFeeds: {
    id: string;
    name: string;
    role: string;
    healthKey: string;
    envHints: string[];
    disabledPolicy?: boolean;
  }[] = [
    {
      id: "market-data",
      name: "Market Quotes Feed",
      role: "NSE / BSE & Global Market Quotes",
      healthKey: "market",
      envHints: ["MARKET_PROVIDER", "INDIANAPI", "YFINANCE"],
    },
    {
      id: "fundamentals-data",
      name: "Fundamentals & Ratios Feed",
      role: "Financial Statements, Ratios & Screener",
      healthKey: "fundamentals",
      envHints: ["FUNDAMENTALS", "INDIANAPI", "FMP"],
    },
    {
      id: "filings-data",
      name: "Exchange & Regulatory Filings",
      role: "NSE, BSE, SEBI & Global Regulatory Filings",
      healthKey: "filings",
      envHints: ["FILINGS", "SEBI", "EDGAR"],
    },
    {
      id: "upstox",
      name: "Upstox",
      role: "Disabled by Policy (Requires Explicit Approval)",
      healthKey: "upstox",
      envHints: ["UPSTOX"],
      disabledPolicy: true,
    },
  ];

  for (const feed of dataFeeds) {
    if (feed.disabledPolicy) {
      rows.push({
        id: feed.id,
        name: feed.name,
        category: "data_feed",
        roleDescription: feed.role,
        status: "disabled",
        keyFingerprint: "Disabled (approval required)",
        calls24h: null,
        p95LatencyMs: null,
        disabledByPolicy: true,
        source: "policy-guard",
      });
      continue;
    }

    const probe = args.dataHealthMap[feed.healthKey];
    const cfg = inferConfigFingerprint(configItems, feed.envHints);
    let status: ProviderStatusKind = "unavailable";
    if (probe) {
      if (probe.available === true && probe.status !== "degraded") {
        status = "synced";
      } else if (probe.status === "degraded") {
        status = "degraded";
      } else if (probe.available === false) {
        status = cfg.configured ? "degraded" : "unconfigured";
      }
    } else if (!cfg.configured) {
      status = "unconfigured";
    }

    dataFeedChoices.push(feed.name);
    rows.push({
      id: feed.id,
      name: feed.name,
      category: feed.id === "filings-data" ? "regulatory_feed" : "data_feed",
      roleDescription: feed.role,
      status,
      keyFingerprint: cfg.fingerprint,
      calls24h:
        typeof probe?.calls_24h === "number" ? Number(probe.calls_24h) : null,
      p95LatencyMs:
        typeof probe?.p95_latency_ms === "number"
          ? Number(probe.p95_latency_ms)
          : null,
      source: `/api/v1/${feed.healthKey}/health`,
    });
  }

  return {
    providers: rows,
    routing: {
      simpleRoute: aiModelChoices[0] ?? "Backend default (Simple Search)",
      detailedRoute:
        aiModelChoices[1] ?? aiModelChoices[0] ?? "Backend default (Detailed DSP AI)",
      marketDataFeed:
        dataFeedChoices.length > 0
          ? "Multi-Provider Parallel + Automatic Failover"
          : "Backend default data feed",
      failoverEnabled: true,
      availableAiModels:
        aiModelChoices.length > 0
          ? aiModelChoices
          : ["Backend default (configure AI providers on FastAPI)"],
      availableDataFeeds: [
        "Multi-Provider Parallel + Automatic Failover",
        ...dataFeedChoices,
      ],
    },
  };
}

export async function loadAdminDashboardSnapshot(
  token?: string | null,
  auditFilters?: AdminAuditFilters,
): Promise<AdminSnapshot> {
  const endpointErrors: Record<string, string> = {};
  const opts = { token };

  async function safe<T>(
    key: string,
    fn: () => Promise<T>,
    fallback: T,
  ): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      endpointErrors[key] =
        err instanceof Error ? err.message : "Endpoint unavailable";
      return fallback;
    }
  }

  const [
    dashboard,
    metrics,
    health,
    configuration,
    users,
    roles,
    permissions,
    sessions,
    auditLogs,
    timeline,
    accessRequestsRes,
    copilotProvidersRes,
    marketHealth,
    fundamentalsHealth,
    filingsHealth,
    saasPlansRes,
    saasOrgsRes,
    saasDashboardRes,
    configHistoryRes,
  ] = await Promise.all([
    safe("dashboard", () => adminApi.dashboard(opts), null),
    safe("metrics", () => adminApi.metrics(opts), null),
    safe("health", () => adminApi.health(opts), null),
    safe("configuration", () => adminApi.configuration(opts), null),
    safe("users", () => adminApi.listUsers(opts), []),
    safe("roles", () => adminApi.listRoles(opts), []),
    safe("permissions", () => adminApi.listPermissions(opts), []),
    safe("sessions", () => adminApi.listSessions(opts), []),
    safe("audit", () => adminApi.listAudit(auditFilters, opts), []),
    safe("timeline", () => adminApi.timeline(50, opts), []),
    safe(
      "accessRequests",
      () => enterpriseAuthApi.listAccessRequests(token),
      { ok: false, result: [] as Record<string, unknown>[] },
    ),
    safe(
      "copilotProviders",
      () => api.copilotProviders(),
      null as Record<string, unknown> | null,
    ),
    safe("marketHealth", () => api.marketHealth(), null as Record<string, unknown> | null),
    safe(
      "fundamentalsHealth",
      () => api.fundamentalsHealth(),
      null as Record<string, unknown> | null,
    ),
    safe("filingsHealth", () => api.filingsHealth(), null as Record<string, unknown> | null),
    safe("saasPlans", () => api.saasPlans(), null),
    safe("saasOrganizations", () => api.saasListOrganizations(), null),
    safe("saasDashboard", () => api.saasDashboard(), null),
    safe("configHistory", () => api.controlCenterHistory(), null),
  ]);

  const { providers, routing } = deriveProvidersFromBackend({
    copilotProviders: copilotProvidersRes as Record<string, unknown> | null,
    configuration,
    dataHealthMap: {
      market: marketHealth as Record<string, unknown> | null,
      fundamentals: fundamentalsHealth as Record<string, unknown> | null,
      filings: filingsHealth as Record<string, unknown> | null,
    },
  });

  const saasPlans = Array.isArray(saasPlansRes?.result)
    ? (saasPlansRes.result as Record<string, unknown>[])
    : [];
  const saasOrganizations = Array.isArray(saasOrgsRes?.result)
    ? (saasOrgsRes.result as Record<string, unknown>[])
    : [];
  const saasDashboard =
    saasDashboardRes?.result && typeof saasDashboardRes.result === "object"
      ? (saasDashboardRes.result as Record<string, unknown>)
      : null;
  const configHistory = Array.isArray(configHistoryRes?.result)
    ? (configHistoryRes.result as Record<string, unknown>[])
    : [];
  const accessRequests = Array.isArray(accessRequestsRes?.result)
    ? accessRequestsRes.result
    : [];

  return {
    dashboard,
    metrics,
    health,
    configuration,
    providers,
    routing,
    users,
    roles,
    permissions,
    sessions,
    auditLogs,
    timeline,
    accessRequests,
    saasPlans,
    saasOrganizations,
    saasDashboard,
    configHistory,
    endpointErrors,
  };
}
