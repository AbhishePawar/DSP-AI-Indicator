/**
 * Institutional export helpers — serialize comparison model only.
 * No recalculation. PDF via sandboxed browser print; DOCX unavailable (documented).
 */

import { isPreviewFixtureResearchView } from "@/lib/company-analysis/exportView";
import {
  EXPORT_HTML_CSP_META,
  PreviewFixtureExportError,
  escapeCsvCell,
  escapeHtml,
  hasSyntheticPreviewMarkers,
  printHtmlDocument,
  safeDownloadFilename,
} from "@/lib/launch/safeText";
import { committeeMemoToHtml, isPreviewFixtureMemo } from "./mapCommitteeMemo";
import type { ComparisonWorkspaceModel } from "./types";

/**
 * Returns true if the comparison workspace contains any synthetic preview
 * fixture slot or preview mode is active.
 */
export function isPreviewFixtureComparison(
  model: ComparisonWorkspaceModel,
): boolean {
  if (
    model.slots.some(
      (slot) =>
        (slot.view != null && isPreviewFixtureResearchView(slot.view)) ||
        hasSyntheticPreviewMarkers({
          ids: [slot.correlationId],
          texts: [slot.company],
        }),
    )
  ) {
    return true;
  }
  if (isPreviewFixtureMemo(model.committeeMemo)) {
    return true;
  }
  return hasSyntheticPreviewMarkers({
    versions: [model.version],
    texts: [model.disclaimer, model.executive.overall],
  });
}

function assertExportableComparison(model: ComparisonWorkspaceModel): void {
  if (isPreviewFixtureComparison(model)) {
    throw new PreviewFixtureExportError();
  }
}

export function comparisonToJson(model: ComparisonWorkspaceModel): string {
  assertExportableComparison(model);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      source: "dsp_platform institutional company comparison (client-orchestrated /analyse)",
      note: "Display snapshot only — no client-side scoring or investment decisions.",
      kind: model.kind,
      version: model.version,
      disclaimer: model.disclaimer,
      buffettDisclaimer: model.buffettDisclaimer,
      symbols: model.symbols,
      weightingProfileId: model.weightingProfileId,
      executive: model.executive,
      scorecard: model.scorecard,
      winnerMatrix: model.winnerMatrix,
      tradeOffs: model.tradeOffs,
      valuation: model.valuation,
      qualityModules: model.qualityModules,
      evidence: model.evidence,
      evidenceStrength: model.evidenceStrength,
      contradictoryEvidence: model.contradictoryEvidence,
      whyNot: model.whyNot,
      committeeMemo: model.committeeMemo,
      sectorContext: model.sectorContext,
      sensitivity: model.sensitivity,
      explainability: model.explainability,
      intelligence: model.intelligence,
      buffettPreference: model.buffettPreference,
      heatmap: model.heatmap,
      scenarios: model.scenarios,
      portfolioFit: model.portfolioFit,
      coverageNotes: model.coverageNotes,
      institutionalQuestions: model.institutionalQuestions,
      exportFormats: {
        json: true,
        csv: true,
        printPdf: true,
        html: true,
        docx: false,
        docxNote:
          "Native DOCX generation is not available in current export patterns — use Print/PDF or HTML.",
      },
    },
    null,
    2,
  );
}

export function committeeMemoToJson(model: ComparisonWorkspaceModel): string {
  assertExportableComparison(model);
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      source: "dsp_platform investment committee memo (presentation assembly)",
      note: "Assists IC review — never produces the investment decision. Native DOCX unavailable.",
      memo: model.committeeMemo,
    },
    null,
    2,
  );
}

export { committeeMemoToHtml, isPreviewFixtureMemo, printHtmlDocument };

export function comparisonToCsv(model: ComparisonWorkspaceModel): string {
  assertExportableComparison(model);
  const header = ["dimension", ...model.symbols];
  const rows: string[][] = [header];

  for (const row of model.winnerMatrix) {
    const bySymbol = new Map(row.cells.map((c) => [c.symbol, c.display]));
    rows.push([
      row.label,
      ...model.symbols.map((s) => bySymbol.get(s) ?? "Data unavailable."),
    ]);
  }

  rows.push([]);
  rows.push(["field", "value"]);
  rows.push(["winnerSummary", model.executive.winnerSummary]);
  rows.push(["confidence", model.executive.confidence]);
  rows.push(["coverage", model.executive.coverage]);
  rows.push(["buffettDisclaimer", model.buffettDisclaimer]);

  return rows.map((r) => r.map((c) => escapeCsvCell(c)).join(",")).join("\n");
}

