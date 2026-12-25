"use client";

import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  FileWarning,
  Printer,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";

import { StitchPublicFooter } from "@/components/stitch/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/stitch/StitchPublicHeader";
import type { SharedReportSnapshot } from "@/lib/reports/sharedReportStore";

export function StitchPublicSharedReportView({
  status,
  report,
}: {
  status: "ok" | "revoked" | "expired" | "not_found";
  report: SharedReportSnapshot | null;
}) {
  return (
    <div data-testid="stitch-public-shared-report" className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]">
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-10 sm:px-6">
        {status !== "ok" || !report ? (
          <section
            data-testid="shared-report-unavailable"
            className="mx-auto max-w-lg rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-[var(--shadow-md)]"
          >
            <span className="mx-auto grid size-12 place-items-center rounded-[12px] border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning-fg)]">
              {status === "revoked" ? (
                <AlertTriangle className="size-6" aria-hidden />
              ) : (
                <FileWarning className="size-6" aria-hidden />
              )}
            </span>
            <h1 className="mt-4 font-display text-[26px] font-semibold text-[var(--fg)]">
              {status === "revoked"
                ? "Shared Report Link Revoked"
                : status === "expired"
                  ? "Shared Report Link Expired"
                  : "Shared Report Not Found"}
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
              {status === "revoked"
                ? "The owner of this research snapshot has revoked public access. Private reports remain protected and inaccessible."
                : status === "expired"
                  ? "This public sharing link has reached its expiry date."
                  : "This shared link is invalid or does not exist. Private research reports cannot be accessed via guessed identifiers."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/"
                className="inline-flex min-h-10 items-center rounded-[8px] bg-[var(--primary)] px-5 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
              >
                Explore DSP AI Indicator
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-10 items-center rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-5 text-xs font-semibold text-[var(--fg)]"
              >
                Sign In
              </Link>
            </div>
          </section>
        ) : (
          <article className="institutional-report-print space-y-6">
            <header className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-sm)]">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--on-primary)]">
                      <ShieldCheck className="size-3" aria-hidden />
                      Read-Only Verified Snapshot
                    </span>
                    <span className="font-mono text-[var(--muted)]">
                      {report.ticker} · {report.exchange} · {report.sector}
                    </span>
                  </div>

                  <h1 className="mt-2.5 font-display text-[32px] font-semibold leading-tight text-[var(--fg)]">
                    {report.title}
                  </h1>

                  <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-[var(--muted)]">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Calendar className="size-3.5" aria-hidden />
                      Research Date:{" "}
                      {new Date(report.researchDate).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                        timeZone: "UTC",
                      })}
                    </span>
                    <span className="font-mono">Version: {report.calculationVersion}</span>
                    {report.includeOwnerName && report.ownerDisplayName ? (
                      <span>Curated by {report.ownerDisplayName}</span>
                    ) : null}
                  </div>
                </div>

                {report.healthScore !== null ? (
                  <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-right">
                    <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                      Financial Health Score
                    </p>
                    <p className="font-mono text-[28px] font-bold tabular-nums text-[var(--accent)]">
                      {report.healthScore}
                      <span className="text-xs font-normal text-[var(--muted)]">/100</span>
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="print:hidden mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
                <span className="text-xs text-[var(--muted)]">
                  Verdict: <strong className="text-[var(--fg)]">{report.verdictLabel}</strong>
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-xs font-semibold text-[var(--fg)]"
                  >
                    <Printer className="size-3.5" aria-hidden />
                    <span>Print / PDF</span>
                  </button>
                  <Link
                    href={`/analysis?symbol=${encodeURIComponent(report.ticker)}&mode=full`}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--secondary-brand)] px-4 text-xs font-semibold text-[var(--on-secondary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
                  >
                    <span>Run Live Research on {report.ticker}</span>
                    <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </div>
              </div>
            </header>

            <section className="dsp-card space-y-3">
              <p className="section-label">Executive Summary</p>
              <p className="text-sm leading-relaxed text-[var(--fg)]">
                {report.executiveSummary}
              </p>

              {report.keyMetrics.length > 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-4">
                  {report.keyMetrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                    >
                      <p className="font-mono text-[10px] uppercase text-[var(--muted)]">{m.label}</p>
                      <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-[var(--fg)]">
                        {m.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            {report.sections.map((section) => (
              <section key={section.id} className="report-module dsp-card space-y-3">
                <h2 className="font-display text-[22px] font-semibold text-[var(--fg)]">
                  {section.title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--fg)]/90">{section.summary}</p>
                {section.metrics && section.metrics.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                    {section.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                      >
                        <p className="font-mono text-[10px] uppercase text-[var(--muted)]">
                          {m.label}
                        </p>
                        <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--fg)]">
                          {m.value}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ))}

            <footer className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-2)] p-5 text-xs text-[var(--muted)]">
              <p className="font-semibold text-[var(--fg)]">Limitations &amp; Disclosures</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {report.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </footer>
          </article>
        )}
      </main>

      <StitchPublicFooter />
    </div>
  );
}
