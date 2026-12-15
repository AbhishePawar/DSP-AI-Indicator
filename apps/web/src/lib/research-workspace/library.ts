import type { RecentAnalysisEntry } from "@/lib/analysis/recentAnalyses";
import type { ArchivedResearchSession } from "@/lib/copilot/sessionArchive";
import type { RecentReportEntry } from "@/lib/recentReports";

export type ResearchLibraryItem = {
  id: string;
  ticker: string;
  company: string;
  exchange?: string | null;
  reportId?: string | null;
  source: "recent" | "archive" | "report";
  analysedAt: string | null;
};

export function libraryFromRecent(
  entries: RecentAnalysisEntry[],
): ResearchLibraryItem[] {
  return entries.map((e) => ({
    id: `recent-${e.ticker}-${e.analysedAt}`,
    ticker: e.ticker.trim().toUpperCase(),
    company: e.company || e.ticker,
    exchange: e.exchange || null,
    reportId: null,
    source: "recent",
    analysedAt: e.analysedAt ?? null,
  }));
}

export function libraryFromArchive(
  sessions: ArchivedResearchSession[],
): ResearchLibraryItem[] {
  return sessions.map((s) => ({
    id: `archive-${s.ticker}-${s.analysedAt}`,
    ticker: s.ticker.trim().toUpperCase(),
    company: s.company || s.ticker,
    exchange: s.exchange || null,
    reportId: null,
    source: "archive",
    analysedAt: s.analysedAt ?? null,
  }));
}

export function libraryFromReports(
  reports: RecentReportEntry[],
): ResearchLibraryItem[] {
  return reports
    .filter((r) => Boolean(r.symbol))
    .map((r) => ({
      id: `report-${r.reportId}`,
      ticker: (r.symbol || "").trim().toUpperCase(),
      company: r.symbol || r.reportId,
      exchange: null,
      reportId: r.reportId,
      source: "report",
      analysedAt: r.savedAt ?? null,
    }));
}

export function mergeLibraryItems(
  items: ResearchLibraryItem[],
): ResearchLibraryItem[] {
  const seen = new Map<string, ResearchLibraryItem>();
  for (const item of items) {
    if (!item.ticker) continue;
    const key = item.reportId ? `report:${item.reportId}` : `${item.source}:${item.ticker}`;
    const prev = seen.get(key);
    if (!prev || (item.analysedAt ?? "") > (prev.analysedAt ?? "")) {
      seen.set(key, item);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    (b.analysedAt ?? "").localeCompare(a.analysedAt ?? ""),
  );
}
