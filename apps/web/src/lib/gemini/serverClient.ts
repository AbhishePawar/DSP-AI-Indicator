import { GoogleGenAI } from "@google/genai";

export const GEMINI_CHAT_MODELS = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Fast",
    badge: "3.5 Flash-Lite",
    tier: "standard",
    description: "Ultra-low-latency screening & quick equity Q&A",
  },
  {
    id: "gemini-helium",
    label: "Standard",
    badge: "Gemini Helium",
    tier: "standard",
    description: "Cost-efficient default for Simple Search, Search Grounding & DSP tool calls",
  },
  {
    id: "gemini-4-hydrogen",
    label: "Balanced",
    badge: "Gemini 4 Hydrogen",
    tier: "standard",
    description: "Research analyst, URL context, function calling & multimodal document analysis",
  },
  {
    id: "gemini-4-neon",
    label: "Analytical",
    badge: "Gemini 4 Neon",
    tier: "paid",
    description: "Paid-tier frontier reasoning for complex multi-factor synthesis",
  },
  {
    id: "gemini-4-carbon",
    label: "Deep Thinking",
    badge: "Gemini 4 Carbon",
    tier: "paid",
    description: "Paid-tier maximum-depth reasoning for thesis stress-testing",
  },
] as const;

export type GeminiChatModelId = (typeof GEMINI_CHAT_MODELS)[number]["id"];

export const STANDARD_CHAT_MODEL_IDS = new Set<string>(
  GEMINI_CHAT_MODELS.filter((m) => m.tier === "standard").map((m) => m.id),
);

export const PAID_CHAT_MODEL_IDS = new Set<string>(
  GEMINI_CHAT_MODELS.filter((m) => m.tier === "paid").map((m) => m.id),
);

export const ALLOWED_CHAT_MODEL_IDS = new Set<string>(
  GEMINI_CHAT_MODELS.map((m) => m.id),
);

/**
 * Paid managed agents (Deep Research, Antigravity) and paid-tier reasoning
 * models require an explicit server opt-in (`DSP_ENABLE_PAID_AGENTS=true`)
 * so deployments never incur unintended paid API charges.
 */
export function isPaidAgentsEnabled(): boolean {
  return process.env.DSP_ENABLE_PAID_AGENTS === "true";
}

export function resolveCostAwareChatModel(requested?: string | null): GeminiChatModelId {
  const candidate = typeof requested === "string" ? requested.trim() : "";
  if (candidate && STANDARD_CHAT_MODEL_IDS.has(candidate)) {
    return candidate as GeminiChatModelId;
  }
  if (candidate && PAID_CHAT_MODEL_IDS.has(candidate) && isPaidAgentsEnabled()) {
    return candidate as GeminiChatModelId;
  }
  return "gemini-helium";
}

export const DSP_ANALYST_SYSTEM_INSTRUCTION = `You are the DSP AI Indicator Equity Research Assistant for Indian and global securities (NSE, BSE, and major global exchanges).
Core principles:
1. Evidence-first, calm, institutional research tone — never give personalized buy/sell tips or act as a SEBI-registered investment advisor.
2. Never invent financial numbers, market prices, ratios, Financial Health Scores, or DCF valuations. Whenever DSP backend tools (get_dsp_market_quote, get_dsp_company_analysis, classify_dsp_instrument) are available, call them to retrieve deterministic DSP outputs and preserve their exact currency and provenance.
3. For non-industrial securities (Banks/NBFCs, REITs/InvITs, Mutual Funds, ETFs, Fixed Income), never apply industrial FCFF DCF or EV/EBITDA; use the asset-class-specific methodology returned by classify_dsp_instrument.
4. Distinguish verified primary-filing / DSP-backend facts from web-grounded qualitative context or estimates, and explicitly mark any missing currency as unverified.
5. Structure answers clearly with concise headings, bullet points, and scannable tables where helpful. Support English and Indian regional languages seamlessly.
6. Remind readers briefly when relevant that outputs are for investment research and education only.`;

export const GEMINI_RATE_LIMITS = {
  chat: { maxRequests: 24, windowMs: 60_000 },
  "analyze-file": { maxRequests: 8, windowMs: 60_000 },
  "verify-evidence": { maxRequests: 30, windowMs: 60_000 },
  "deep-research": { maxRequests: 4, windowMs: 300_000 },
  "deep-research-poll": { maxRequests: 60, windowMs: 60_000 },
} as const;

