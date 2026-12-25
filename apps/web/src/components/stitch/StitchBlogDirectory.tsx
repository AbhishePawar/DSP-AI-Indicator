"use client";

import { ArrowRight, BookOpen, Calendar, Clock, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { StitchPublicFooter } from "@/components/stitch/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/stitch/StitchPublicHeader";
import {
  formatPublicationDate,
  type PublishedResearchArticle,
} from "@/lib/research/publishedSuggestions";

export function StitchBlogDirectory({
  articles,
  source,
}: {
  articles: PublishedResearchArticle[];
  source: string;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const categories = useMemo(
    () => ["all", ...Array.from(new Set(articles.map((a) => a.category))).sort()],
    [articles],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      if (category !== "all" && a.category !== category) return false;
      if (!q) return true;
      const hay = `${a.title} ${a.description} ${a.category} ${a.symbol ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [articles, category, query]);

  return (
    <div data-testid="stitch-blog-directory" className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]">
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[1160px] flex-1 space-y-8 px-4 py-10 sm:px-6">
        <header className="max-w-3xl space-y-2">
          <p className="section-label">DSP Research Publications · Source: {source}</p>
          <h1 className="font-display text-[36px] font-semibold leading-tight text-[var(--fg)] sm:text-[42px]">
            Public Research Notes &amp; Analytical Methodology
          </h1>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            Verified publications authored and reviewed through the DSP editorial workflow.
            Private user research is never published automatically.
          </p>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search research articles, themes, or tickers…"
              className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-9 pr-3 text-xs text-[var(--fg)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                  category === cat
                    ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                    : "border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {cat === "all" ? "All Topics" : cat}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="dsp-card py-12 text-center text-sm text-[var(--muted)]">
            <BookOpen className="mx-auto mb-2 size-6 opacity-60" aria-hidden />
            No published research articles matched your search.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((article) => (
              <article
                key={article.slug}
                className="dsp-card dsp-interactive flex flex-col justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono font-semibold text-[var(--accent)]">
                      {article.category}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[var(--muted)]">
                      <Clock className="size-3" aria-hidden />
                      {article.readingMinutes} min
                    </span>
                  </div>

                  <Link href={`/blog/${article.slug}`}>
                    <h2 className="mt-3 font-display text-[22px] font-semibold leading-snug text-[var(--fg)] hover:text-[var(--accent)]">
                      {article.title}
                    </h2>
                  </Link>
                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-[var(--muted)]">
                    {article.description}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[var(--border)] pt-3 text-xs">
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted)]">
                    <Calendar className="size-3" aria-hidden />
                    {formatPublicationDate(article.publishedAt)}
                  </span>
                  <Link
                    href={`/blog/${article.slug}`}
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                  >
                    <span>Read Note</span>
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <StitchPublicFooter />
    </div>
  );
}
