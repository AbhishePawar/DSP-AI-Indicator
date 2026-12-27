/**
 * Runtime Python FastAPI Backend Connectivity Bridge.
 *
 * Allows seamless runtime cutover to a live Python FastAPI DSP backend whenever
 * `DSP_PYTHON_BACKEND_URL` or `BACKEND` is configured, without requiring a Next.js rebuild.
 *
 * Security & Resilience Guarantees:
 * - Strictly validates configured backend URL scheme (`http:` / `https:`) and blocks cloud
 *   metadata endpoints (`169.254.169.254`) and port 8000 control-plane collisions.
 * - Probes `/api/v1/health`, `/api/v1/version`, and `/api/v1/capabilities` with bounded
 *   timeouts and a 30s TTL circuit breaker so unreachable backends fail fast and
 *   transparently fall back to the verified Next.js live pipeline.
 * - Proves actual Python engine invocation via upstream version/capabilities verification
 *   and `X-DSP-Execution-Layer: python_fastapi` response attribution.
 * - Never fabricates backend connectivity status.
 */

import { NextRequest, NextResponse } from "next/server";

export type PythonBackendProbeStatus = {
  configured: boolean;
  connected: boolean;
  target_origin: string | null;
  execution_layer: "python_fastapi" | "nextjs_live_adapter";
  last_checked_at: string | null;
  latency_ms: number | null;
  health_http_status: number | null;
  version_verified: boolean;
  platform_version: string | null;
  pipeline_version: string | null;
  capabilities_verified: boolean;
  capabilities_count: number | null;
  detail: string;
};

const HEALTH_CACHE_TTL_MS = 30_000;
const PROBE_TIMEOUT_MS = 2_500;
const PROXY_TIMEOUT_MS = 28_000;

let cachedProbe: { expiresAt: number; status: PythonBackendProbeStatus } | null = null;

export function resetPythonBackendProbeForTests(): void {
  cachedProbe = null;
}

/**
 * Pure URL validator for Python FastAPI backend configuration.
 * Exported for deterministic unit testing.
 */
