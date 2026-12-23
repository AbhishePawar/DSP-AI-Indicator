"use client";

import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Clock,
  ExternalLink,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { buildAnalysisUrl, type ResearchMode } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  formatPublicationDate,
  type PublishedResearchArticle,
} from "@/lib/research/publishedSuggestions";
import { cn } from "@/lib/utils";

/**
 * Stitch Research Article Reader with "Run This Thesis in DSP AI" handoff.
 * Transfers thesis query + chosen mode (Simple Search or Detailed DSP AI Analysis)
 * directly to the research engine, preserving context through /login?next=... for guests.
 */
export function StitchBlogArticleReader({
  article,
  recentBriefs,
}: {
  article: PublishedResearchArticle;
  recentBriefs: PublishedResearchArticle[];
}) {
  const router = useRouter();
  const { status, session } = useAuth();
  const isAuthenticated = status === "authenticated" && Boolean(session);

  const [selectedMode, setSelectedMode] = useState<ResearchMode>(
    article.recommendedMode || "full",
  );

  function buildThesisTarget(mode: ResearchMode): string {
    if (mode === "full" && article.symbol) {
      return buildAnalysisUrl({
        symbol: article.symbol,
        mode: "full",
        intent: "dsp_indicator",
      });
    }
    const qs = new URLSearchParams({
      q: article.suggestedQuestion,
      mode: mode === "full" ? "detailed" : "simple",
      source: `blog:${article.slug}`,
    });
    if (article.symbol) qs.set("symbol", article.symbol);
    return `/copilot?${qs.toString()}`;
  }

  function handleRunThesis() {
    const target = buildThesisTarget(selectedMode);
    if (!isAuthenticated) {
      router.push(`/login?next=${encodeURIComponent(target)}`);
      return;
    }
    router.push(target);
  }

  return (
    <main className="mx-auto max-w-[920px] px-4 py-10 sm:px-6 sm:py-14">
      <Link
        href="/blog"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--dsp-secondary)] hover:underline"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        <span>Back to DSP Research Publications</span>
      </Link>

      {/* Article Header */}
      <header className="mt-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="rounded-full bg-[var(--dsp-secondary-container)] px-3 py-1 font-bold text-[var(--dsp-on-secondary-container)]">
            {article.category}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted)]">
            <Calendar className="size-3.5" aria-hidden />
            {formatPublicationDate(article.publishedAt)}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted)]">
            <Clock className="size-3.5" aria-hidden />
            {article.readingMinutes} min read
          </span>
          {article.symbol && (
            <span className="rounded bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--fg)]">
              Focus: {article.symbol}
            </span>
          )}
        </div>

        <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold leading-tight tracking-tight text-[var(--fg)] sm:text-5xl">
          {article.title}
        </h1>

        <p className="text-base leading-relaxed text-[var(--muted)] sm:text-lg">
          {article.description}
        </p>

        {/* Byline + Run This Thesis in DSP AI Bar */}
        <div className="flex flex-col gap-4 border-y border-[var(--border)] py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-[var(--fg)]">
              {article.authorName || "DSP Equity Research Desk"}
            </p>
            <p className="text-xs text-[var(--muted)]">
              {article.authorRole || "Evidence-First Methodology & Primary Filings"}
              {article.dataAsOf ? ` · Data as of ${article.dataAsOf}` : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Choose research mode for thesis"
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5 text-xs"
            >
              <button
                type="button"
                onClick={() => setSelectedMode("simple")}
                aria-pressed={selectedMode === "simple"}
                className={cn(
                  "rounded-md px-2.5 py-1 font-bold transition-colors",
                  selectedMode === "simple"
                    ? "bg-[var(--card)] text-[var(--fg)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--fg)]",
                )}
              >
                Simple Search
              </button>
              <button
                type="button"
                onClick={() => setSelectedMode("full")}
                aria-pressed={selectedMode === "full"}
                className={cn(
                  "rounded-md px-2.5 py-1 font-bold transition-colors",
                  selectedMode === "full"
                    ? "bg-[var(--card)] text-[var(--dsp-secondary)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--fg)]",
                )}
              >
                Detailed DSP AI Analysis
              </button>
            </div>

            <button
              type="button"
              onClick={handleRunThesis}
              data-testid="blog-run-thesis-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--dsp-primary)] px-4 py-2 text-xs font-bold text-[var(--dsp-on-primary)] transition-opacity hover:opacity-90"
            >
              <Sparkles className="size-3.5" aria-hidden />
              <span>Run This Thesis in DSP AI</span>
            </button>
          </div>
        </div>
      </header>

      {/* Article Body */}
      <article className="mt-8 space-y-8">
        {article.sections.map((section) => (
          <section key={section.heading} className="space-y-3">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-[var(--fg)]">
              {section.heading}
            </h2>
            <p className="text-[15.5px] leading-relaxed text-[var(--fg)]/90">
              {section.body}
            </p>
          </section>
        ))}

        {/* Optional Structured Evidence Table */}
        {article.evidenceTable && article.evidenceTable.rows.length > 0 && (
          <section className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full min-w-[520px] border-collapse text-left">
              <caption className="sr-only">
                {article.evidenceTable.caption}
              </caption>
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-xs font-bold text-[var(--muted)]">
                  {article.evidenceTable.headers.map((header, idx) => (
                    <th
                      key={header}
                      scope="col"
                      className={cn("px-4 py-3", idx > 0 && "text-right")}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono text-xs tabular-nums">
                {article.evidenceTable.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className={cn(
                          "px-4 py-3",
                          cIdx === 0
                            ? "font-semibold text-[var(--fg)]"
                            : "text-right text-[var(--muted)]",
                        )}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Citations if attached */}
        {article.citations && article.citations.length > 0 && (
          <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Verified Sources &amp; References
            </h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {article.citations.map((cit, i) => (
                <li key={i}>
                  {cit.url ? (
                    <a
                      href={cit.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded bg-[var(--surface-2)] px-2.5 py-1 font-mono text-xs text-[var(--dsp-secondary)] hover:underline"
                    >
                      <span>{cit.label}</span>
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ) : (
                    <span className="rounded bg-[var(--surface-2)] px-2.5 py-1 font-mono text-xs text-[var(--fg)]">
                      {cit.label}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>

      {/* Interactive Research Prompt Callout */}
      <aside className="mt-10 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--dsp-secondary)]">
            <ShieldCheck className="size-4" aria-hidden />
            <span>Reproduce This Research in Your Workspace</span>
          </span>
          <span className="font-mono text-[11px] text-[var(--muted)]">
            {isAuthenticated
              ? "Opens directly in your authenticated session"
              : "Sign-in prompt preserves your thesis automatically"}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[var(--fg)]">
          &ldquo;{article.suggestedQuestion}&rdquo;
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--muted)]">
            {article.disclosure ||
              "Published for educational and analytical research only. Not investment advice."}
          </p>
          <button
            type="button"
            onClick={handleRunThesis}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dsp-primary)] px-4 py-2 text-xs font-bold text-[var(--dsp-on-primary)] hover:opacity-90"
          >
            <span>Run This Thesis in DSP AI</span>
            <ArrowRight className="size-3.5" aria-hidden />
          </button>
        </div>
      </aside>

      {/* Recent DSP Research Briefs (Dynamically Synced) */}
      {recentBriefs.length > 0 && (
        <section
          aria-label="Recent DSP Research Briefs"
          className="mt-14 border-t border-[var(--border)] pt-10"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold text-[var(--fg)]">
              Recent DSP Research Briefs
            </h2>
            <Link
              href="/blog"
              className="text-xs font-bold text-[var(--dsp-secondary)] hover:underline"
            >
              Browse archive
            </Link>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {recentBriefs.slice(0, 3).map((brief) => (
              <Link
                key={brief.id}
                href={`/blog/${brief.slug}`}
                className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--dsp-secondary)]"
              >
                <div className="space-y-1.5">
                  <span className="font-mono text-[11px] font-semibold text-[var(--dsp-secondary)]">
                    {brief.category} · {formatPublicationDate(brief.publishedAt)}
                  </span>
                  <h3 className="text-sm font-bold leading-snug text-[var(--fg)]">
                    {brief.title}
                  </h3>
                  <p className="line-clamp-2 text-xs text-[var(--muted)]">
                    {brief.description}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
