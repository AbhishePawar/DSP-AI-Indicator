"use client";

import Link from "next/link";
import { ArrowRight, Calendar, Eye, Lock, ShieldCheck } from "lucide-react";

import { StitchPublicFooter } from "@/components/marketing/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/marketing/StitchPublicHeader";
import type { SharedReportSnapshotPayload } from "@/lib/reports/sharedReportStore";

export type PublicSharedReportState =
  | {
      status: "ok";
      token: string;
      createdAt: string;
      expiresAt: string | null;
      ownerDisplayName: string | null;
      viewsCount: number;
      snapshot: SharedReportSnapshotPayload;
    }
  | { status: "revoked"; revokedAt: string }
  | { status: "expired"; expiresAt: string }
  | { status: "not_found" };

export function StitchPublicSharedReportView({
  state,
}: {
  state: PublicSharedReportState;
}) {
  if (state.status !== "ok") {
    return (
      <div
        data-testid="public-shared-report-unavailable"
        className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]"
      >
        <StitchPublicHeader />
        <main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col items-center justify-center px-4 py-16 text-center">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-8 space-y-4">
            <div className="mx-auto grid size-12 place-items-center rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]">
              <Lock className="size-5" aria-hidden />
            </div>
            <h1 className="font-display text-2xl font-bold text-[var(--fg)]">
              {state.status === "revoked"
                ? "Shared Report Link Revoked"
                : state.status === "expired"
                  ? "Shared Report Link Expired"
                  : "Research Snapshot Not Found"}
            </h1>
            <p className="text-[14px] text-[var(--muted-foreground)]">
              {state.status === "revoked"
                ? "The owner of this DSP AI Indicator research snapshot has revoked public access."
                : state.status === "expired"
                  ? "This read-only snapshot link has passed its configured expiration date."
                  : "This public report token does not exist or is private."}
            </p>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
              >
                Explore DSP AI Indicator
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          </div>
        </main>
        <StitchPublicFooter />
      </div>
    );
  }

  const { snapshot, ownerDisplayName, createdAt, expiresAt, viewsCount } = state;

  return (
    <div
      data-testid="stitch-public-shared-report"
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]"
    >
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[960px] flex-1 space-y-6 px-4 py-10 sm:px-6">
        {/* Read-Only Provenance Header */}
        <header className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-bg)] px-3 py-0.5 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                <ShieldCheck className="size-3.5" aria-hidden />
                READ-ONLY VERIFIED SNAPSHOT
              </span>
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--fg)]">
                {snapshot.exchange}: {snapshot.symbol}
              </span>
              <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                {snapshot.filingTag}
              </span>
            </div>

            <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--muted-foreground)]">
              <span className="inline-flex items-center gap-1">
                <Calendar className="size-3" aria-hidden />
                {snapshot.researchDate.slice(0, 10)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Eye className="size-3" aria-hidden />
                {viewsCount} open{viewsCount === 1 ? "" : "s"}
              </span>
            </div>
          </div>

          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            {snapshot.title}
          </h1>

          <div className="mt-2 flex flex-wrap items-center gap-4 text-[12px] text-[var(--muted-foreground)]">
            {ownerDisplayName && (
              <span>
                Shared by <strong className="text-[var(--fg)]">{ownerDisplayName}</strong>
              </span>
            )}
            <span>Version: {snapshot.calculationVersion}</span>
            <span>Created: {createdAt.slice(0, 10)}</span>
            {expiresAt && <span>Expires: {expiresAt.slice(0, 10)}</span>}
          </div>
        </header>

        {/* Executive Summary & Health Score */}
        <section className="grid gap-5 md:grid-cols-12">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 md:col-span-8">
            <p className="section-label">EXECUTIVE SUMMARY</p>
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--fg)]">
              {snapshot.executiveSummary}
            </p>
          </div>
          <div className="flex flex-col items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 text-center md:col-span-4">
            <p className="section-label">FINANCIAL HEALTH SCORE</p>
            <p className="mt-2 font-mono text-4xl font-bold tabular-nums text-[var(--accent)]">
              {snapshot.healthScore !== null ? `${snapshot.healthScore}` : "—"}
              <span className="text-lg text-[var(--muted-foreground)]"> / 100</span>
            </p>
            <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
              Asset Class: {snapshot.assetClass}
            </p>
          </div>
        </section>

        {/* Key Financial Metrics Grid */}
        {snapshot.keyMetrics.length > 0 && (
          <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">VERIFIED SNAPSHOT METRICS</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {snapshot.keyMetrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-3.5"
                >
                  <p className="text-[11px] text-[var(--muted-foreground)]">{m.label}</p>
                  <p className="mt-1 font-mono text-[15px] font-bold tabular-nums text-[var(--fg)]">
                    {m.value}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Buffett, Forensic, Valuation Sections */}
        <div className="grid gap-5 md:grid-cols-2">
          {snapshot.buffettAnalysis && (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
              <p className="section-label">BUFFETT QUALITY &amp; MOAT ANALYSIS</p>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--fg)]">
                {snapshot.buffettAnalysis}
              </p>
            </section>
          )}
          {snapshot.forensicFindings && (
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
              <p className="section-label">FORENSIC &amp; GOVERNANCE FINDINGS</p>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--fg)]">
                {snapshot.forensicFindings}
              </p>
            </section>
          )}
        </div>

        {snapshot.valuationSummary && (
          <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
            <p className="section-label">INTRINSIC VALUATION SNAPSHOT</p>
            <p className="mt-2 text-[14px] text-[var(--fg)]">{snapshot.valuationSummary}</p>
            {snapshot.assumptions && snapshot.assumptions.length > 0 && (
              <ul className="mt-3 space-y-1 text-[12px] text-[var(--muted-foreground)]">
                {snapshot.assumptions.map((a, idx) => (
                  <li key={idx}>• {a}</li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Citations & CTA */}
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-4">
          <p className="section-label">CITATIONS &amp; REGULATORY DISCLAIMER</p>
          {snapshot.citations.length > 0 && (
            <ul className="space-y-1.5 text-[12px] text-[var(--muted-foreground)]">
              {snapshot.citations.map((c, idx) => (
                <li key={idx}>
                  • <strong className="text-[var(--fg)]">{c.title}</strong> ({c.source}
                  {c.period ? ` · ${c.period}` : ""})
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-4">
            <p className="max-w-xl font-mono text-[11px] text-[var(--muted-foreground)]">
              Read-only snapshot generated via DSP AI Indicator. Educational financial
              research only — not investment advice.
            </p>
            <Link
              href={`/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(snapshot.symbol)}`}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              Run Fresh Analysis on {snapshot.symbol}
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