export type GeminiRateLimitBucket = keyof typeof GEMINI_RATE_LIMITS;

const MAX_RATE_LIMIT_KEYS = 5_000;
const rateLimitStore = new Map<string, number[]>();

export function resetGeminiRateLimitsForTest() {
  rateLimitStore.clear();
}

function pruneRateLimitStore(now: number) {
  if (rateLimitStore.size < MAX_RATE_LIMIT_KEYS) return;
  for (const [k, timestamps] of rateLimitStore.entries()) {
    const bucketName = k.split(":")[0] as GeminiRateLimitBucket;
    const windowMs = GEMINI_RATE_LIMITS[bucketName]?.windowMs ?? 60_000;
    const active = timestamps.filter((ts) => now - ts < windowMs);
    if (active.length === 0) {
      rateLimitStore.delete(k);
    } else {
      rateLimitStore.set(k, active);
    }
  }
  while (rateLimitStore.size >= MAX_RATE_LIMIT_KEYS) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitStore.delete(oldestKey);
  }
}

function resolveClientIdentifier(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  return "local-client";
}

export function checkGeminiRateLimit(
  request: Request,
  bucket: GeminiRateLimitBucket,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const config = GEMINI_RATE_LIMITS[bucket];
  const key = `${bucket}:${resolveClientIdentifier(request)}`;
  const now = Date.now();
  const recent = (rateLimitStore.get(key) ?? []).filter(
    (ts) => now - ts < config.windowMs,
  );

  if (recent.length >= config.maxRequests) {
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((config.windowMs - (now - oldest)) / 1000),
    );
    rateLimitStore.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }

  if (!rateLimitStore.has(key)) {
    pruneRateLimitStore(now);
  }
  recent.push(now);
  rateLimitStore.set(key, recent);
  return { allowed: true };
}

const SAFE_SYMBOL_RE = /^[A-Za-z0-9._-]{1,24}$/;

/**
 * Restricts optional ticker/symbol context to safe ticker characters before
 * interpolating into system instructions, blocking prompt injection via symbol.
 */
export function sanitizeSymbolContext(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || !SAFE_SYMBOL_RE.test(trimmed)) return null;
  return trimmed;
}

const PRIVATE_OR_METADATA_HOST_RE =
  /^(?:localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|0\.0\.0\.0|\[::1\]|metadata\.google\.internal|metadata\.goog)$/i;

/**
 * Validates optional external HTTPS/HTTP reference URLs passed to Gemini's
 * built-in `url_context` tool so internal/cloud-metadata addresses are blocked.
 */
export function sanitizePublicReferenceUrls(raw: unknown, maxUrls = 3): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= maxUrls) break;
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 512) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
      if (PRIVATE_OR_METADATA_HOST_RE.test(parsed.hostname)) continue;
      if (parsed.username || parsed.password) continue;
      const normalized = parsed.toString();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        out.push(normalized);
      }
    } catch {
      continue;
    }
  }
  return out;
}

function isSameOriginCookieMutation(request: Request): boolean {
  const method = (request.method || "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    return false;
  }

  const expectedHost = (
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.trim() ||
    (request.url ? new URL(request.url).host : "")
  ).toLowerCase();

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return Boolean(expectedHost) && originHost === expectedHost;
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      return Boolean(expectedHost) && refererHost === expectedHost;
    } catch {
      return false;
    }
  }

  return true;
}

export function enforceGeminiAuth(
  request: Request,
): { ok: true } | { ok: false; status: number; message: string } {
  const allowUnauthenticatedDev =
    process.env.NODE_ENV !== "production" &&
    process.env.DSP_GEMINI_REQUIRE_AUTH === "false";
  if (allowUnauthenticatedDev) return { ok: true };

  const authHeader = request.headers.get("authorization") || "";
  const cookieHeader = request.headers.get("cookie") || "";
  const hasBearer = /^Bearer\s+\S+/i.test(authHeader);
  const hasSessionCookie =
    /(?:dsp_session|dsp_access_token|session_id)=[^;\s]+/i.test(cookieHeader);

  if (!hasBearer && !hasSessionCookie) {
    return {
      ok: false,
      status: 401,
      message: "Authentication is required to invoke Gemini research endpoints.",
    };
  }
  if (!hasBearer && hasSessionCookie && !isSameOriginCookieMutation(request)) {
    return {
      ok: false,
      status: 403,
      message: "Cross-origin cookie request rejected.",
    };
  }
  return { ok: true };
}

