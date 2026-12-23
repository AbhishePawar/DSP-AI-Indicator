"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Check,
  Compass,
  FileSearch,
  GitCompareArrows,
  Layers,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { StitchPublicFooter } from "@/components/marketing/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/marketing/StitchPublicHeader";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  computePayableBreakdown,
  getAuthoritativePricingPlans,
} from "@/lib/commercial/pricingCatalog";

type PreviewMode = "simple" | "detailed";

export function StitchPublicLandingPage() {
  const router = useRouter();
  const { session } = useAuth();
  const [previewMode, setPreviewMode] = useState<PreviewMode>("simple");
  const [previewQuery, setPreviewQuery] = useState("");

  const plans = getAuthoritativePricingPlans();

  function handleLaunchResearch(e: React.FormEvent) {
    e.preventDefault();
    const q = previewQuery.trim();
    if (previewMode === "detailed") {
      const target = q
        ? `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(q.toUpperCase())}`
        : "/analysis?mode=full&intent=dsp_indicator";
      router.push(session ? target : `/login?next=${encodeURIComponent(target)}`);
      return;
    }
    const target = q ? `/copilot?q=${encodeURIComponent(q)}` : "/copilot";
    router.push(session ? target : `/login?next=${encodeURIComponent(target)}`);
  }

  return (
    <div
      data-testid="stitch-public-landing"
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]"
    >
      <StitchPublicHeader />

      <main className="flex-1">
        {/* 1. Hero Section */}
        <section className="border-b border-[var(--border)] bg-[var(--card)]">
          <div className="mx-auto max-w-[1160px] px-4 py-14 sm:px-6 lg:py-20">
            <div className="mx-auto max-w-[820px] text-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-3.5 py-1 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                <ShieldCheck className="size-3.5" aria-hidden />
                Evidence-First Research · Verified Filings Architecture
              </span>

              <h1 className="mt-5 font-display text-4xl font-bold leading-[1.1] tracking-tight text-[var(--fg)] sm:text-6xl">
                Complex Analysis. Made Simple.
              </h1>

              <p className="mx-auto mt-5 max-w-[660px] text-[16px] leading-relaxed text-[var(--muted-foreground)] sm:text-[17px]">
                Institutional-grade financial research, Buffett-style moat diagnostics,
                17-section company dossiers, and transparent DCF valuation — built for
                serious investors who demand primary-source evidence over black-box hype.
              </p>

              {/* Interactive Two-Mode Research Preview Composer */}
              <form
                onSubmit={handleLaunchResearch}
                className="mx-auto mt-8 max-w-[740px] rounded-[16px] border border-[var(--border)] bg-[var(--bg)] p-3 text-left shadow-md"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                  <div
                    role="tablist"
                    aria-label="DSP Research Modes"
                    className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--card)] p-0.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={previewMode === "simple"}
                      onClick={() => setPreviewMode("simple")}
                      data-testid="landing-mode-simple"
                      className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-bold transition-colors ${
                        previewMode === "simple"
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
                      aria-selected={previewMode === "detailed"}
                      onClick={() => setPreviewMode("detailed")}
                      data-testid="landing-mode-detailed"
                      className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12px] font-bold transition-colors ${
                        previewMode === "detailed"
                          ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                          : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                      }`}
                    >
                      <FileSearch className="size-3.5" aria-hidden />
                      Detailed DSP AI Analysis
                    </button>
                  </div>

                  <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                    {previewMode === "simple"
                      ? "Fast cited Q&A & screening"
                      : "Full 17-section institutional memo"}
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
                      value={previewQuery}
                      onChange={(e) => setPreviewQuery(e.target.value)}
                      placeholder={
                        previewMode === "simple"
                          ? "Ask about ROE, promoter pledge, or cash conversion for any NSE/BSE/US issuer…"
                          : "Enter ticker symbol (e.g., TCS, HDFCBANK, INFY, AAPL) for 17-section dossier…"
                      }
                      aria-label="Research query or ticker"
                      className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--card)] py-2.5 pl-10 pr-3 text-[14px] text-[var(--fg)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#14243B] px-5 py-2.5 text-[14px] font-bold text-white transition-colors hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                  >
                    {session ? "Run Research" : "Continue to App"}
                    <ArrowRight className="size-4" aria-hidden />
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                  <span className="font-mono uppercase tracking-wider">Try:</span>
                  {["TCS", "HDFCBANK", "INFY", "ITC"].map((ticker) => (
                    <button
                      key={ticker}
                      type="button"
                      onClick={() => setPreviewQuery(ticker)}
                      className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-0.5 font-mono font-semibold text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {ticker}
                    </button>
                  ))}
                </div>
              </form>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                {session ? (
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-2 rounded-[8px] bg-[#116C70] px-5 py-2.5 text-[14px] font-bold text-white transition-colors hover:bg-[#0d5558]"
                  >
                    Open Research Workspace
                    <ArrowRight className="size-4" aria-hidden />
                  </Link>
                ) : (
                  <>
                    <Link
                      href="/register"
                      className="inline-flex items-center gap-2 rounded-[8px] bg-[#116C70] px-5 py-2.5 text-[14px] font-bold text-white transition-colors hover:bg-[#0d5558]"
                    >
                      Start Free Research Account
                      <ArrowRight className="size-4" aria-hidden />
                    </Link>
                    <Link
                      href="/pricing"
                      className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-5 py-2.5 text-[14px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
                    >
                      View Pricing
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Platform Capabilities & Exactly Two Research Modes */}
        <section id="capabilities" className="mx-auto max-w-[1160px] px-4 py-14 sm:px-6">
          <div className="max-w-[680px]">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
              TWO PURPOSE-BUILT RESEARCH MODES
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold text-[var(--fg)]">
              From Rapid Screening to 17-Section Institutional Dossiers
            </h2>
            <p className="mt-2 text-[15px] text-[var(--muted-foreground)]">
              Every insight is anchored in verifiable financial statements, explicit
              methodology disclosures, and transparent missing-data reporting.
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-2">
            <article className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-low)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--fg)]">
                  <Sparkles className="size-3.5 text-[var(--accent)]" aria-hidden />
                  MODE 01
                </span>
                <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                  Conversational Copilot
                </span>
              </div>
              <h3 className="mt-4 font-display text-2xl font-bold text-[var(--fg)]">
                Simple Search
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--muted-foreground)]">
                Ask natural-language financial questions, attach quarterly PDFs or
                annual reports, inspect cash-flow conversion, and escalate any thesis
                into a full institutional dossier in one click.
              </p>
              <Link
                href="/copilot"
                className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--accent)] hover:underline"
              >
                Open Simple Search <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </article>

            <article className="rounded-[12px] border border-[var(--accent)]/60 bg-[var(--card)] p-6">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-bg)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                  <FileSearch className="size-3.5" aria-hidden />
                  MODE 02
                </span>
                <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                  17-Section Protocol
                </span>
              </div>
              <h3 className="mt-4 font-display text-2xl font-bold text-[var(--fg)]">
                Detailed DSP AI Analysis
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--muted-foreground)]">
                Complete structured institutional report covering Business Quality &amp;
                Buffett Moat, Forensic Accounting &amp; Governance, 5–10Y Historical
                Statements, Interactive DCF Sensitivity, Peer Benchmarks, and Citations.
              </p>
              <Link
                href="/analysis?mode=full&intent=dsp_indicator"
                className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--accent)] hover:underline"
              >
                Launch Detailed Analysis <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </article>
          </div>
        </section>

        {/* 3. Why DSP Differentiation */}
        <section
          id="why-dsp"
          className="border-y border-[var(--border)] bg-[var(--card)] py-14"
        >
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6">
            <div className="max-w-[680px]">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--dsp-gold)]">
                WHY DSP AI INDICATOR
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold text-[var(--fg)]">
                Built Around Financial Discipline, Not Generic Chat
              </h2>
            </div>

            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Scale,
                  title: "Asset-Specific Valuation",
                  desc: "Separate frameworks for Operating Equities, Banks & NBFCs (NIM, CASA, GNPA), REITs/InvITs (NDCF yield), Funds & Bonds.",
                },
                {
                  icon: Layers,
                  title: "Interactive DCF Sensitivity",
                  desc: "Test revenue growth, operating margin, and WACC assumptions side-by-side against the verified engine baseline.",
                },
                {
                  icon: GitCompareArrows,
                  title: "Cross-Asset Comparison",
                  desc: "Compare up to 4 issuers across Valuation, Profitability & Moat, and Forensic Payout with mismatch guardrails.",
                },
                {
                  icon: Compass,
                  title: "Multi-Asset Screener",
                  desc: "Combine natural-language screening prompts with numeric filters across ROE, ROCE, leverage, and dividend consistency.",
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.title}
                    className="rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-5"
                  >
                    <div className="grid size-10 place-items-center rounded-[8px] border border-[var(--border)] bg-[var(--card)] text-[var(--accent)]">
                      <Icon className="size-5" aria-hidden />
                    </div>
                    <h3 className="mt-4 font-display text-lg font-bold text-[var(--fg)]">
                      {card.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-[var(--muted-foreground)]">
                      {card.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. Synchronized Pricing Preview & Research Blog CTA */}
        <section className="mx-auto max-w-[1160px] px-4 py-14 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
                TRANSPARENT COMMERCIAL TIERS
              </p>
              <h2 className="mt-1 font-display text-3xl font-bold text-[var(--fg)]">
                Start Free, Upgrade When Your Desk Scales
              </h2>
            </div>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--accent)] hover:underline"
            >
              Compare Full Pricing &amp; GST Details{" "}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {plans.map((plan) => {
              const b = computePayableBreakdown(plan, "annual");
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-[12px] border p-6 ${
                    plan.highlighted
                      ? "border-[var(--accent)] bg-[var(--card)]"
                      : "border-[var(--border)] bg-[var(--card)]"
                  }`}
                >
                  <div>
                    <h3 className="font-display text-2xl font-bold text-[var(--fg)]">
                      {plan.name}
                    </h3>
                    <p className="mt-1 text-[13px] text-[var(--muted-foreground)]">
                      {plan.tagline}
                    </p>
                    <p className="mt-4 font-mono text-2xl font-bold tabular-nums text-[var(--fg)]">
                      {b.customQuote
                        ? "Custom"
                        : b.baseInr === 0
                          ? "₹0 / forever"
                          : `₹${plan.monthlyPriceInr?.toLocaleString("en-IN")}/mo`}
                    </p>
                    {!b.customQuote && b.annualSavingsInr > 0 && (
                      <p className="mt-1 font-mono text-[11px] text-[var(--success-fg)]">
                        Or ₹{plan.annualPriceInr?.toLocaleString("en-IN")}/yr (save{" "}
                        {b.annualSavingsPct}%)
                      </p>
                    )}
                    <ul className="mt-4 space-y-2 text-[13px] text-[var(--muted-foreground)]">
                      {plan.featureBullets.slice(0, 3).map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <Check
                            className="mt-0.5 size-4 shrink-0 text-[var(--accent)]"
                            aria-hidden
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    href={`/pricing?plan=${plan.id}`}
                    className="mt-6 block rounded-[8px] bg-[#14243B] px-4 py-2.5 text-center text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                  >
                    {plan.id === "enterprise" ? "Contact Sales" : `Choose ${plan.name}`}
                  </Link>
                </div>
              );
            })}
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface-low)] p-6">
            <div className="flex items-start gap-3">
              <BookOpen className="mt-1 size-5 shrink-0 text-[var(--accent)]" aria-hidden />
              <div>
                <h3 className="font-display text-xl font-bold text-[var(--fg)]">
                  Explore Verified Public Research Publications
                </h3>
                <p className="mt-1 text-[13px] text-[var(--muted-foreground)]">
                  Read editorial equity briefs and launch any published thesis directly
                  inside DSP AI Indicator.
                </p>
              </div>
            </div>
            <Link
              href="/blog"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              Read Research Blog <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
