"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Clock,
  FileSearch,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { StitchPublicFooter } from "@/components/marketing/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/marketing/StitchPublicHeader";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { PublishedResearchArticle } from "@/lib/research/publishedSuggestions";

export function StitchBlogArticleReader({
  article,
  related,
}: {
  article: PublishedResearchArticle;
  related: PublishedResearchArticle[];
}) {
  const router = useRouter();
  const { session } = useAuth();

  function launchMode(mode: "simple" | "detailed") {
    const target =
      mode === "detailed" && article.symbol
        ? `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(article.symbol)}`
        : mode === "detailed"
          ? "/analysis?mode=full&intent=dsp_indicator"
          : `/copilot?q=${encodeURIComponent(article.suggestedQuestion)}`;
    router.push(session ? target : `/login?next=${encodeURIComponent(target)}`);
  }

  return (
    <div
      data-testid="stitch-blog-article-reader"
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]"
    >
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[920px] flex-1 px-4 py-10 sm:px-6">
        <Link
          href="/blog"
          className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--muted-foreground)] hover:text-[var(--fg)]"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          Back to Research Publications
        </Link>

        <article className="mt-5 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 sm:p-8">
          <header className="space-y-3 border-b border-[var(--border)] pb-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--success-bg)] px-3 py-0.5 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                {article.category}
              </span>
              {article.symbol && (
                <span className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[var(--fg)]">
                  Ticker: {article.symbol}
                </span>
              )}
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted-foreground)]">
                <Calendar className="size-3" aria-hidden />
                {article.publishedAt.slice(0, 10)}
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted-foreground)]">
                <Clock className="size-3" aria-hidden />
                {article.readingMinutes} min read
              </span>
            </div>

            <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-[var(--fg)] sm:text-4xl">
              {article.title}
            </h1>
            <p className="text-[15px] leading-relaxed text-[var(--muted-foreground)]">
              {article.description}
            </p>
            <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
              Authored by DSP Research Editorial Desk · Verified Publication Pipeline
            </p>
          </header>

          {/* Run This Thesis in DSP AI Action Banner */}
          <div className="my-6 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--accent)]/50 bg-[var(--surface-low)] p-4">
            <div>
              <p className="flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-[var(--accent)]">
                <ShieldCheck className="size-3.5" aria-hidden />
                INTERACTIVE VERIFICATION
              </p>
              <p className="mt-0.5 text-[14px] font-bold text-[var(--fg)]">
                Run This Thesis Directly in DSP AI Indicator
              </p>
              <p className="text-[12px] text-[var(--muted-foreground)]">
                Pre-loads the research question and ticker into your authenticated workspace.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => launchMode("simple")}
                data-testid="blog-run-simple"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
              >
                <Sparkles className="size-3.5 text-[var(--accent)]" aria-hidden />
                Simple Search
              </button>
              <button
                type="button"
                onClick={() => launchMode("detailed")}
                data-testid="blog-run-detailed"
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 py-2 text-[12px] font-bold text-[var(--on-primary)] transition-opacity hover:opacity-90"
              >
                <FileSearch className="size-3.5" aria-hidden />
                Run This Thesis in DSP AI
                <ArrowRight className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>

          {/* Article Body Sections */}
          <div className="space-y-6">
            {article.sections.map((sec, idx) => (
              <section key={idx} className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
                  {sec.heading}
                </h2>
                <p className="text-[15px] leading-[1.7] text-[var(--fg)]/90">
                  {sec.body}
                </p>
              </section>
            ))}
          </div>

          {/* Regulatory Disclosure */}
          <footer className="mt-8 border-t border-[var(--border)] pt-5 text-[12px] text-[var(--muted-foreground)]">
            <p className="font-mono text-[11px] font-semibold uppercase text-[var(--fg)]">
              Editorial &amp; Research Disclosure
            </p>
            <p className="mt-1 leading-relaxed">
              This publication is provided strictly for educational financial analysis
              and methodological transparency. DSP AI Indicator is not a SEBI-registered
              investment adviser, and nothing in this brief constitutes a solicitation
              or recommendation to buy or sell any security.
            </p>
          </footer>
        </article>

        {/* Related Briefs */}
        {related.length > 0 && (
          <section className="mt-8 space-y-3">
            <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
              More Verified Publications
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {related.slice(0, 2).map((item) => (
                <Link
                  key={item.id}
                  href={`/blog/${item.slug}`}
                  className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--accent)]"
                >
                  <span className="font-mono text-[10px] font-semibold text-[var(--accent)]">
                    {item.category}
                  </span>
                  <h3 className="mt-1 font-display text-lg font-bold text-[var(--fg)]">
                    {item.title}
                  </h3>
                  <p className="mt-1 line-clamp-2 text-[12px] text-[var(--muted-foreground)]">
                    {item.description}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <StitchPublicFooter />
    </div>
  );
}
