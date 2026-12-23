/**
 * EPIC-F006 — Export session holdings snapshot only.
 * No portfolio value / return / risk calculations.
 */

import {
  EXPORT_HTML_CSP_META,
  escapeCsvCell,
  escapeHtml,
  printHtmlDocument,
  safeDownloadFilename,
} from "@/lib/launch/safeText";
import type { PortfolioActivity, PortfolioHolding } from "@/lib/portfolio/model";

export type PortfolioExportSnapshot = {
  exportedAt: string;
  source: string;
  note: string;
  portfolioId: string;
  portfolioName: string;
  holdingsCount: number;
  watchlistCount: number;
  holdings: Array<{
    ticker: string;
    company: string;
    sector: string;
    recommendation: string;
    researchAvailable: boolean;
  }>;
  watchlist: string[];
  activities: PortfolioActivity[];
};

export function buildPortfolioExportSnapshot(args: {
  portfolioId: string;
  portfolioName: string;
  holdings: PortfolioHolding[];
  watchlist: string[];
  activities: PortfolioActivity[];
}): PortfolioExportSnapshot {
  return {
    exportedAt: new Date().toISOString(),
    source: "session UserPortfolio holdings — no /api/v1 portfolio analytics",
    note: "Display snapshot only. Allocation %, returns, and risk are not computed here.",
    portfolioId: args.portfolioId,
    portfolioName: args.portfolioName,
    holdingsCount: args.holdings.length,
    watchlistCount: args.watchlist.length,
    holdings: args.holdings.map((h) => ({
      ticker: h.ticker,
      company: h.company,
      sector: h.sector,
      recommendation: h.recommendation,
      researchAvailable: h.researchAvailable,
    })),
    watchlist: args.watchlist,
    activities: args.activities.slice(0, 50),
  };
}

export function portfolioSnapshotToJson(snapshot: PortfolioExportSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

export function portfolioSnapshotToCsv(snapshot: PortfolioExportSnapshot): string {
  const rows: string[][] = [
    ["ticker", "company", "sector", "recommendation", "researchAvailable"],
    ...snapshot.holdings.map((h) => [
      h.ticker,
      h.company,
      h.sector,
      h.recommendation,
      String(h.researchAvailable),
    ]),
  ];
  return rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n");
}

export function portfolioSnapshotToHtml(snapshot: PortfolioExportSnapshot): string {
  const rows = snapshot.holdings
    .map(
      (h) =>
        `<tr><td>${escapeHtml(h.ticker)}</td><td>${escapeHtml(h.company)}</td><td>${escapeHtml(h.sector)}</td><td>${escapeHtml(h.recommendation)}</td><td>${escapeHtml(String(h.researchAvailable))}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/>${EXPORT_HTML_CSP_META}<title>${escapeHtml(snapshot.portfolioName)}</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:6px;text-align:left}</style>
</head><body>
<h1>${escapeHtml(snapshot.portfolioName)}</h1>
<p>${escapeHtml(snapshot.note)}</p>
<p>Holdings: ${escapeHtml(String(snapshot.holdingsCount))} · Watchlist: ${escapeHtml(String(snapshot.watchlistCount))}</p>
<table><thead><tr><th>Ticker</th><th>Company</th><th>Sector</th><th>Recommendation</th><th>Research</th></tr></thead>
<tbody>${rows || "<tr><td colspan=\"5\">Data unavailable.</td></tr>"}</tbody></table>
<p><em>Exported ${escapeHtml(snapshot.exportedAt)}.</em></p>
</body></html>`;
}

export { printHtmlDocument };

const ACTIVE_MIME_RE = /^(?:text\/html|image\/svg\+xml|application\/xhtml\+xml)\b/i;

export function downloadText(
  filename: string,
  content: string,
  mime: string,
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const safeName = safeDownloadFilename(filename, "portfolio-export.txt");
  const normalizedMime = ACTIVE_MIME_RE.test(mime.trim())
    ? "text/plain;charset=utf-8"
    : mime.startsWith("text/") && !mime.includes("charset=")
      ? `${mime};charset=utf-8`
      : mime;
  const blob = new Blob([content], { type: normalizedMime });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
