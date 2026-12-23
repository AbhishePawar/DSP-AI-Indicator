/**
 * Server-side Public Shared Research Report store.
 *
 * Security invariants:
 * - Unguessable cryptographically random tokens (144-bit base64url).
 * - Requires explicit user consent before creating a public snapshot.
 * - Supports expiry and immediate revocation (HTTP 410 Gone).
 * - Strips owner name unless owner explicitly consented (`includeOwnerName: true`).
 */

import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type SharedReportSection = {
  id: string;
  title: string;
  summary: string;
  metrics?: Array<{ label: string; value: string }>;
};

export type SharedReportSnapshot = {
  token: string;
  title: string;
  ticker: string;
  companyName: string;
  exchange: string;
  sector: string;
  researchDate: string;
  mode: "simple" | "detailed";
  executiveSummary: string;
  healthScore: number | null;
  verdictLabel: string;
  calculationVersion: string;
  ownerDisplayName: string | null;
  includeOwnerName: boolean;
  sections: SharedReportSection[];
  keyMetrics: Array<{ label: string; value: string }>;
  citations: string[];
  limitations: string[];
  createdAt: string;
  expiresAt: string | null;
  revoked: boolean;
  revokedAt: string | null;
};

type CreateSharedReportInput = {
  title: string;
  ticker: string;
  companyName: string;
  exchange?: string;
  sector?: string;
  researchDate?: string;
  mode: "simple" | "detailed";
  executiveSummary: string;
  healthScore: number | null;
  verdictLabel?: string;
  calculationVersion?: string;
  ownerDisplayName?: string | null;
  includeOwnerName?: boolean;
  consentConfirmed: boolean;
  expiresInDays?: number | null;
  sections?: SharedReportSection[];
  keyMetrics?: Array<{ label: string; value: string }>;
  citations?: string[];
  limitations?: string[];
};

const STORE_FILE = path.join("/tmp", "dsp-shared-reports-store.json");

const globalStore = globalThis as unknown as {
  __dspSharedReportsMap?: Map<string, SharedReportSnapshot>;
};

function getMap(): Map<string, SharedReportSnapshot> {
  if (!globalStore.__dspSharedReportsMap) {
    globalStore.__dspSharedReportsMap = new Map<string, SharedReportSnapshot>();
    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, "utf8");
        const parsed = JSON.parse(raw) as Record<string, SharedReportSnapshot>;
        for (const [k, v] of Object.entries(parsed)) {
          globalStore.__dspSharedReportsMap.set(k, v);
        }
      }
    } catch {
      // Ignore corrupt/missing temp cache
    }
  }
  return globalStore.__dspSharedReportsMap;
}

function flushStore(map: Map<string, SharedReportSnapshot>) {
  try {
    const obj: Record<string, SharedReportSnapshot> = {};
    for (const [k, v] of map.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(obj), "utf8");
  } catch {
    // Non-fatal in read-only environments
  }
}

export function createSharedReport(
  input: CreateSharedReportInput,
): SharedReportSnapshot {
  if (!input.consentConfirmed) {
    throw new Error("Explicit user consent is required before creating a public report link.");
  }

  const token = randomBytes(18).toString("base64url");
  const now = new Date();
  const expiresAt =
    typeof input.expiresInDays === "number" && input.expiresInDays > 0
      ? new Date(now.getTime() + input.expiresInDays * 86_400_000).toISOString()
      : null;

  const includeOwner = Boolean(input.includeOwnerName);

  const snapshot: SharedReportSnapshot = {
    token,
    title: input.title.trim().slice(0, 180) || `${input.ticker} Research Brief`,
    ticker: input.ticker.trim().toUpperCase().slice(0, 20),
    companyName: input.companyName.trim().slice(0, 120) || input.ticker.trim().toUpperCase(),
    exchange: (input.exchange || "NSE").trim().slice(0, 24),
    sector: (input.sector || "Unspecified").trim().slice(0, 80),
    researchDate: input.researchDate || now.toISOString(),
    mode: input.mode === "simple" ? "simple" : "detailed",
    executiveSummary: input.executiveSummary.trim().slice(0, 2400),
    healthScore:
      typeof input.healthScore === "number" && Number.isFinite(input.healthScore)
        ? Math.max(0, Math.min(100, Math.round(input.healthScore)))
        : null,
    verdictLabel: (input.verdictLabel || "Research Snapshot").trim().slice(0, 80),
    calculationVersion: (input.calculationVersion || "DSP-Pipeline-v1").trim().slice(0, 60),
    ownerDisplayName: includeOwner && input.ownerDisplayName ? input.ownerDisplayName.trim().slice(0, 80) : null,
    includeOwnerName: includeOwner,
    sections: Array.isArray(input.sections) ? input.sections.slice(0, 20) : [],
    keyMetrics: Array.isArray(input.keyMetrics) ? input.keyMetrics.slice(0, 16) : [],
    citations: Array.isArray(input.citations) ? input.citations.slice(0, 20) : [],
    limitations:
      Array.isArray(input.limitations) && input.limitations.length > 0
        ? input.limitations.slice(0, 10)
        : [
            "Read-only research snapshot generated via DSP AI Indicator. For educational and analytical reference only — not investment advice.",
          ],
    createdAt: now.toISOString(),
    expiresAt,
    revoked: false,
    revokedAt: null,
  };

  const map = getMap();
  map.set(token, snapshot);
  flushStore(map);
  return snapshot;
}

export function getSharedReportStatus(token: string):
  | { status: "ok"; report: SharedReportSnapshot }
  | { status: "revoked" }
  | { status: "expired" }
  | { status: "not_found" } {
  const clean = token.trim();
  if (!clean || clean.length < 12) {
    return { status: "not_found" };
  }
  const map = getMap();
  const record = map.get(clean);
  if (!record) return { status: "not_found" };
  if (record.revoked) return { status: "revoked" };
  if (record.expiresAt && new Date(record.expiresAt).getTime() < Date.now()) {
    return { status: "expired" };
  }
  return { status: "ok", report: record };
}

export function revokeSharedReport(token: string): boolean {
  const map = getMap();
  const record = map.get(token.trim());
  if (!record) return false;
  record.revoked = true;
  record.revokedAt = new Date().toISOString();
  map.set(record.token, record);
  flushStore(map);
  return true;
}
