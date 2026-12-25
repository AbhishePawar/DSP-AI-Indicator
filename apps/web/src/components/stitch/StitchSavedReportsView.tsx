"use client";

import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Pin,
  Search,
  Share2,
  ShieldOff,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  deleteSavedReport,
  filterAndSortSavedReports,
  loadSavedReports,
  persistSavedReports,
  updateSavedReportShareState,
  type SavedReportRecord,
} from "@/lib/reports/savedReportsLibrary";

export function StitchSavedReportsView() {
  const { user } = useAuth();
  const [reports, setReports] = useState<SavedReportRecord[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "detailed" | "simple" | "shared">("all");
  const [sort, setSort] = useState<"recent" | "health_desc" | "title_asc">("recent");

  const [shareTarget, setShareTarget] = useState<SavedReportRecord | null>(null);
  const [shareConsent, setShareConsent] = useState(false);
  const [includeOwnerName, setIncludeOwnerName] = useState(false);
  const [expiryDays, setExpiryDays] = useState(30);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setReports(loadSavedReports());
  }, []);

  const visibleReports = useMemo(
    () => filterAndSortSavedReports(reports, { query, filter, sort }),
    [reports, query, filter, sort],
  );

  function handleTogglePin(id: string) {
    const next = reports.map((r) => (r.id === id ? { ...r, pinned: !r.pinned } : r));
    setReports(next);
    persistSavedReports(next);
  }

  function handleDelete(id: string) {
    const next = deleteSavedReport(id);
    setReports(next);
  }

  function handleExportJson(report: SavedReportRecord) {
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dsp-report-${report.ticker.toLowerCase()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleConfirmShare() {
    if (!shareTarget || !shareConsent) return;
    setSharing(true);
    setShareError(null);
    try {
      const res = await fetch("/api/shared-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: shareTarget.title,
          ticker: shareTarget.ticker,
          companyName: shareTarget.companyName,
          exchange: shareTarget.exchange,
          sector: shareTarget.sector,
          researchDate: shareTarget.updatedAt,
          mode: shareTarget.mode,
          executiveSummary: shareTarget.summary,
          healthScore: shareTarget.healthScore,
          verdictLabel: shareTarget.verdictLabel,
          calculationVersion: shareTarget.calculationVersion,
          ownerDisplayName: user?.displayName ?? null,
          includeOwnerName,
          consentConfirmed: true,
          expiresInDays: expiryDays,
          citations: shareTarget.citations,
        }),
      });
      const data = (await res.json()) as {
        token?: string;
        shareUrl?: string;
        expiresAt?: string | null;
        detail?: string;
      };
      if (!res.ok || !data.token || !data.shareUrl) {
        throw new Error(data.detail || "Unable to create public link.");
      }
      const next = updateSavedReportShareState(shareTarget.id, {
        shareToken: data.token,
        shareUrl: data.shareUrl,
        shareExpiresAt: data.expiresAt ?? null,
        shareRevoked: false,
        includeOwnerName,
      });
      setReports(next);
      setShareTarget(null);
      setShareConsent(false);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Share failed.");
    } finally {
      setSharing(false);
    }
  }

  async function handleRevokeShare(report: SavedReportRecord) {
    if (!report.shareToken) return;
    try {
      await fetch(`/api/shared-reports/${encodeURIComponent(report.shareToken)}`, {
        method: "DELETE",
      });
      const next = updateSavedReportShareState(report.id, {
        shareToken: report.shareToken,
        shareUrl: null,
        shareExpiresAt: null,
        shareRevoked: true,
      });
      setReports(next);
    } catch {
      // Ignore transient failure
    }
  }

  return (
    <div data-testid="stitch-saved-reports" className="mx-auto w-full max-w-[1160px] space-y-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <p className="section-label">Research Library &amp; Public Sharing</p>
          <h1 className="font-display text-[30px] font-semibold leading-tight text-[var(--fg)]">
            Saved Reports &amp; Shared Briefs
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Reopen Simple Search and Detailed DSP AI Analysis reports with full calculation provenance, or manage revocable public share links.
          </p>
        </div>

        <Link
          href="/analysis"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
        >
          <span>New Detailed Analysis</span>
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </header>

      {/* Dynamic 12-Column Summary KPI Strip (Screen 12) */}
      <section
        aria-label="Saved reports summary metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-12"
      >
        <div className="dsp-card sm:col-span-4">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--muted)]">
            Total Saved Reports
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-[26px] font-bold tabular-nums text-[var(--fg)]">
              {reports.length}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              {reports.filter((r) => r.mode === "detailed").length} Detailed ·{" "}
              {reports.filter((r) => r.mode === "simple").length} Simple
            </span>
          </div>
        </div>
        <div className="dsp-card sm:col-span-4">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--muted)]">
            Publicly Shared Snapshots
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-[26px] font-bold tabular-nums text-[var(--accent)]">
              {reports.filter((r) => Boolean(r.shareUrl && !r.shareRevoked)).length}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              Read-only revocable links
            </span>
          </div>
        </div>
        <div className="dsp-card sm:col-span-4">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--muted)]">
            Pinned Briefs
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-[26px] font-bold tabular-nums text-[var(--fg)]">
              {reports.filter((r) => Boolean(r.pinned)).length}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              Quick-access workspace memos
            </span>
          </div>
        </div>
      </section>

      {/* Search, Filter & Sort Controls */}
      <div className="dsp-card flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
          <input
            type="text"
            data-testid="reports-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ticker, company, title, or tag…"
            className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-9 pr-3 text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="inline-flex flex-wrap rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
          {(
            [
              { id: "all", label: "All Reports" },
              { id: "detailed", label: "Detailed DSP AI Analysis" },
              { id: "simple", label: "Simple Search" },
              { id: "shared", label: "Shared Publicly" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                filter === tab.id
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          aria-label="Sort saved reports"
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          className="min-h-10 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--fg)]"
        >
          <option value="recent">Recently Updated</option>
          <option value="health_desc">Highest Health Score</option>
          <option value="title_asc">Title (A–Z)</option>
        </select>
      </div>

      {/* Report Cards */}
      {visibleReports.length === 0 ? (
        <div className="dsp-card py-12 text-center">
          <FileText className="mx-auto size-7 text-[var(--muted)] opacity-60" aria-hidden />
          <h2 className="mt-3 font-display text-[22px] font-semibold text-[var(--fg)]">
            No Saved Reports Found
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-xs text-[var(--muted)]">
            Save any Simple Search conversation or 17-Section Detailed DSP AI Analysis to
            archive its assumptions, citations, and calculation version here.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/copilot"
              className="inline-flex min-h-9 items-center rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-4 text-xs font-semibold text-[var(--fg)]"
            >
              Open Simple Search
            </Link>
            <Link
              href="/analysis"
              className="inline-flex min-h-9 items-center rounded-[8px] bg-[var(--secondary-brand)] px-4 text-xs font-semibold text-[var(--on-secondary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
            >
              Run Detailed Analysis
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visibleReports.map((report) => {
            const isShared = Boolean(report.shareUrl && !report.shareRevoked);
            return (
              <article
                key={report.id}
                data-testid={`saved-report-card-${report.ticker}`}
                className="dsp-card flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[var(--accent)]">
                        {report.ticker}
                      </span>
                      <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                        {report.mode === "detailed" ? "Detailed DSP AI" : "Simple Search"}
                      </span>
                      {isShared ? (
                        <span className="rounded-full bg-[var(--success-bg)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--success-fg)]">
                          Shared Publicly
                        </span>
                      ) : null}
                    </div>
                    {report.healthScore !== null ? (
                      <span className="font-mono text-xs font-bold tabular-nums text-[var(--fg)]">
                        {report.healthScore}/100
                      </span>
                    ) : null}
                  </div>

                  <h2 className="mt-2 font-display text-[21px] font-semibold text-[var(--fg)]">
                    {report.title}
                  </h2>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-[var(--muted)]">
                    {report.summary}
                  </p>
                  <p className="mt-2 font-mono text-[10px] text-[var(--muted)]">
                    Updated{" "}
                    {new Date(report.updatedAt).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      timeZone: "UTC",
                    })}{" "}
                    · {report.calculationVersion}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={buildAnalysisUrl({
                        symbol: report.ticker,
                        mode: report.mode === "simple" ? "simple" : "full",
                      })}
                      className="inline-flex items-center gap-1 rounded-[8px] bg-[var(--primary)] px-2.5 py-1.5 font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
                    >
                      <span>Reopen</span>
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>

                    {isShared && report.shareUrl ? (
                      <>
                        <Link
                          href={report.shareUrl}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 font-semibold text-[var(--fg)]"
                        >
                          <ExternalLink className="size-3" aria-hidden />
                          <span>View Public</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            const full = `${window.location.origin}${report.shareUrl}`;
                            void navigator.clipboard?.writeText(full);
                            setCopiedId(report.id);
                            window.setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] px-2 py-1.5 text-[var(--muted)] hover:text-[var(--fg)]"
                        >
                          {copiedId === report.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                          <span>{copiedId === report.id ? "Copied" : "Copy"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevokeShare(report)}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--danger-border)] px-2 py-1.5 text-[var(--danger-fg)]"
                        >
                          <ShieldOff className="size-3" aria-hidden />
                          <span>Revoke</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setShareTarget(report);
                          setShareConsent(false);
                          setShareError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 font-semibold text-[var(--fg)] hover:border-[var(--accent)]"
                      >
                        <Share2 className="size-3 text-[var(--accent)]" aria-hidden />
                        <span>Share</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePin(report.id)}
                      aria-label={report.pinned ? "Unpin report" : "Pin report"}
                      className={`rounded-[8px] p-1.5 ${
                        report.pinned ? "text-[var(--dsp-gold-text)]" : "text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      <Pin className="size-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportJson(report)}
                      aria-label="Export JSON snapshot"
                      className="rounded-[8px] p-1.5 text-[var(--muted)] hover:text-[var(--fg)]"
                    >
                      <Download className="size-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(report.id)}
                      aria-label="Delete saved report"
                      className="rounded-[8px] p-1.5 text-[var(--muted)] hover:text-[var(--danger-fg)]"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Share Confirmation Modal */}
      {shareTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share Saved Report"
          className="fixed inset-0 z-50 grid place-items-center bg-[#031427]/65 p-4"
        >
          <div className="w-full max-w-md rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h2 className="font-display text-[22px] font-semibold text-[var(--fg)]">
                Publish Public Share Link
              </h2>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                aria-label="Close dialog"
                className="text-[var(--muted)] hover:text-[var(--fg)]"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <p className="text-[var(--muted)]">
                Share a read-only public snapshot of <strong>{shareTarget.title}</strong>.
              </p>
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--fg)]">Link Expiry</span>
                <select
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(Number(e.target.value))}
                  className="min-h-9 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
                >
                  <option value={7}>7 days</option>
                  <option value={30}>30 days</option>
                  <option value={90}>90 days</option>
                </select>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={includeOwnerName}
                  onChange={(e) => setIncludeOwnerName(e.target.checked)}
                  className="mt-0.5 size-4 accent-[var(--accent)]"
                />
                <span>Display my name on the public report</span>
              </label>
              <label className="flex items-start gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <input
                  type="checkbox"
                  checked={shareConsent}
                  onChange={(e) => setShareConsent(e.target.checked)}
                  className="mt-0.5 size-4 accent-[var(--accent)]"
                />
                <span className="font-semibold text-[var(--fg)]">
                  I consent to making this snapshot publicly viewable via a unique revocable link.
                </span>
              </label>
              {shareError ? <p className="text-[var(--danger-fg)]">{shareError}</p> : null}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShareTarget(null)}
                  className="min-h-9 rounded-[8px] border border-[var(--border)] px-4 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!shareConsent || sharing}
                  onClick={() => void handleConfirmShare()}
                  className="min-h-9 rounded-[8px] bg-[var(--primary)] px-4 font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 disabled:opacity-50"
                >
                  {sharing ? "Publishing…" : "Create Link"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