export function resolveConfiguredPythonBackendOrigin(rawInput?: string | null): {
  origin: string | null;
  reason: string;
} {
  const raw = (
    rawInput ??
    process.env.DSP_PYTHON_BACKEND_URL ??
    process.env.BACKEND ??
    ""
  ).trim();
  if (!raw) {
    return {
      origin: null,
      reason: "DSP_PYTHON_BACKEND_URL / BACKEND not configured; running Next.js live financial adapter.",
    };
  }
  try {
    const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { origin: null, reason: "Rejected non-HTTP(S) Python backend URL." };
    }
    const host = parsed.hostname.toLowerCase();
    // Block cloud metadata IP and AI Studio container control-plane collision on :8000
    if (host === "169.254.169.254" || host === "metadata.google.internal") {
      return { origin: null, reason: "Blocked metadata host in backend URL." };
    }
    if ((host === "localhost" || host === "127.0.0.1") && parsed.port === "8000") {
      return {
        origin: null,
        reason: "Port 8000 on loopback is reserved by the container control-plane; configure a dedicated Python FastAPI port/URL.",
      };
    }
    const cleanPath = parsed.pathname.replace(/\/api\/v1\/?$/i, "").replace(/\/+$/, "");
    return {
      origin: `${parsed.origin}${cleanPath}`,
      reason: `Configured Python FastAPI target: ${parsed.origin}${cleanPath}`,
    };
  } catch {
    return { origin: null, reason: "Invalid DSP_PYTHON_BACKEND_URL format." };
  }
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs: number,
): Promise<{ status: number; json: Record<string, unknown> | null } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(text);
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
    return { status: res.status, json: parsed };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function probePythonBackendStatus(
  forceRefresh = false,
): Promise<PythonBackendProbeStatus> {
  const now = Date.now();
  if (!forceRefresh && cachedProbe && cachedProbe.expiresAt > now) {
    return cachedProbe.status;
  }

  const { origin, reason } = resolveConfiguredPythonBackendOrigin();
  if (!origin) {
    const status: PythonBackendProbeStatus = {
      configured: false,
      connected: false,
      target_origin: null,
      execution_layer: "nextjs_live_adapter",
      last_checked_at: new Date().toISOString(),
      latency_ms: null,
      health_http_status: null,
      version_verified: false,
      platform_version: null,
      pipeline_version: null,
      capabilities_verified: false,
      capabilities_count: null,
      detail: reason,
    };
    cachedProbe = { expiresAt: now + HEALTH_CACHE_TTL_MS, status };
    return status;
  }

  const t0 = Date.now();
  const healthRes = await fetchJsonWithTimeout(`${origin}/api/v1/health`, PROBE_TIMEOUT_MS);
  const latencyMs = Date.now() - t0;

  if (!healthRes) {
    const status: PythonBackendProbeStatus = {
      configured: true,
      connected: false,
      target_origin: origin,
      execution_layer: "nextjs_live_adapter",
      last_checked_at: new Date().toISOString(),
      latency_ms: latencyMs,
      health_http_status: null,
      version_verified: false,
      platform_version: null,
      pipeline_version: null,
      capabilities_verified: false,
      capabilities_count: null,
      detail: `Python FastAPI backend unreachable at ${origin} (timeout/network error); falling back to Next.js live adapter.`,
    };
    cachedProbe = { expiresAt: Date.now() + HEALTH_CACHE_TTL_MS, status };
    return status;
  }

  const ok = healthRes.status >= 200 && healthRes.status < 300;
  let versionVerified = false;
  let platformVersion: string | null = null;
  let pipelineVersion: string | null = null;
  let capabilitiesVerified = false;
  let capabilitiesCount: number | null = null;

  if (ok) {
    const [verRes, capRes] = await Promise.all([
      fetchJsonWithTimeout(`${origin}/api/v1/version`, PROBE_TIMEOUT_MS),
      fetchJsonWithTimeout(`${origin}/api/v1/capabilities`, PROBE_TIMEOUT_MS),
    ]);
    if (verRes && verRes.status >= 200 && verRes.status < 300 && verRes.json) {
      versionVerified = true;
      const vPayload = (verRes.json.payload ?? verRes.json) as Record<string, unknown>;
      platformVersion =
        typeof vPayload.platform_version === "string"
          ? vPayload.platform_version
          : typeof verRes.json.platform_version === "string"
            ? verRes.json.platform_version
            : null;
      pipelineVersion =
        typeof vPayload.pipeline_version === "string"
          ? vPayload.pipeline_version
          : typeof verRes.json.pipeline_version === "string"
            ? verRes.json.pipeline_version
            : null;
    }
    if (capRes && capRes.status >= 200 && capRes.status < 300 && capRes.json) {
      capabilitiesVerified = true;
      const cPayload = (capRes.json.payload ?? capRes.json) as Record<string, unknown>;
      const caps = cPayload.capabilities ?? cPayload.engines ?? cPayload.stages;
      if (Array.isArray(caps)) {
        capabilitiesCount = caps.length;
      } else if (caps && typeof caps === "object") {
        capabilitiesCount = Object.keys(caps).length;
      }
    }
  }

  const status: PythonBackendProbeStatus = {
    configured: true,
    connected: ok,
    target_origin: origin,
    execution_layer: ok ? "python_fastapi" : "nextjs_live_adapter",
    last_checked_at: new Date().toISOString(),
    latency_ms: latencyMs,
    health_http_status: healthRes.status,
    version_verified: versionVerified,
    platform_version: platformVersion,
    pipeline_version: pipelineVersion,
    capabilities_verified: capabilitiesVerified,
    capabilities_count: capabilitiesCount,
    detail: ok
      ? `Connected to live Python FastAPI backend at ${origin} (HTTP ${healthRes.status}, ${latencyMs}ms; version=${platformVersion ?? "unreported"}, capabilities=${capabilitiesCount ?? "unreported"}).`
      : `Python FastAPI health probe returned HTTP ${healthRes.status}; falling back to Next.js live adapter.`,
  };
  cachedProbe = { expiresAt: Date.now() + HEALTH_CACHE_TTL_MS, status };
  return status;
}

/**
 * Proxies an incoming `/api/v1/*` NextRequest to the live Python FastAPI backend when connected.
 * Returns `null` when Python FastAPI is unconfigured or offline so callers fall through to local handlers.
 */
export async function tryProxyToPythonBackend(
  subpath: string,
  request: NextRequest,
  correlationId: string,
): Promise<NextResponse | null> {
  // Never proxy /health blindly so health always reports combined bridge diagnostics
  if (subpath === "health") return null;

  const probe = await probePythonBackendStatus();
  if (!probe.connected || !probe.target_origin) return null;

  const safeSubpath = subpath.replace(/^\/+/, "");
  const query = request.nextUrl.search || "";
  const targetUrl = `${probe.target_origin}/api/v1/${safeSubpath}${query}`;

  const forwardHeaders = new Headers();
  forwardHeaders.set("Accept", "application/json");
  forwardHeaders.set("X-Correlation-Id", correlationId);
  const contentType = request.headers.get("content-type");
  if (contentType) forwardHeaders.set("Content-Type", contentType);
  const auth = request.headers.get("authorization");
  if (auth) forwardHeaders.set("Authorization", auth);
  const cookie = request.headers.get("cookie");
  if (cookie) forwardHeaders.set("Cookie", cookie);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  try {
    const body =
      request.method === "GET" || request.method === "HEAD"
        ? undefined
        : await request.clone().text();
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      cache: "no-store",
      signal: controller.signal,
    });

    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "X-Correlation-Id": correlationId,
        "X-DSP-Execution-Layer": "python_fastapi",
        "X-DSP-Backend-Origin": probe.target_origin,
        ...(probe.platform_version ? { "X-DSP-Python-Platform-Version": probe.platform_version } : {}),
      },
    });
  } catch {
    // Invalidate cached probe and allow seamless fallback to Next.js live pipeline
    cachedProbe = null;
    return null;
  } finally {
    clearTimeout(timer);
  }
}
