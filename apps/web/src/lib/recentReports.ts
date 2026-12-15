/** Local browser memory of recent report IDs returned by /api/v1. */

const STORAGE_KEY = "dsp.recentReports.v1";
const MAX_ENTRIES = 25;

export type RecentReportEntry = {
  reportId: string;
  symbol?: string | null;
  savedAt: string;
};

function readRaw(): RecentReportEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecentReportEntry =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as RecentReportEntry).reportId === "string" &&
        typeof (item as RecentReportEntry).savedAt === "string",
    );
  } catch {
    return [];
  }
}

function writeRaw(entries: RecentReportEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_ENTRIES)),
    );
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function listRecentReports(): RecentReportEntry[] {
  return readRaw();
}

export function pushRecentReport(entry: {
  reportId: string;
  symbol?: string | null;
  savedAt?: string;
}): void {
  const reportId = entry.reportId.trim();
  if (!reportId) return;
  const savedAt = entry.savedAt ?? new Date().toISOString();
  const nextEntry: RecentReportEntry = {
    reportId,
    symbol: entry.symbol ? entry.symbol.trim().toUpperCase() : null,
    savedAt,
  };
  const existing = readRaw().filter((item) => item.reportId !== reportId);
  writeRaw([nextEntry, ...existing].slice(0, MAX_ENTRIES));
}