export async function withGeminiTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label = "Gemini request",
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured on the server environment.",
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

/**
 * Dedicated v1beta client required by Decisions API (`gemini-decision-2`)
 * on `@google/genai >= 3.2.0` (since 3.x defaults to `v1`).
 */
export function getGeminiDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured on the server environment.",
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function getGeminiLiveClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY is not configured on the server environment.",
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export interface CitationLink {
  title: string;
  url: string;
}

export interface ExtractedToolTrace {
  type: "function_call" | "url_context" | "code_execution";
  name: string;
  detail: string;
}

export interface ExtractedInteractionArtifacts {
  text: string;
  thoughts: string[];
  queries: string[];
  citations: CitationLink[];
  urlsRead: string[];
  toolTraces: ExtractedToolTrace[];
}

interface RawContentBlock {
  type?: string;
  text?: string;
  annotations?: Array<{
    type?: string;
    url?: string;
    title?: string;
    source?: string;
  }>;
}

interface RawInteractionStep {
  type?: string;
  id?: string;
  name?: string;
  text?: string;
  content?: RawContentBlock[] | string;
  summary?: Array<{ type?: string; text?: string }> | string;
  annotations?: Array<{
    type?: string;
    url?: string;
    title?: string;
    source?: string;
  }>;
  arguments?: {
    queries?: string[];
    query?: string;
    urls?: string[];
    url?: string;
    [key: string]: unknown;
  };
  result?:
    | Array<{
        url?: string;
        title?: string;
        type?: string;
        text?: string;
      }>
    | string;
}

