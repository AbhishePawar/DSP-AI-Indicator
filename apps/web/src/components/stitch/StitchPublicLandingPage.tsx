"use client";

import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  FileSearch,
  GitCompareArrows,
  Layers,
  Scale,
  Search,
  ShieldCheck,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
import { StitchPublicFooter } from "@/components/stitch/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/stitch/StitchPublicHeader";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";

const SAMPLE_PROMPTS = [
  { label: "TCS Buffett & Moat Check", ticker: "TCS", prompt: "Evaluate TCS capital allocation, ROCE durability, and margin of safety." },
  { label: "HDFC Bank Asset Quality", ticker: "HDFCBANK", prompt: "Analyze HDFC Bank NIM trajectory, GNPA/NNPA ratios, and credit-deposit balance." },
  { label: "Infosys Cash Conversion", ticker: "INFY", prompt: "Inspect Infosys free cash flow conversion, payout ratio, and forensic Beneish checks." },
];

export function StitchPublicLandingPage() {
  const router = useRouter();
  const { session } = useAuth();
  const [researchMode, setResearchMode] = useState<"simple" | "detailed">("detailed");
  const [queryText, setQueryText] = useState("");

  function launchResearch(promptOverride?: string, tickerOverride?: string) {
    const cleaned = (promptOverride ?? queryText).trim();
    if (researchMode === "detailed" && tickerOverride) {
      router.push(buildAnalysisUrl({ symbol: tickerOverride, mode: "full" }));
      return;
    }
    if (cleaned) {
      try {
        window.sessionStorage.setItem(
          PENDING_FRONT_PAGE_PROMPT_KEY,
          JSON.stringify({
            prompt: cleaned,
            mode: researchMode === "simple" ? "quick" : "buffett",
            symbol: tickerOverride ?? null,
          }),
        );
      } catch {
        // Ignore restricted storage
      }
    }
    router.push(researchMode === "detailed" ? "/analysis" : "/copilot");
  }

  function handlePreviewSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = queryText.trim();
    const looksLikeTicker = /^[A-Za-z0-9&._-]{2,14}$/.test(cleaned);
    launchResearch(cleaned, looksLikeTicker ? cleaned.toUpperCase() : undefined);
  }

  return (
    <div data-testid="stitch-public-landing" className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]">
      <StitchPublicHeader />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto max-w-[1160px] px-4 py-14 sm:px-6 lg:py-20">
            <div className="mx-auto max-w-3xl text-center">
              <p className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                <ShieldCheck className="size-3.5 text-[var(--dsp-gold-text)]" aria-hidden />
                <span>Institutional Fundamental Research Platform</span>
              </p>
              <h1 className="dsp-display-lg mt-5 text-[var(--fg)]">
                Complex Analysis.{" "}
                <span className="text-[var(--accent)]">Made Simple.</span>
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[var(--muted)] sm:text-lg">
                Audit 10-year financial statements, Buffett-quality moats, forensic
                accounting ratios, and intrinsic valuation ranges in seconds — backed
                by verifiable evidence, never fabricated numbers.
              </p>
            </div>

            {/* Interactive Research Preview Composer — Strictly 2 Research Modes */}
            <div className="mx-auto mt-9 max-w-[780px] rounded-[16px] border border-[var(--border)] bg-[var(--bg)] p-4 shadow-[var(--shadow-md)] sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div
                  role="group"
                  aria-label="Research mode selector"
                  data-testid="landing-mode-selector"
                  className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="landing-mode-simple"
                    aria-pressed={researchMode === "simple"}
                    onClick={() => setResearchMode("simple")}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-3.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                      researchMode === "simple"
                        ? "bg-[var(--secondary-brand)] text-[var(--on-secondary)]"
                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    <Zap className="size-3.5" aria-hidden />
                    <span>Simple Search</span>
                  </button>
                  <button
                    type="button"
                    data-testid="landing-mode-detailed"
                    aria-pressed={researchMode === "detailed"}
                    onClick={() => setResearchMode("detailed")}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-[8px] px-3.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                      researchMode === "detailed"
                        ? "bg-[var(--primary)] text-[var(--on-primary)]"
                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    <ShieldCheck
                      className={`size-3.5 ${researchMode === "detailed" ? "" : "text-[var(--dsp-gold-text)]"}`}
                      aria-hidden
                    />
                    <span>Detailed DSP AI Analysis</span>
                  </button>
                </div>

                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {researchMode === "simple"
                    ? "Fast conversational brief & key metrics"
                    : "Complete 17-section institutional dossier"}
                </span>
              </div>

              <form onSubmit={handlePreviewSubmit} className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]"
                    aria-hidden
                  />
                  <input
                    type="text"
                    data-testid="landing-search-input"
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="Enter a ticker (TCS, INFY, HDFCBANK) or research question…"
                    aria-label="Search company or financial thesis"
                    className="min-h-12 w-full rounded-[8px] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] pl-10 pr-4 text-sm text-[var(--fg)] placeholder:text-[var(--muted)] outline-none transition-colors duration-[120ms] ease-out focus:border-[var(--secondary-brand)]"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="landing-search-submit"
                  className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[var(--primary)] px-6 text-sm font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
                >
                  <span>Run Research</span>
                  <ArrowRight className="size-4" aria-hidden />
                </button>
              </form>

              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                  Try:
                </span>
                {SAMPLE_PROMPTS.map((item) => (
                  <button
                    key={item.ticker}
                    type="button"
                    onClick={() => launchResearch(item.prompt, item.ticker)}
                    className="rounded-full border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-1 text-xs font-medium text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--secondary-brand)] hover:text-[var(--secondary-brand)]"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Link
                href={session ? "/dashboard" : "/register"}
                className="inline-flex min-h-11 items-center gap-2 rounded-[8px] bg-[var(--secondary-brand)] px-6 text-sm font-semibold text-[var(--on-secondary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
              >
                <span>{session ? "Open Research Workspace" : "Join Free — Start Researching"}</span>
                <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex min-h-11 items-center rounded-[8px] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-6 text-sm font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--secondary-brand)]"
              >
                View Approved Plans
              </Link>
            </div>
          </div>
        </section>

        {/* Capabilities & Research Methodology */}
        <section id="why-dsp" className="mx-auto max-w-[1160px] px-4 py-14 sm:px-6">
          <div className="max-w-2xl">
            <p className="section-label">Why DSP AI Indicator</p>
            <h2 className="font-display text-[32px] font-semibold leading-tight text-[var(--fg)]">
              Built for Fundamental Discipline, Not Black-Box Guessing
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
              Every score, valuation band, and forensic flag maps back to explicit
              formulas, filing disclosures, and transparent data provenance.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {[
              {
                icon: FileSearch,
                title: "17-Section Institutional Dossiers",
                desc: "Executive thesis, Financial Health Score, Buffett-quality moat scorecard, Beneish/Altman forensic checks, 10-year statements, and DCF sensitivity.",
                href: "/analysis",
              },
              {
                icon: GitCompareArrows,
                title: "Side-by-Side Peer Matrix",
                desc: "Benchmark up to four securities simultaneously across valuation, profitability, cash conversion, leverage, and governance disclosures.",
                href: "/analysis/compare",
              },
              {
                icon: Layers,
                title: "Multi-Asset Financial Screener",
                desc: "Filter equities, banks, mutual funds, and ETFs using asset-appropriate metrics — never applying manufacturing ratios to banking balance sheets.",
                href: "/screening",
              },
              {
                icon: Scale,
                title: "Zero-Fabrication Integrity",
                desc: "Missing filings or unconfigured feeds are explicitly disclosed as unavailable rather than invented or interpolated silently.",
                href: "/docs/research-methodology",
              },
              {
                icon: BarChart3,
                title: "Portfolio & Watchlist Intelligence",
                desc: "Track holdings, sector concentration, weighted financial quality, and research alerts inside one unified workspace.",
                href: "/portfolio",
              },
              {
                icon: BookOpen,
                title: "Auditable Saved & Shared Briefs",
                desc: "Save versioned snapshots to your library and share read-only public links with explicit consent, expiry, and revocation controls.",
                href: "/reports",
              },
            ].map(({ icon: Icon, title, desc, href }) => (
              <Link
                key={title}
                href={href}
                className="dsp-card dsp-interactive group flex flex-col justify-between"
              >
                <div>
                  <span className="inline-flex size-10 items-center justify-center rounded-[8px] bg-[var(--surface-2)] text-[var(--accent)]">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 font-display text-[20px] font-semibold text-[var(--fg)] group-hover:text-[var(--accent)]">
                    {title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">{desc}</p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--accent)]">
                  Explore <ArrowRight className="size-3" aria-hidden />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Two Modes Comparison Strip */}
        <section className="border-y border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto max-w-[1160px] px-4 py-12 sm:px-6">
            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-6">
                <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                  <Zap className="size-4" aria-hidden />
                  <span>Mode 01 · Simple Search</span>
                </div>
                <h3 className="mt-2 font-display text-[24px] font-semibold text-[var(--fg)]">
                  Rapid Fundamental Briefs &amp; Follow-Ups
                </h3>
                <ul className="mt-4 space-y-2 text-xs text-[var(--muted)]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 text-[var(--accent)]" aria-hidden />
                    <span>Concise executive summary, valuation context, and red-flag check</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 text-[var(--accent)]" aria-hidden />
                    <span>Conversational follow-up questions with persistent ticker memory</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 text-[var(--accent)]" aria-hidden />
                    <span>One-click escalation into a full 17-section DSP AI dossier</span>
                  </li>
                </ul>
              </div>

              <div className="rounded-[12px] border border-[var(--dsp-gold)]/60 bg-[var(--bg)] p-6 text-[var(--fg)] shadow-[var(--shadow-sm)]">
                <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[var(--dsp-gold-text)]">
                  <ShieldCheck className="size-4" aria-hidden />
                  <span>Mode 02 · Detailed DSP AI Analysis</span>
                </div>
                <h3 className="mt-2 font-display text-[24px] font-semibold text-[var(--fg)]">
                  Complete 17-Section Financial Research Report
                </h3>
                <ul className="mt-4 space-y-2 text-xs text-[var(--muted)]">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 shrink-0 text-[var(--dsp-gold-text)]" aria-hidden />
                    <span>Financial Health Score (0–100), Buffett Quality &amp; Forensic Ledger</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 shrink-0 text-[var(--dsp-gold-text)]" aria-hidden />
                    <span>Interactive DCF scenarios, margin of safety &amp; peer benchmarking</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="size-3.5 shrink-0 text-[var(--dsp-gold-text)]" aria-hidden />
                    <span>Save to Library, print/PDF export, and revocable public share links</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
