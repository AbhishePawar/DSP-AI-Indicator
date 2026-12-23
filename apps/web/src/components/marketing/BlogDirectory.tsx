"use client";

import { ArrowUpRight, BookOpen, Calendar, Clock, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  formatPublicationDate,
  selectEligibleResearchArticles,
  SUGGESTION_CATEGORIES,
  type PublishedResearchArticle,
  type ResearchSuggestionCategory,
} from "@/lib/research/publishedSuggestions";

export interface BlogDirectoryProps {
  initialArticles?: PublishedResearchArticle[];
  initialSource?: "backend" | "dev-fixture" | "unconfigured";
}

export function BlogDirectory({
  initialArticles = [],
  initialSource = "unconfigured",
}: BlogDirectoryProps) {
  const [articles, setArticles] = useState<PublishedResearchArticle[]>(() =>
    selectEligibleResearchArticles(initialArticles),
  );
  const [feedSource, setFeedSource] = useState<
    "backend" | "dev-fixture" | "unconfigured"
  >(initialSource);
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<ResearchSuggestionCategory>("All");

  useEffect(() => {
    let active = true;
    fetch("/api/publications?limit=30", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            source?: "backend" | "dev-fixture" | "unconfigured";
            articles?: PublishedResearchArticle[];
          } | null,
        ) => {
          if (!active || !data?.articles) return;
          setArticles(selectEligibleResearchArticles(data.articles));
          if (data.source) setFeedSource(data.source);
        },
      )
      .catch(() => {
        // Retain current articles silently on transient network errors.
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((article) => {
      if (category !== "All" && article.category !== category) return false;
      if (!q) return true;
      return (
        article.title.toLowerCase().includes(q) ||
        article.description.toLowerCase().includes(q) ||
        article.category.toLowerCase().includes(q) ||
        (article.symbol?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [articles, category, searchQuery]);

  return (
    <main className="mx-auto max-w-[1160px] px-5 py-14 sm:px-8">
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)]">
          DSP Research Publications
        </p>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(2rem,4vw,3rem)] font-bold tracking-tight text-[var(--fg)] [text-wrap:balance]">
          Research notes &amp;{" "}
          <span className="italic text-[var(--accent)]">methodology</span>
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)]">
          Published public research guides from DSP AI Indicator. Every article
          automatically powers editable starter questions on the research
          workspace.
        </p>
      </div>

      <div className="mx-auto mt-8 max-w-2xl">
        <label htmlFor="dsp-blog-search" className="sr-only">
          Search DSP research publications
        </label>
        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 shadow-[var(--shadow-sm)] focus-within:border-[var(--accent)]">
          <Search
            className="size-4 shrink-0 text-[var(--muted)]"
            aria-hidden="true"
          />
          <input
            id="dsp-blog-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by topic, sector, methodology, or symbol..."
            className="w-full bg-transparent text-sm text-[var(--fg)] placeholder:text-[var(--muted)] focus:outline-none"
          />
        </div>
      </div>

      <div
        role="group"
        aria-label="Filter publications by category"
        className="mt-6 flex flex-wrap items-center justify-center gap-2"
      >
        {SUGGESTION_CATEGORIES.map((cat) => {
          const active = category === cat;
          return (
            <button
              key={cat}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(cat)}
              className={`min-h-9 rounded-xl border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]/60 hover:bg-[var(--surface-2)]"
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="mt-12 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-10 text-center">
          <BookOpen
            className="mx-auto size-8 text-[var(--muted)]"
            aria-hidden="true"
          />
          <p className="mt-3 text-base font-semibold text-[var(--fg)]">
            No matching published research articles
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Try another keyword or reset the category filter to view all public
            DSP publications.
          </p>
        </div>
      ) : (
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((article) => {
            const composerHref = `/?q=${encodeURIComponent(
              article.suggestedQuestion,
            )}&mode=${article.recommendedMode}`;
            return (
              <article
                key={article.id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 transition-all hover:border-[var(--accent)]/70 hover:shadow-[var(--shadow-md)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                    <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-0.5 text-[var(--accent)]">
                      {article.category}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                      <Calendar className="size-3" aria-hidden="true" />
                      {formatPublicationDate(article.publishedAt)}
                    </span>
                  </div>

                  <h2 className="mt-3 font-[family-name:var(--font-display)] text-lg font-bold leading-snug text-[var(--fg)]">
                    <Link
                      href={`/blog/${article.slug}`}
                      className="hover:text-[var(--accent)]"
                    >
                      {article.title}
                    </Link>
                  </h2>

                  <p className="mt-2.5 text-sm leading-relaxed text-[var(--muted)]">
                    {article.description}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4 text-xs">
                  <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                    <Clock className="size-3.5" aria-hidden="true" />
                    {article.readingMinutes} min read
                  </span>

                  <div className="flex items-center gap-3">
                    <Link
                      href={composerHref}
                      className="font-semibold text-[var(--accent)] hover:underline"
                    >
                      Ask in DSP
                    </Link>
                    <Link
                      href={`/blog/${article.slug}`}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--fg)] hover:text-[var(--accent)]"
                    >
                      <span>Read</span>
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {feedSource === "dev-fixture" ? (
        <p className="mt-10 text-center text-xs text-[var(--muted)]">
          Showing public DSP methodology &amp; research guides. Connect{" "}
          <code className="font-mono">DSP_PUBLICATIONS_API_URL</code> to stream
          live CMS publications automatically.
        </p>
      ) : null}
    </main>
  );
}