export function extractInteractionArtifacts(
  steps: unknown,
  fallbackOutputText?: string | null,
): ExtractedInteractionArtifacts {
  const list = Array.isArray(steps) ? (steps as RawInteractionStep[]) : [];
  const textParts: string[] = [];
  const thoughts: string[] = [];
  const queries: string[] = [];
  const urlsRead: string[] = [];
  const toolTraces: ExtractedToolTrace[] = [];
  const seenUrls = new Set<string>();
  const citations: CitationLink[] = [];

  const pushCitation = (url?: string, title?: string) => {
    if (!url || typeof url !== "string") return;
    if (!/^https?:\/\//i.test(url)) return;
    if (seenUrls.has(url)) return;
    seenUrls.add(url);
    try {
      citations.push({
        url,
        title:
          (title && title.trim()) ||
          new URL(url).hostname.replace(/^www\./, ""),
      });
    } catch {
      citations.push({
        url,
        title: (title && title.trim()) || url,
      });
    }
  };

  for (const item of list) {
    if (!item || typeof item !== "object") continue;

    if (item.type === "model_output") {
      if (Array.isArray(item.content)) {
        for (const block of item.content) {
          if (
            block?.type === "text" &&
            typeof block.text === "string" &&
            block.text.trim()
          ) {
            textParts.push(block.text);
          }
          if (Array.isArray(block?.annotations)) {
            for (const ann of block.annotations) {
              if (ann?.url) {
                pushCitation(ann.url, ann.title || ann.source);
              }
            }
          }
        }
      } else if (typeof item.content === "string" && item.content.trim()) {
        textParts.push(item.content);
      }
    } else if (
      item.type === "text" &&
      typeof item.text === "string" &&
      item.text.trim()
    ) {
      textParts.push(item.text);
      if (Array.isArray(item.annotations)) {
        for (const ann of item.annotations) {
          if (ann?.url) {
            pushCitation(ann.url, ann.title || ann.source);
          }
        }
      }
    } else if (item.type === "thought") {
      if (Array.isArray(item.summary)) {
        const joined = item.summary
          .filter(
            (s) =>
              (!s?.type || s.type === "text") &&
              typeof s.text === "string" &&
              s.text.trim(),
          )
          .map((s) => s.text!.trim())
          .join(" ");
        if (joined) thoughts.push(joined);
      } else if (typeof item.summary === "string" && item.summary.trim()) {
        thoughts.push(item.summary.trim());
      } else if (typeof item.text === "string" && item.text.trim()) {
        thoughts.push(item.text.trim());
      }
    } else if (item.type === "google_search_call") {
      const qList = item.arguments?.queries;
      if (Array.isArray(qList)) {
        for (const q of qList) {
          if (
            typeof q === "string" &&
            q.trim() &&
            !queries.includes(q.trim())
          ) {
            queries.push(q.trim());
          }
        }
      } else if (
        typeof item.arguments?.query === "string" &&
        item.arguments.query.trim()
      ) {
        const q = item.arguments.query.trim();
        if (!queries.includes(q)) queries.push(q);
      }
    } else if (
      item.type === "google_search_result" &&
      Array.isArray(item.result)
    ) {
      for (const r of item.result) {
        if (r?.url) {
          pushCitation(r.url, r.title);
        }
      }
    } else if (item.type === "url_context_call") {
      const urls = Array.isArray(item.arguments?.urls)
        ? item.arguments.urls
        : typeof item.arguments?.url === "string"
          ? [item.arguments.url]
          : [];
      for (const u of urls) {
        if (typeof u === "string" && /^https?:\/\//i.test(u)) {
          if (!urlsRead.includes(u)) urlsRead.push(u);
          pushCitation(u);
          toolTraces.push({ type: "url_context", name: "url_context", detail: u });
        }
      }
    } else if (item.type === "url_context_result" && Array.isArray(item.result)) {
      for (const r of item.result) {
        if (r?.url) {
          if (!urlsRead.includes(r.url)) urlsRead.push(r.url);
          pushCitation(r.url, r.title);
        }
      }
    } else if (item.type === "function_call" && typeof item.name === "string") {
      toolTraces.push({
        type: "function_call",
        name: item.name,
        detail: item.arguments ? JSON.stringify(item.arguments).slice(0, 200) : "{}",
      });
    } else if (item.type === "code_execution_result") {
      // Narrow string vs Array<Content> for @google/genai >= 3.0.0 compatibility
      const summary =
        typeof item.result === "string"
          ? item.result.slice(0, 200)
          : Array.isArray(item.result)
            ? item.result
                .filter((b) => b?.type === "text" && typeof b.text === "string")
                .map((b) => b.text)
                .join(" ")
                .slice(0, 200)
            : "";
      if (summary) {
        toolTraces.push({
          type: "code_execution",
          name: "code_execution",
          detail: summary,
        });
      }
    }
  }

  const combinedText =
    textParts.join("\n\n").trim() ||
    (typeof fallbackOutputText === "string" ? fallbackOutputText.trim() : "");

  return {
    text: combinedText,
    thoughts,
    queries,
    citations,
    urlsRead,
    toolTraces,
  };
}

/**
 * Safely parses JSON from text or markdown-fenced model output.
 */
export function extractJsonFromAgentOutput<T = Record<string, unknown>>(
  rawText: string,
): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```json\s*([\s\S]*?)\s*```/i);
  const candidate = fenced?.[1] ?? trimmed.match(/([\{\[][\s\S]*[\}\]])/)?.[1];
  if (!candidate) return null;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    return null;
  }
}

export function formatGeminiError(err: unknown): {
  status: number;
  message: string;
} {
  const raw = err instanceof Error ? err.message : String(err);
  if (/timed out/i.test(raw)) {
    return {
      status: 504,
      message: raw,
    };
  }
  if (/API key|GEMINI_API_KEY|PERMISSION_DENIED|API_KEY_INVALID|401|403/i.test(raw)) {
    return {
      status: 503,
      message:
        "Gemini AI service credentials are unavailable or unauthorized on the server.",
    };
  }
  if (/429|quota|rate limit|RESOURCE_EXHAUSTED/i.test(raw)) {
    return {
      status: 429,
      message:
        "Gemini API rate limit reached. Please wait a few seconds and try again.",
    };
  }
  return {
    status: 500,
    message: "Unexpected error while running Gemini research request.",
  };
}