export function comparisonToHtml(model: ComparisonWorkspaceModel): string {
  assertExportableComparison(model);
  const matrixRows = model.winnerMatrix
    .map((row) => {
      const cells = model.symbols
        .map((sym) => {
          const cell = row.cells.find((c) => c.symbol === sym);
          const display = escapeHtml(cell?.display ?? "Data unavailable.");
          const medal = cell?.medal ? ` [${escapeHtml(cell.medal)}]` : "";
          return `<td>${display}${medal}</td>`;
        })
        .join("");
      return `<tr><th scope="row">${escapeHtml(row.label)}</th>${cells}</tr>`;
    })
    .join("");

  const tradeOffs = model.tradeOffs
    .map(
      (t) =>
        `<li><strong>${escapeHtml(t.dimension)}:</strong> ${escapeHtml(t.summary)}</li>`,
    )
    .join("");

  const scorecardRows = model.scorecard
    .map((row) => {
      const cells = model.symbols
        .map((sym) => {
          const cell = row.cells.find((c) => c.symbol === sym);
          return `<td>${escapeHtml(cell?.display ?? "Data unavailable.")}</td>`;
        })
        .join("");
      return `<tr><th scope="row">${escapeHtml(row.label)}</th>${cells}</tr>`;
    })
    .join("");

  const whyNot = model.whyNot
    .map(
      (w) =>
        `<li><strong>${escapeHtml(w.symbol)}:</strong> ${escapeHtml(w.reasons.map((r) => r.reason).join(" · "))}</li>`,
    )
    .join("");

  const symbolHeaders = model.symbols
    .map((s) => `<th>${escapeHtml(s)}</th>`)
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
${EXPORT_HTML_CSP_META}
<title>Institutional Company Comparison — ${escapeHtml(model.symbols.join(" vs "))}</title>
<style>
  body { font-family: Georgia, serif; margin: 2rem; color: #111; }
  h1,h2 { font-family: system-ui, sans-serif; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
  th, td { border: 1px solid #ccc; padding: 0.4rem 0.6rem; text-align: left; }
  .disclaimer { font-size: 0.85rem; color: #444; max-width: 60rem; }
  @media print { body { margin: 1rem; } }
</style>
</head>
<body>
<h1>Institutional Company Comparison</h1>
<p class="disclaimer">${escapeHtml(model.disclaimer)}</p>
<p class="disclaimer">${escapeHtml(model.buffettDisclaimer)}</p>
<p class="disclaimer">Weighting profile (presentation only): ${escapeHtml(model.weightingProfileId)}. Analytical outputs unchanged.</p>
<h2>Executive Summary</h2>
<p>${escapeHtml(model.executive.overall)}</p>
<p>${escapeHtml(model.executive.institutionalSummary)}</p>
<p><strong>Winners:</strong> ${escapeHtml(model.executive.winnerSummary)}</p>
<h2>Executive Scorecard</h2>
<table>
<thead><tr><th>Metric</th>${symbolHeaders}</tr></thead>
<tbody>${scorecardRows}</tbody>
</table>
<h2>Winner Matrix</h2>
<table>
<thead><tr><th>Dimension</th>${symbolHeaders}</tr></thead>
<tbody>${matrixRows}</tbody>
</table>
<h2>Trade-offs</h2>
<ul>${tradeOffs || "<li>Data unavailable.</li>"}</ul>
<h2>Why Not</h2>
<ul>${whyNot || "<li>Data unavailable.</li>"}</ul>
<p><em>Exported ${escapeHtml(model.generatedAt)}. Print this page for PDF. Native DOCX unavailable. The platform never produces the investment decision.</em></p>
</body>
</html>`;
}

export function downloadText(filename: string, content: string, mime: string) {
  if (typeof document === "undefined") return;
  const contentType =
    mime.startsWith("text/") && !mime.includes("charset=")
      ? `${mime};charset=utf-8`
      : mime;
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = safeDownloadFilename(filename);
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
