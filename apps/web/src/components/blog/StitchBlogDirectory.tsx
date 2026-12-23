"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookOpen, Clock, Search, ShieldCheck } from "lucide-react";

import { StitchPublicFooter } from "@/components/marketing/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/marketing/StitchPublicHeader";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  SUGGESTION_CATEGORIES,
  type PublishedResearchArticle,
  type ResearchSuggestionCategory,
} from "@/lib/research/publishedSuggestions";

export function StitchBlogDirectory() {
  const router = useRouter();
  const { session } = useAuth();
  const [articles, setArticles] = useState<PublishedResearchArticle[]>([]);
  const [source, setSource] = useState<string>("loading");
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<ResearchSuggestionCategory>("All");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/publications?limit=24")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { source?: string; articles?: PublishedResearchArticle[] } | null) => {
        if (!active) return;
        setArticles(Array.isArray(data?.articles) ? data.articles : []);
        setSource(data?.source || "publications");
      })
      .catch(() => {
        if (active) setArticles([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return articles.filter((a) => {
      if (category !== "All" && a.category !== category) return false;
      if (!q) return true;
      return `${a.title} ${a.description} ${a.category} ${a.symbol ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [articles, category, query]);

  function handleRunThesis(article: PublishedResearchArticle) {
    const target =
      article.recommendedMode === "full" && article.symbol
        ? `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(article.symbol)}`
        : `/copilot?q=${encodeURIComponent(article.suggestedQuestion)}`;
    router.push(session ? target : `/login?next=${encodeURIComponent(target)}`);
  }

  return (
    <div
      data-testid="stitch-blog-directory"
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]"
    >
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[1160px] flex-1 px-4 py-10 sm:px-6">
        <header className="space-y-3 border-b border-[var(--border)] pb-8">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
            <ShieldCheck className="size-3.5" aria-hidden />
            DSP PUBLIC RESEARCH PUBLICATIONS
          </span>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--fg)] sm:text-5xl">
            Verified Research Briefs &amp; Methodology Notes
          </h1>
          <p className="max-w-[680px] text-[15px] text-[var(--muted-foreground)]">
            Approved editorial research publications rendered dynamically from the
            DSP publications pipeline. Private user research is never auto-published.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="relative min-w-[260px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search publications, tickers, or categories…"
                aria-label="Search research publications"
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] py-2 pl-9 pr-3 text-[13px] text-[var(--fg)]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Publication categories">
              {SUGGESTION_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={category === cat}
                  onClick={() => setCategory(cat)}
                  className={`rounded-full px-3 py-1 text-[12px] font-bold transition-colors ${
                    category === cat
                      ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                      : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </header>

        <section className="mt-8">
          {loading ? (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-56 animate-pulse rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-10 text-center">
              <BookOpen className="mx-auto size-8 text-[var(--muted-foreground)]" />
              <p className="mt-3 text-[14px] text-[var(--muted-foreground)]">
                No published research briefs match your current filter.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((article) => (
                <article
                  key={article.id}
                  className="flex flex-col justify-between rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 transition-colors hover:border-[var(--accent)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                        {article.category}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--muted-foreground)]">
                        <Clock className="size-3" aria-hidden />
                        {article.readingMinutes} min
                      </span>
                    </div>

                    <h2 className="mt-3 font-display text-xl font-bold leading-snug text-[var(--fg)]">
                      <Link href={`/blog/${article.slug}`} className="hover:text-[var(--accent)]">
                        {article.title}
                      </Link>
                    </h2>

                    <p className="mt-2 text-[13px] leading-relaxed text-[var(--muted-foreground)]">
                      {article.description}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <Link
                      href={`/blog/${article.slug}`}
                      className="text-[12px] font-bold text-[var(--fg)] hover:text-[var(--accent)]"
                    >
                      Read Full Brief →
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleRunThesis(article)}
                      className="inline-flex items-center gap-1 rounded-[8px] bg-[#14243B] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                    >
                      Run Thesis in DSP AI
                      <ArrowRight className="size-3" aria-hidden />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <p className="mt-8 font-mono text-[11px] text-[var(--muted-foreground)]">
            Feed source: {source} · Educational research publications only; not investment advice.
          </p>
        </section>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
