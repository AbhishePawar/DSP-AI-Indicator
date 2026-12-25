"use client";

import {
  ArrowRight,
  Briefcase,
  FileText,
  Filter,
  GitCompareArrows,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import { loadSavedReports, type SavedReportRecord } from "@/lib/reports/savedReportsLibrary";

const FEATURED_TICKERS = ["TCS", "INFY", "RELIANCE", "HDFCBANK", "ICICIBANK", "TATAMOTORS"];

export function StitchResearchHomepage() {
  const router = useRouter();
  const { user } = useAuth();
  const [mode, setMode] = useState<"simple" | "detailed">("detailed");
  const [query, setQuery] = useState("");
  const [savedReports, setSavedReports] = useState<SavedReportRecord[]>([]);

  useEffect(() => {
    setSavedReports(loadSavedReports().slice(0, 4));
  }, []);

  const suggestions = query.trim()
    ? COMPANY_CATALOGUE.filter(
        (c) =>
          c.ticker.toLowerCase().includes(query.trim().toLowerCase()) ||
          c.name.toLowerCase().includes(query.trim().toLowerCase()),
      ).slice(0, 5)
    : [];

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    const exact = COMPANY_CATALOGUE.find(
      (c) =>
        c.ticker.toLowerCase() === cleaned.toLowerCase() ||
        c.name.toLowerCase() === cleaned.toLowerCase(),
    );

    if (mode === "detailed" && (exact || /^[A-Za-z0-9&._-]{2,14}$/.test(cleaned))) {
      router.push(buildAnalysisUrl({ symbol: exact?.ticker ?? cleaned.toUpperCase(), mode: "full" }));
      return;
    }

    try {
      window.sessionStorage.setItem(
        PENDING_FRONT_PAGE_PROMPT_KEY,
        JSON.stringify({
          prompt: cleaned,
          mode: mode === "simple" ? "quick" : "buffett",
          symbol: exact?.ticker ?? null,
        }),
      );
    } catch {
      // Ignore storage error
    }
    router.push("/copilot");
  }

  return (
    <div data-testid="stitch-research-homepage" className="mx-auto w-full max-w-[1040px] space-y-8 px-4 py-8 sm:px-6">
      <header className="space-y-2 text-center">
        <p className="section-label">DSP AI Indicator · Research Command Center</p>
        <h1 className="font-display text-[34px] font-semibold leading-tight text-[var(--fg)] sm:text-[40px]">
          Welcome back{user?.displayName ? `, ${user.displayName.split(" ")[0]}` : ""}
        </h1>
        <p className="mx-auto max-w-xl text-sm text-[var(--muted)]">
          Choose Simple Search for rapid conversational briefs or Detailed DSP AI
          Analysis for a complete 17-section institutional dossier.
        </p>
      </header>

      {/* Main Research Composer */}
      <section className="mx-auto max-w-[820px] rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-md)]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Research mode"
            className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
          >
            <button
              type="button"
              data-testid="dashboard-mode-simple"
              aria-pressed={mode === "simple"}
              onClick={() => setMode("simple")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-3.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                mode === "simple"
                  ? "bg-[var(--secondary-brand)] text-[var(--on-secondary)] hover:opacity-90"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              <Zap className="size-3.5" aria-hidden />
              <span>Simple Search</span>
            </button>
            <button
              type="button"
              data-testid="dashboard-mode-detailed"
              aria-pressed={mode === "detailed"}
              onClick={() => setMode("detailed")}
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-3.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                mode === "detailed"
                  ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              <ShieldCheck
                className={`size-3.5 ${mode === "detailed" ? "" : "text-[var(--dsp-gold-text)]"}`}
                aria-hidden
              />
              <span>Detailed DSP AI Analysis</span>
            </button>
          </div>

          <span className="font-mono text-[11px] text-[var(--muted)]">
            {mode === "simple" ? "Quick Brief · Conversational" : "Full 17-Section Financial Report"}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="relative flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden
            />
            <input
              type="text"
              data-testid="dashboard-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ticker (e.g. TCS, INFY, HDFCBANK) or ask an investment question…"
              className="min-h-12 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-10 pr-4 text-sm text-[var(--fg)] placeholder:text-[var(--muted)] outline-none focus:border-[var(--accent)]"
            />
            {suggestions.length > 0 ? (
              <ul className="absolute left-0 right-0 top-[calc(100%+6px)] z-20 overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--surface)] shadow-lg">
                {suggestions.map((c) => (
                  <li key={c.ticker}>
                    <button
                      type="button"
                      onClick={() =>
                        router.push(
                          mode === "detailed"
                            ? buildAnalysisUrl({ symbol: c.ticker, mode: "full" })
                            : `/copilot?symbol=${encodeURIComponent(c.ticker)}`,
                        )
                      }
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs hover:bg-[var(--surface-2)]"
                    >
                      <span className="font-semibold text-[var(--fg)]">{c.name}</span>
                      <span className="font-mono text-[var(--accent)]">
                        {c.ticker} · {c.exchange}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <button
            type="submit"
            data-testid="dashboard-search-submit"
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
          >
            <span>Analyze</span>
            <ArrowRight className="size-4" aria-hidden />
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Quick Launch:
          </span>
          {FEATURED_TICKERS.map((ticker) => (
            <Link
              key={ticker}
              href={buildAnalysisUrl({ symbol: ticker, mode: mode === "simple" ? "simple" : "full" })}
              className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1 font-mono text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              {ticker}
            </Link>
          ))}
        </div>
      </section>

      {/* Core Workspace Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            href: "/copilot",
            icon: Sparkles,
            title: "AI Research Workspace",
            desc: "Multi-turn Simple Search & Detailed thesis exploration.",
          },
          {
            href: "/analysis/compare",
            icon: GitCompareArrows,
            title: "Side-by-Side Compare",
            desc: "Compare up to 4 securities across valuation, moat & forensic tabs.",
          },
          {
            href: "/screening",
            icon: Filter,
            title: "Multi-Asset Screener",
            desc: "Filter equities, banks, mutual funds, and ETFs with clean metrics.",
          },
          {
            href: "/portfolio",
            icon: Briefcase,
            title: "Portfolio & Watchlist",
            desc: "Monitor holdings, sector weights, and tracked research alerts.",
          },
        ].map(({ href, icon: Icon, title, desc }) => (
          <Link key={href} href={href} className="dsp-card dsp-interactive group flex flex-col justify-between">
            <div>
              <Icon className="size-5 text-[var(--accent)]" aria-hidden />
              <h2 className="mt-3 font-display text-[19px] font-semibold text-[var(--fg)] group-hover:text-[var(--accent)]">
                {title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">{desc}</p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--accent)]">
              Open <ArrowRight className="size-3" aria-hidden />
            </span>
          </Link>
        ))}
      </section>

      {/* Recent Saved Reports */}
      <section className="dsp-card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="size-4 text-[var(--dsp-gold-text)]" aria-hidden />
            <h2 className="font-display text-[20px] font-semibold text-[var(--fg)]">
              Recent Saved Research Briefs
            </h2>
          </div>
          <Link href="/reports" className="font-mono text-xs font-semibold text-[var(--accent)] hover:underline">
            View Full Library →
          </Link>
        </div>

        {savedReports.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {savedReports.map((report) => (
              <Link
                key={report.id}
                href={buildAnalysisUrl({ symbol: report.ticker, mode: report.mode === "simple" ? "simple" : "full" })}
                className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] p-4 transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--accent)]">{report.ticker}</span>
                  <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                    {report.mode === "detailed" ? "Detailed DSP AI" : "Simple Search"}
                  </span>
                </div>
                <p className="mt-1.5 font-semibold text-sm text-[var(--fg)]">{report.title}</p>
                <p className="mt-1 line-clamp-2 text-xs text-[var(--muted)]">{report.summary}</p>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--muted)]">
            No saved reports yet. Run a Simple Search or Detailed DSP AI Analysis and click
            &ldquo;Save Report&rdquo; to archive snapshots in your research library.
          </p>
        )}
      </section>
    </div>
  );
}
