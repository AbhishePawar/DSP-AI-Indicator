"use client";

import {
  ArrowRight,
  Calendar,
  Clock,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useAuth } from "@/lib/auth/AuthProvider";
import { hasVerifiedAdminAccess } from "@/lib/auth/rbacPolicy";
import {
  formatPublicationDate,
  SUGGESTION_CATEGORIES,
  type PublishedResearchArticle,
  type ResearchSuggestionCategory,
} from "@/lib/research/publishedSuggestions";
import { cn } from "@/lib/utils";

export function StitchBlogDirectory({
  initialArticles,
  initialSource,
}: {
  initialArticles: PublishedResearchArticle[];
  initialSource: "backend" | "dev-fixture";
}) {
  const { session } = useAuth();
  const isVerifiedAdmin = hasVerifiedAdminAccess(session);

  const [category, setCategory] = useState<ResearchSuggestionCategory>("All");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialArticles.filter((article) => {
      if (category !== "All" && article.category !== category) return false;
      if (!q) return true;
      return (
        article.title.toLowerCase().includes(q) ||
        article.description.toLowerCase().includes(q) ||
        article.category.toLowerCase().includes(q) ||
        (article.symbol || "").toLowerCase().includes(q)
      );
    });
  }, [initialArticles, category, query]);

  return (
    <main className="mx-auto max-w-[1120px] px-4 py-12 sm:px-6 sm:py-16">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-8">
        <div className="max-w-2xl space-y-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--dsp-secondary-container)] px-3 py-1 text-xs font-bold text-[var(--dsp-on-secondary-container)]">
            <ShieldCheck className="size-3.5" aria-hidden />
            <span>DSP Research Publications</span>
          </span>
          <h1 className="font-[family-name:var(--font-display)] text-4xl font-semibold tracking-tight text-[var(--fg)] sm:text-5xl">
            Independent Research &amp; Analytical Methodology
          </h1>
          <p className="text-base text-[var(--muted)]">
            Published sector notes, accounting quality frameworks, and valuation
            guides from the DSP AI Indicator research desk. Private user research
            is never published automatically.
          </p>
        </div>

        {isVerifiedAdmin && (
          <Link
            href="/admin"
            data-testid="blog-manage-publications"
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-xs font-bold text-[var(--fg)] hover:border-[var(--dsp-secondary)]"
          >
            <span>Manage Publications</span>
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </header>

      {/* Search & Category Tabs */}
      <section className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Publication categories">
          {SUGGESTION_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              onClick={() => setCategory(cat)}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors",
                category === cat
                  ? "bg-[var(--dsp-primary)] text-[var(--dsp-on-primary)]"
                  : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--fg)]",
              )}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search research articles..."
            aria-label="Search research articles"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] py-2 pl-9 pr-3 text-sm text-[var(--fg)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />
        </div>
      </section>

      {/* Articles Grid */}
      {filtered.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-10 text-center">
          <p className="text-base font-bold text-[var(--fg)]">
            No published research briefs match your filter.
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Clear your search query or choose another category.
          </p>
        </div>
      ) : (
        <section
          aria-label="Published articles"
          className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          {filtered.map((article) => (
            <article
              key={article.id}
              className="flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 transition-colors hover:border-[var(--dsp-secondary)]"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-[var(--dsp-secondary-container)] px-2.5 py-0.5 font-bold text-[var(--dsp-on-secondary-container)]">
                    {article.category}
                  </span>
                  {article.symbol && (
                    <span className="rounded bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--fg)]">
                      {article.symbol}
                    </span>
                  )}
                </div>

                <h2 className="font-[family-name:var(--font-display)] text-2xl font-semibold leading-snug text-[var(--fg)]">
                  <Link
                    href={`/blog/${article.slug}`}
                    className="hover:text-[var(--dsp-secondary)] hover:underline"
                  >
                    {article.title}
                  </Link>
                </h2>

                <p className="text-sm leading-relaxed text-[var(--muted)]">
                  {article.description}
                </p>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="size-3.5" aria-hidden />
                    {formatPublicationDate(article.publishedAt)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden />
                    {article.readingMinutes} min
                  </span>
                </div>
                <Link
                  href={`/blog/${article.slug}`}
                  className="inline-flex items-center gap-1 font-bold text-[var(--dsp-secondary)] hover:underline"
                >
                  <span>Read</span>
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Feed Attribution */}
      <footer className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-6 text-xs text-[var(--muted)]">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-[var(--dsp-secondary)]" aria-hidden />
          <span>
            Feed source:{" "}
            {initialSource === "backend"
              ? "Live DSP Publications Database"
              : "Approved editorial research archive"}
          </span>
        </span>
        <span>Educational research only — not personalized investment advice.</span>
      </footer>
    </main>
  );
}
