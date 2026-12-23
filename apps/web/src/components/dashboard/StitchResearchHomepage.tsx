"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Briefcase,
  Compass,
  FileSearch,
  FileText,
  GitCompareArrows,
  Search,
  Sparkles,
} from "lucide-react";

import { useAuth } from "@/lib/auth/AuthProvider";
import { useDashboardPrefsStore } from "@/lib/dashboard";
import type { PublishedResearchArticle } from "@/lib/research/publishedSuggestions";

type HomeMode = "simple" | "detailed";

export function StitchResearchHomepage() {
  const router = useRouter();
  const { user } = useAuth();
  const recentSearches = useDashboardPrefsStore((s) => s.recentSearches);
  const recordSearch = useDashboardPrefsStore((s) => s.recordSearch);

  const [mode, setMode] = useState<HomeMode>("simple");
  const [prompt, setPrompt] = useState("");
  const [articles, setArticles] = useState<PublishedResearchArticle[]>([]);
  const [loadingPubs, setLoadingPubs] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/publications?limit=4")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { articles?: PublishedResearchArticle[] } | null) => {
        if (!active) return;
        setArticles(Array.isArray(data?.articles) ? data.articles.slice(0, 4) : []);
      })
      .catch(() => {
        if (active) setArticles([]);
      })
      .finally(() => {
        if (active) setLoadingPubs(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = prompt.trim();
    if (!q) return;
    recordSearch(q);
    if (mode === "detailed") {
      router.push(
        `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(q.toUpperCase())}`,
      );
      return;
    }
    router.push(`/copilot?q=${encodeURIComponent(q)}`);
  }

  return (
    <div
      data-testid="stitch-research-homepage"
      className="mx-auto max-w-[920px] space-y-8 py-4"
    >
      {/* Greeting & Two-Mode Centered Composer */}
      <section className="space-y-4 text-center">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
          VERIFIED FINANCIAL RESEARCH WORKSPACE
        </p>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--fg)] sm:text-4xl">
          What would you like to research
          {user?.displayName ? `, ${user.displayName.split(" ")[0]}` : ""}?
        </h1>
        <p className="mx-auto max-w-[620px] text-[14px] text-[var(--muted-foreground)]">
          Choose between rapid cited Q&amp;A in <strong>Simple Search</strong> or a
          full 17-section institutional dossier in{" "}
          <strong>Detailed DSP AI Analysis</strong>.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mx-auto mt-4 rounded-[16px] border border-[var(--border)] bg-[var(--card)] p-4 text-left shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
            <div
              role="tablist"
              aria-label="Research mode selector"
              className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "simple"}
                onClick={() => setMode("simple")}
                data-testid="home-mode-simple"
                className={`inline-flex items-center gap-1.5 rounded-[6px] px-3.5 py-1.5 text-[12px] font-bold transition-colors ${
                  mode === "simple"
                    ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                }`}
              >
                <Sparkles className="size-3.5" aria-hidden />
                Simple Search
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "detailed"}
                onClick={() => setMode("detailed")}
                data-testid="home-mode-detailed"
                className={`inline-flex items-center gap-1.5 rounded-[6px] px-3.5 py-1.5 text-[12px] font-bold transition-colors ${
                  mode === "detailed"
                    ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                }`}
              >
                <FileSearch className="size-3.5" aria-hidden />
                Detailed DSP AI Analysis
              </button>
            </div>
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
              {mode === "simple"
                ? "Conversational Copilot · Fast cited Q&A"
                : "17-Section Report · Buffett + DCF + Forensic"}
            </span>
          </div>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"
                aria-hidden
              />
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  mode === "simple"
                    ? "Ask a financial question (e.g., Compare TCS and Infosys FCF conversion)…"
                    : "Enter NSE/BSE/US ticker (e.g., TCS, HDFCBANK, INFY, AAPL)…"
                }
                aria-label="Research prompt or ticker"
                className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-2.5 pl-10 pr-3 text-[14px] text-[var(--fg)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              data-testid="home-run-research"
              className="inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#14243B] px-5 py-2.5 text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              Run Research
              <ArrowRight className="size-4" aria-hidden />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] uppercase text-[var(--muted-foreground)]">
              Quick tickers:
            </span>
            {["TCS", "HDFCBANK", "INFY", "ITC", "RELIANCE"].map((ticker) => (
              <button
                key={ticker}
                type="button"
                onClick={() => {
                  setPrompt(ticker);
                  recordSearch(ticker);
                  router.push(
                    mode === "detailed"
                      ? `/analysis?mode=full&intent=dsp_indicator&symbol=${ticker}`
                      : `/copilot?q=${encodeURIComponent(`Analyze ${ticker} business quality and cash flows`)}`,
                  );
                }}
                className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {ticker}
              </button>
            ))}
          </div>
        </form>
      </section>

      {/* Workspace Quick Navigation Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            href: "/screening",
            icon: Compass,
            title: "Multi-Asset Screener",
            desc: "Filter equities, banks, REITs, funds & bonds",
          },
          {
            href: "/analysis/compare",
            icon: GitCompareArrows,
            title: "Compare Securities",
            desc: "Side-by-side matrix for up to 4 issuers",
          },
          {
            href: "/portfolio",
            icon: Briefcase,
            title: "Portfolio & Watchlist",
            desc: "Holdings, live quotes & risk diagnostics",
          },
          {
            href: "/reports",
            icon: FileText,
            title: "Saved Reports",
            desc: "Reopen briefs & manage public share links",
          },
        ].map((tile) => {
          const Icon = tile.icon;
          return (
            <Link
              key={tile.href}
              href={tile.href}
              className="group rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--accent)]"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-9 place-items-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] text-[var(--accent)]">
                  <Icon className="size-4" aria-hidden />
                </span>
                <ArrowRight
                  className="size-4 text-[var(--muted-foreground)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]"
                  aria-hidden
                />
              </div>
              <h2 className="mt-3 text-[14px] font-bold text-[var(--fg)]">
                {tile.title}
              </h2>
              <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
                {tile.desc}
              </p>
            </Link>
          );
        })}
      </section>

      {/* Recent Searches (if any) */}
      {recentSearches.length > 0 && (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
            Recent Investigations
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {recentSearches.slice(0, 6).map(({ query }) => (
              <Link
                key={query}
                href={`/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(query)}`}
                className="rounded-full border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1 font-mono text-[12px] font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                {query}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Dynamic Published Research Suggestions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
              PUBLISHED RESEARCH BRIEFS
            </p>
            <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
              Run Verified Theses in DSP AI
            </h2>
          </div>
          <Link
            href="/blog"
            className="text-[13px] font-bold text-[var(--accent)] hover:underline"
          >
            View All Publications →
          </Link>
        </div>

        {loadingPubs ? (
          <div className="grid gap-4 md:grid-cols-2">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-[12px] border border-[var(--border)] bg-[var(--card)]"
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {articles.map((article) => (
              <article
                key={article.id}
                className="flex flex-col justify-between rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 transition-colors hover:border-[var(--accent)]/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[var(--surface-low)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                      {article.category}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                      {article.readingMinutes} min read
                    </span>
                  </div>
                  <h3 className="mt-2 font-display text-lg font-bold text-[var(--fg)]">
                    <Link href={`/blog/${article.slug}`} className="hover:text-[var(--accent)]">
                      {article.title}
                    </Link>
                  </h3>
                  <p className="mt-1.5 line-clamp-2 text-[13px] text-[var(--muted-foreground)]">
                    {article.description}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                  <Link
                    href={`/blog/${article.slug}`}
                    className="text-[12px] font-bold text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                  >
                    Read Brief
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      if (article.recommendedMode === "full" && article.symbol) {
                        router.push(
                          `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(article.symbol)}`,
                        );
                      } else {
                        router.push(
                          `/copilot?q=${encodeURIComponent(article.suggestedQuestion)}`,
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-[8px] bg-[#14243B] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                  >
                    Run in DSP AI <ArrowRight className="size-3" aria-hidden />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
