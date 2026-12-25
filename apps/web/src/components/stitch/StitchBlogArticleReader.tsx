"use client";

import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Clock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
import { StitchPublicFooter } from "@/components/stitch/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/stitch/StitchPublicHeader";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import {
  formatPublicationDate,
  type PublishedResearchArticle,
} from "@/lib/research/publishedSuggestions";

export function StitchBlogArticleReader({
  article,
}: {
  article: PublishedResearchArticle;
}) {
  const router = useRouter();

  function handleRunThesisInDsp() {
    try {
      window.sessionStorage.setItem(
        PENDING_FRONT_PAGE_PROMPT_KEY,
        JSON.stringify({
          prompt: article.suggestedQuestion,
          mode: article.recommendedMode === "simple" ? "quick" : "buffett",
          symbol: article.symbol ?? null,
        }),
      );
    } catch {
      // Ignore storage error
    }
    router.push(
      `/copilot?q=${encodeURIComponent(article.suggestedQuestion)}${
        article.symbol ? `&symbol=${encodeURIComponent(article.symbol)}` : ""
      }&mode=${article.recommendedMode === "simple" ? "simple" : "detailed"}`,
    );
  }

  return (
    <div data-testid="stitch-blog-article-reader" className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]">
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[840px] flex-1 px-4 py-10 sm:px-6">
        <Link
          href="/blog"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          <span>Back to Research Publications</span>
        </Link>

        <header className="mt-5 border-b border-[var(--border)] pb-7">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono font-semibold text-[var(--accent)]">
              {article.category}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[var(--muted)]">
              <Calendar className="size-3.5" aria-hidden />
              {formatPublicationDate(article.publishedAt)}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[var(--muted)]">
              <Clock className="size-3.5" aria-hidden />
              {article.readingMinutes} min read
            </span>
          </div>

          <h1 className="mt-4 font-display text-[34px] font-semibold leading-tight text-[var(--fg)] sm:text-[42px]">
            {article.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[var(--muted)]">
            {article.description}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-testid="blog-run-thesis-button"
              onClick={handleRunThesisInDsp}
              className="inline-flex min-h-11 items-center gap-2 rounded-[8px] bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
            >
              <Sparkles className="size-4" aria-hidden />
              <span>Run This Thesis in DSP AI</span>
              <ArrowUpRight className="size-4" aria-hidden />
            </button>

            {article.symbol ? (
              <Link
                href={buildAnalysisUrl({ symbol: article.symbol, mode: "full" })}
                className="inline-flex min-h-11 items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--fg)] hover:border-[var(--accent)]"
              >
                <ShieldCheck className="size-4 text-[var(--accent)]" aria-hidden />
                <span>Detailed DSP Analysis: {article.symbol}</span>
              </Link>
            ) : null}
          </div>
        </header>

        <article className="mt-8 space-y-8">
          {article.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="font-display text-[24px] font-semibold text-[var(--fg)]">
                {section.heading}
              </h2>
              <p className="mt-3 text-[15.5px] leading-[1.7] text-[var(--fg)]/90">
                {section.body}
              </p>
            </section>
          ))}
        </article>

        <aside className="mt-10 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6">
          <p className="section-label">Interactive Research Thesis Prompt</p>
          <p className="text-sm leading-relaxed text-[var(--fg)]">
            &ldquo;{article.suggestedQuestion}&rdquo;
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
            <p className="text-xs text-[var(--muted)]">
              Disclosure: Educational research publication only — not personalized investment advice.
            </p>
            <button
              type="button"
              onClick={handleRunThesisInDsp}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              <span>Run This Thesis in DSP AI</span>
              <ArrowUpRight className="size-3.5" aria-hidden />
            </button>
          </div>
        </aside>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
