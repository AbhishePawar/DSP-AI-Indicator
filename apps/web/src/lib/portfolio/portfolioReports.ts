import {
  downloadText,
  type ExportFormatId,
} from "@/lib/analysis/sprint7Reports";
import type { PortfolioWorkspaceView } from "./portfolioWorkspace";

export type PortfolioReportKind =
  | "portfolio_report"
  | "allocation_report"
  | "risk_report"
  | "watchlist_report";

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function buildMarkdown(
  view: PortfolioWorkspaceView,
  kind: PortfolioReportKind,
): string {
  const lines: string[] = [
    `# DSP Portfolio Report (${kind.replace(/_/g, " ")})`,
    "",
    `Version: ${view.version}`,
    "",
    "## Overview",
    `- Portfolio Value: ${view.overview.portfolioValue.value ?? "Unavailable"}`,
    `- Cash %: ${view.overview.cashPercent.value ?? "Unavailable"}`,
    `- Average MOS: ${view.overview.averageMos.value ?? "Unavailable"}`,
    `- Risk Score: ${view.overview.portfolioRiskScore.value ?? "Unavailable"}`,
    "",
    "## Holdings",
    ...view.holdings.map(
      (h) =>
        `- ${h.symbol} (${h.name}): Weight=${h.weight ?? "Unavailable"}%, MOS=${h.marginOfSafety ?? "Unavailable"}%`,
    ),
  ];

  if (kind === "risk_report") {
    lines.push("", "## Top Risks", ...view.risk.topRisks.map((r) => `- ${r}`));
  }
  if (kind === "watchlist_report") {
    lines.push(
      "",
      "## Watchlist",
      ...view.watchlist.map((w) => `- ${w.symbol}: ${w.reasonToWatch}`),
    );
  }
  if (kind === "allocation_report") {
    lines.push(
      "",
      "## Sector Allocation",
      ...view.allocations.sector.map((s) => `- ${s.label}: ${s.weight.toFixed(1)}%`),
    );
  }

  return lines.join("\n");
}

function buildHtml(
  view: PortfolioWorkspaceView,
  kind: PortfolioReportKind,
): string {
  const rows = view.holdings
    .map(
      (h) =>
        `<tr><td>${h.symbol}</td><td>${h.name}</td><td>${h.sector}</td><td>${h.weight ?? "Unavailable"}</td><td>${h.marginOfSafety ?? "Unavailable"}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"/><title>${kind}</title></head><body><h1>Portfolio Report: ${kind}</h1><table><thead><tr><th>Symbol</th><th>Name</th><th>Sector</th><th>Weight %</th><th>MOS %</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
}

function buildCsv(view: PortfolioWorkspaceView): string {
  const rows: string[][] = [
    ["symbol", "name", "sector", "weight", "marginOfSafety"],
    ...view.holdings.map((h) => [
      h.symbol,
      h.name,
      h.sector,
      String(h.weight ?? "Unavailable"),
      String(h.marginOfSafety ?? "Unavailable"),
    ]),
  ];
  return rows.map((r) => r.map(csvEscape).join(",")).join("\n");
}

export function exportPortfolioReport(
  view: PortfolioWorkspaceView,
  kind: PortfolioReportKind,
  format: ExportFormatId,
): { ok: true } | { ok: false; reason: string } {
  if (format === "pdf" || format === "docx") {
    return {
      ok: false,
      reason:
        "PDF and DOCX generation require a backend report service (placeholder only).",
    };
  }

  const base = `dsp-${kind.replace(/_/g, "-")}`;
  if (format === "json") {
    downloadText(
      `${base}.json`,
      JSON.stringify({ kind, ...view }, null, 2),
      "application/json",
    );
    return { ok: true };
  }
  if (format === "csv") {
    downloadText(`${base}.csv`, buildCsv(view), "text/csv");
    return { ok: true };
  }
  if (format === "html") {
    downloadText(`${base}.html`, buildHtml(view, kind), "text/html");
    return { ok: true };
  }
  downloadText(`${base}.md`, buildMarkdown(view, kind), "text/markdown");
  return { ok: true };
}
