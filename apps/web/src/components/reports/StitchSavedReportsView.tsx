"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Copy,
  FileSearch,
  Globe,
  Lock,
  Search,
  Share2,
  Trash2,
  X,
} from "lucide-react";

import { useAuth } from "@/lib/auth/AuthProvider";
import {
  buildSocialShareUrl,
  deleteSavedReport,
  loadSavedReports,
  recordSavedReportShareClick,
  updateSavedReportShare,
  type SavedReportRecord,
  type SavedReportShareState,
  type SocialChannel,
} from "@/lib/reports/savedReportsLibrary";

type FilterTab = "all" | "detailed" | "simple" | "shared";
type SortOption = "recent" | "health" | "title";

const QUICK_CHANNELS: readonly { id: SocialChannel; label: string }[] = [
  { id: "linkedin", label: "LinkedIn" },
  { id: "x", label: "X" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "telegram", label: "Telegram" },
];

const EXTRA_CHANNELS: readonly { id: SocialChannel; label: string }[] = [
  { id: "facebook", label: "Facebook" },
  { id: "reddit", label: "Reddit" },
  { id: "email", label: "Email" },
];

export function StitchSavedReportsView() {
  const { user, session } = useAuth();
  const userSubject = user?.subject || session?.subject || "guest";

  const [reports, setReports] = useState<SavedReportRecord[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterTab>("all");
  const [sortBy, setSortBy] = useState<SortOption>("recent");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Share Modal State
  const [modalReport, setModalReport] = useState<SavedReportRecord | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [includeOwnerName, setIncludeOwnerName] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setReports(loadSavedReports(userSubject));
  }, [userSubject]);

  const counts = useMemo(() => {
    const detailed = reports.filter((r) => r.kind === "detailed").length;
    const simple = reports.filter((r) => r.kind === "simple").length;
    const shared = reports.filter((r) => r.share && !r.share.revokedAt).length;
    const totalViews = reports.reduce(
      (sum, r) => sum + (r.share && !r.share.revokedAt ? r.share.viewsCount : 0),
      0,
    );
    const totalShareClicks = reports.reduce(
      (sum, r) => sum + (r.share && !r.share.revokedAt ? r.share.shareClicksCount : 0),
      0,
    );
    const byAsset = new Map<string, number>();
    for (const r of reports) {
      byAsset.set(r.assetClass, (byAsset.get(r.assetClass) ?? 0) + 1);
    }
    const assetSummary =
      byAsset.size > 0
        ? Array.from(byAsset.entries())
            .map(([k, v]) => `${v} ${k}`)
            .join(" · ")
        : "No reports archived yet";

    return {
      total: reports.length,
      detailed,
      simple,
      shared,
      totalViews,
      totalShareClicks,
      assetSummary,
    };
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = reports.filter((r) => {
      if (filter === "detailed" && r.kind !== "detailed") return false;
      if (filter === "simple" && r.kind !== "simple") return false;
      if (filter === "shared" && (!r.share || Boolean(r.share.revokedAt))) return false;
      if (!q) return true;
      return `${r.title} ${r.symbol} ${r.symbols.join(" ")} ${r.filingTag} ${r.summary}`
        .toLowerCase()
        .includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === "health") {
        return (b.healthScore ?? -1) - (a.healthScore ?? -1);
      }
      if (sortBy === "title") {
        return a.title.localeCompare(b.title);
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [filter, reports, search, sortBy]);

  function openShareModal(report: SavedReportRecord) {
    setModalReport(report);
    setConsentChecked(false);
    setIncludeOwnerName(Boolean(report.share?.includeOwnerName));
    setShareError(null);
  }

  async function handleEnablePublicShare(report: SavedReportRecord) {
    if (!consentChecked) {
      setShareError("Please confirm explicit consent before creating a public link.");
      return;
    }
    setShareBusy(true);
    setShareError(null);
    try {
      const res = await fetch("/api/shared-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentGranted: true,
          reportId: report.id,
          ownerSubject: userSubject,
          includeOwnerName,
          ownerDisplayName: includeOwnerName ? user?.displayName ?? null : null,
          expiresInDays,
          allowIndexing: false,
          snapshot: {
            title: report.title,
            symbol: report.symbol,
            symbols: report.symbols,
            exchange: report.exchange,
            assetClass: report.assetClass,
            kind: report.kind,
            researchDate: report.updatedAt,
            filingTag: report.filingTag,
            calculationVersion: report.calculationVersion,
            executiveSummary: report.summary,
            healthScore: report.healthScore,
            keyMetrics: report.keyMetrics,
            buffettAnalysis: report.buffettSummary,
            forensicFindings: report.forensicSummary,
            valuationSummary: report.valuationSummary,
            assumptions: report.assumptions,
            citations: report.citations,
          },
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        token?: string;
        shareUrl?: string;
        createdAt?: string;
        expiresAt?: string | null;
        detail?: string;
      };
      if (!res.ok || !json.ok || !json.token || !json.shareUrl) {
        throw new Error(json.detail || `Unable to create public link (${res.status}).`);
      }
      const nextShare: SavedReportShareState = {
        token: json.token,
        shareUrl: json.shareUrl,
        createdAt: json.createdAt || new Date().toISOString(),
        expiresAt: json.expiresAt ?? null,
        includeOwnerName,
        ownerDisplayName: includeOwnerName ? user?.displayName ?? null : null,
        revokedAt: null,
        viewsCount: 0,
        shareClicksCount: 0,
      };
      const updated = updateSavedReportShare(userSubject, report.id, nextShare);
      setReports(updated);
      setModalReport(updated.find((r) => r.id === report.id) ?? null);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Sharing failed.");
    } finally {
      setShareBusy(false);
    }
  }

  async function handleRevokeShare(report: SavedReportRecord) {
    if (!report.share) return;
    setShareBusy(true);
    try {
      await fetch(`/api/shared-reports/${encodeURIComponent(report.share.token)}`, {
        method: "DELETE",
      });
      const updated = updateSavedReportShare(userSubject, report.id, null);
      setReports(updated);
      setModalReport(updated.find((r) => r.id === report.id) ?? null);
    } finally {
      setShareBusy(false);
    }
  }

  function handleChannelShare(report: SavedReportRecord, channel: SocialChannel) {
    if (!report.share || report.share.revokedAt) {
      openShareModal(report);
      return;
    }
    const updated = recordSavedReportShareClick(userSubject, report.id);
    setReports(updated);
    void fetch(`/api/shared-reports/${encodeURIComponent(report.share.token)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "share_click" }),
    }).catch(() => {});
    const url = buildSocialShareUrl(channel, report.share.shareUrl, report.title);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function handleCopyLink(report: SavedReportRecord) {
    if (!report.share || report.share.revokedAt) {
      openShareModal(report);
      return;
    }
    try {
      await navigator.clipboard.writeText(report.share.shareUrl);
      setCopiedId(report.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleDeleteReport(id: string) {
    const next = deleteSavedReport(userSubject, id);
    setReports(next);
    setConfirmDeleteId(null);
  }

  return (
    <div data-testid="stitch-saved-reports" className="mx-auto max-w-[1160px] space-y-6">
      {/* Header matching Stitch design */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            Saved Reports &amp; Shared Briefs
          </h1>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            Revisit archived DSP AI equity memos and manage consent-gated public
            filing snapshots across social channels.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (reports[0]) openShareModal(reports[0]);
          }}
          disabled={reports.length === 0}
          className="inline-flex items-center gap-2 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] disabled:opacity-50 dark:bg-[#B7C7E5] dark:text-[#031427]"
        >
          <Share2 className="size-4" aria-hidden />
          Share Featured Report
        </button>
      </header>

      {/* Top 3 KPI Summary Cards (Genuine Dynamic Counts Only) */}
      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
          <p className="text-[12px] font-bold text-[var(--muted-foreground)]">
            Total Saved Reports
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-bold tabular-nums text-[var(--fg)]">
              {counts.total}
            </span>
            <span className="truncate font-mono text-[11px] text-[var(--muted-foreground)]">
              {counts.assetSummary}
            </span>
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
          <p className="text-[12px] font-bold text-[var(--muted-foreground)]">
            Publicly Shared Snapshots
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-bold tabular-nums text-[var(--accent)]">
              {counts.shared}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
              Read-only verified links
            </span>
          </div>
        </div>

        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
          <p className="text-[12px] font-bold text-[var(--muted-foreground)]">
            Snapshot Opens &amp; Share Clicks
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-bold tabular-nums text-[var(--fg)]">
              {counts.totalViews}
            </span>
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
              {counts.totalShareClicks} share click{counts.totalShareClicks === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      </section>

      {/* Search, Sort & Filter Pill Bar */}
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"
              aria-hidden
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ticker, report title, or filing tag…"
              aria-label="Search saved reports"
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-2 pl-9 pr-3 text-[13px] text-[var(--fg)]"
            />
          </div>

          <div className="flex items-center gap-2 text-[12px]">
            <label htmlFor="reports-sort" className="font-bold text-[var(--muted-foreground)]">
              Sort:
            </label>
            <select
              id="reports-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
            >
              <option value="recent">Recently Updated</option>
              <option value="health">Highest Health Score</option>
              <option value="title">Title (A–Z)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter saved reports">
          {(
            [
              { id: "all", label: `All Reports (${counts.total})` },
              { id: "detailed", label: `Detailed DSP AI (${counts.detailed})` },
              { id: "simple", label: `Simple Search (${counts.simple})` },
              { id: "shared", label: `Shared Publicly (${counts.shared})` },
            ] as const
          ).map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(pill.id)}
                className={`rounded-full px-3.5 py-1 text-[12px] font-bold transition-colors ${
                  active
                    ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                    : "border border-[var(--border)] bg-[var(--surface-low)] text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Saved Reports List */}
      {filteredReports.length === 0 ? (
        <section className="rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--card)] p-12 text-center space-y-3">
          <FileSearch className="mx-auto size-9 text-[var(--muted-foreground)]" aria-hidden />
          <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
            {reports.length === 0
              ? "Your Research Library Is Empty"
              : "No Reports Match Your Current Filter"}
          </h2>
          <p className="mx-auto max-w-md text-[13px] text-[var(--muted-foreground)]">
            {reports.length === 0
              ? "Run a Detailed DSP AI Analysis, Simple Search conversation, or Side-by-Side Comparison and click Save Report to archive it here without re-consuming credits."
              : "Try clearing the search query or switching to All Reports."}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Link
              href="/analysis?mode=full&intent=dsp_indicator"
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              Run Detailed DSP AI Analysis
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
            <Link
              href="/copilot"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-4 py-2 text-[13px] font-bold text-[var(--fg)]"
            >
              Open Simple Search
            </Link>
          </div>
        </section>
      ) : (
        <div className="space-y-4">
          {filteredReports.map((report) => {
            const isPublic = Boolean(report.share && !report.share.revokedAt);
            return (
              <article
                key={report.id}
                data-testid={`saved-report-card-${report.id}`}
                className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 space-y-4 transition-colors hover:border-[var(--accent)]/60"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--fg)]">
                        {report.symbols.join(" · ")} · {report.exchange}
                      </span>
                      <span className="rounded-full bg-[var(--success-bg)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                        {report.kind === "detailed"
                          ? "Detailed DSP AI"
                          : report.kind === "comparison"
                            ? "Comparison Matrix"
                            : "Simple Search"}
                      </span>
                      {isPublic ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--dsp-gold-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#8A6D22] dark:text-[#EAC166]">
                          <Globe className="size-3" aria-hidden />
                          Shared Publicly · {report.share?.viewsCount ?? 0} opens
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                          <Lock className="size-3" aria-hidden />
                          Private Workspace
                        </span>
                      )}
                      <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                        {report.filingTag}
                      </span>
                    </div>

                    <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
                      {report.title}
                    </h2>
                    <p className="text-[13px] leading-relaxed text-[var(--muted-foreground)]">
                      {report.summary}
                    </p>
                  </div>

                  {/* Right Health Score & Timestamp */}
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                      Health Score
                    </p>
                    <p className="font-mono text-2xl font-bold tabular-nums text-[var(--accent)]">
                      {report.healthScore !== null ? `${report.healthScore} / 100` : "—"}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--muted-foreground)]">
                      Updated {report.updatedAt.slice(0, 10)}
                    </p>
                  </div>
                </div>

                {/* Bottom Share Strip + Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] font-bold text-[var(--muted-foreground)]">
                      Share to:
                    </span>
                    {QUICK_CHANNELS.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleChannelShare(report, ch.id)}
                        className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        {ch.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => void handleCopyLink(report)}
                      className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
                    >
                      {copiedId === report.id ? (
                        <>
                          <Check className="size-3 text-[var(--accent)]" aria-hidden />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="size-3" aria-hidden />
                          Copy Link
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openShareModal(report)}
                      className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
                    >
                      <Share2 className="size-3.5" aria-hidden />
                      More Channels
                    </button>

                    {confirmDeleteId === report.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteReport(report.id)}
                        className="rounded-[8px] bg-[var(--danger-bg)] px-3 py-1.5 text-[12px] font-bold text-[var(--danger-fg)]"
                      >
                        Confirm Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(report.id)}
                        aria-label={`Delete ${report.title}`}
                        className="inline-flex size-8 items-center justify-center rounded-[8px] border border-[var(--border)] text-[var(--muted-foreground)] hover:text-[var(--danger-fg)]"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    )}

                    <Link
                      href={report.resumeHref}
                      className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-3.5 py-1.5 text-[12px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                    >
                      Open Report
                      <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Multi-Channel Consent & Revocation Share Dialog */}
      {modalReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Manage report sharing"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#031427]/60 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-[540px] rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                  Manage Public Sharing
                </h2>
                <p className="text-[12px] text-[var(--muted-foreground)]">
                  {modalReport.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalReport(null)}
                aria-label="Close sharing dialog"
                className="rounded p-1 text-[var(--muted-foreground)] hover:text-[var(--fg)]"
              >
                <X className="size-4" />
              </button>
            </div>

            {modalReport.share && !modalReport.share.revokedAt ? (
              <div className="space-y-4">
                <div className="rounded-[8px] border border-[var(--success-border)] bg-[var(--success-bg)] p-3 text-[12px] text-[var(--success-fg)]">
                  Read-only public link is active. Private account data is stripped.
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={modalReport.share.shareUrl}
                    aria-label="Active share URL"
                    className="flex-1 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-[12px] text-[var(--fg)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(modalReport)}
                    className="rounded-[8px] bg-[#14243B] px-3 py-2 text-[12px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                  >
                    Copy
                  </button>
                </div>

                <div>
                  <p className="mb-2 text-[12px] font-bold text-[var(--fg)]">
                    Share across channels
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[...QUICK_CHANNELS, ...EXTRA_CHANNELS].map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => handleChannelShare(modalReport, ch.id)}
                        className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
                  <Link
                    href={`/r/${modalReport.share.token}`}
                    className="text-[12px] font-bold text-[var(--accent)] hover:underline"
                  >
                    Open Public Snapshot →
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleRevokeShare(modalReport)}
                    disabled={shareBusy}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-1.5 text-[12px] font-bold text-[var(--danger-fg)]"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    Revoke Public Link
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] p-3 text-[12px]">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 accent-[var(--accent)]"
                  />
                  <span>
                    I explicitly consent to publish a sanitized read-only public
                    snapshot of this report. I can revoke the link immediately at any time.
                  </span>
                </label>

                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--fg)]">
                  <input
                    type="checkbox"
                    checked={includeOwnerName}
                    onChange={(e) => setIncludeOwnerName(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  Show my name ({user?.displayName || "Analyst"}) on the public snapshot
                </label>

                <div>
                  <label htmlFor="modal-expiry" className="block text-[12px] font-bold text-[var(--fg)]">
                    Expiration Window
                  </label>
                  <select
                    id="modal-expiry"
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(Number(e.target.value))}
                    className="mt-1 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                  </select>
                </div>

                {shareError && (
                  <p role="alert" className="text-[12px] text-[var(--danger-fg)]">
                    {shareError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => void handleEnablePublicShare(modalReport)}
                  disabled={shareBusy || !consentChecked}
                  className="w-full rounded-[8px] bg-[#14243B] px-4 py-2.5 text-[13px] font-bold text-white disabled:opacity-50 dark:bg-[#B7C7E5] dark:text-[#031427]"
                >
                  {shareBusy ? "Creating public link…" : "Generate Read-Only Share Link"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
