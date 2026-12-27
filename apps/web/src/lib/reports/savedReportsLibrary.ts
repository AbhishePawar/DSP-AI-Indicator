/**
 * Client-side Saved Reports & Shared Briefs library for DSP AI Indicator.
 * Preserves original report snapshots, citations, calculation versions,
 * research mode (Simple Search vs Detailed DSP AI Analysis), and sharing status.
 */

export type SavedReportMode = "simple" | "detailed";

export type SavedReportAssetClass =
  | "equity"
  | "bank_nbfc"
  | "reit_invit"
  | "mutual_fund"
  | "etf"
  | "comparison";

export type SavedReportRecord = {
  id: string;
  title: string;
  ticker: string;
  companyName: string;
  exchange?: string;
  sector?: string;
  assetClass: SavedReportAssetClass;
  mode: SavedReportMode;
  summary: string;
  healthScore: number | null;
  verdictLabel: string;
  createdAt: string;
  updatedAt: string;
  calculationVersion: string;
  tags: string[];
  citations: string[];
  assumptions: string[];
  pinned?: boolean;
  shareToken?: string | null;
  shareUrl?: string | null;
  shareExpiresAt?: string | null;
  shareRevoked?: boolean;
  includeOwnerName?: boolean;
  snapshotPayload?: Record<string, unknown>;
};

const STORAGE_KEY = "dsp_saved_reports_library_v1";

export function loadSavedReports(): SavedReportRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedReportRecord[]) : [];
  } catch {
    return [];
  }
}

export function persistSavedReports(reports: SavedReportRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
  } catch {
    // Ignore quota / restricted browsing errors
  }
}

export function upsertSavedReport(record: SavedReportRecord): SavedReportRecord[] {
  const existing = loadSavedReports();
  const idx = existing.findIndex((r) => r.id === record.id);
  const next =
    idx >= 0
      ? existing.map((r, i) => (i === idx ? { ...r, ...record, updatedAt: new Date().toISOString() } : r))
      : [record, ...existing];
  persistSavedReports(next);
  return next;
}

export function deleteSavedReport(id: string): SavedReportRecord[] {
  const next = loadSavedReports().filter((r) => r.id !== id);
  persistSavedReports(next);
  return next;
}

export function updateSavedReportShareState(
  id: string,
  share: {
    shareToken: string | null;
    shareUrl: string | null;
    shareExpiresAt: string | null;
    shareRevoked?: boolean;
    includeOwnerName?: boolean;
  },
): SavedReportRecord[] {
  const next = loadSavedReports().map((r) =>
    r.id === id
      ? {
          ...r,
          ...share,
          updatedAt: new Date().toISOString(),
        }
      : r,
  );
  persistSavedReports(next);
  return next;
}

export function filterAndSortSavedReports(
  reports: SavedReportRecord[],
  options: {
    query: string;
    filter: "all" | "detailed" | "simple" | "shared";
    sort: "recent" | "health_desc" | "title_asc";
  },
): SavedReportRecord[] {
  const q = options.query.trim().toLowerCase();
  const filtered = reports.filter((r) => {
    if (options.filter === "detailed" && r.mode !== "detailed") return false;
    if (options.filter === "simple" && r.mode !== "simple") return false;
    if (options.filter === "shared" && (!r.shareToken || r.shareRevoked)) return false;

    if (!q) return true;
    const haystack = [
      r.title,
      r.ticker,
      r.companyName,
      r.sector ?? "",
      r.summary,
      ...r.tags,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...filtered].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    if (options.sort === "health_desc") {
      return (b.healthScore ?? -1) - (a.healthScore ?? -1);
    }
    if (options.sort === "title_asc") {
      return a.title.localeCompare(b.title);
    }
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}
