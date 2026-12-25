import { ArrowUpRight, Check, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ABOUT_PARAGRAPHS } from "@/components/marketing/content";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Features & About",
  description: `About ${env.appName} — institutional equity research capabilities, DSP framework, and evidence-first AI.`,
  alternates: { canonical: "/about" },
};

const BENTO_FEATURES = [
  {
    number: "01",
    title: "Integrated Evidence Sources",
    body: "Structured company fundamentals, valuation multiples, financial statements, technical indicators, and live web grounding unified in one workspace.",
    highlight: true,
  },
  {
    number: "02",
    title: "Audit-Backed Transparency",
    body: "Every calculation and epistemic badge declares whether a figure is verified, calculated, estimated, or AI-interpreted — never black-box tips.",
    highlight: false,
  },
  {
    number: "03",
    title: "Fundamental & Technical Snapshot",
    body: "Combine Buffett business-quality gates, intrinsic valuation bands, risk governance, and momentum context in a single coherent report.",
    highlight: false,
  },
  {
    number: "04",
    title: "Multi-Modal AI Research Desk",
    body: "Ask questions in English or Indian regional languages, upload annual report PDFs or Excel sheets, launch autonomous Deep Research, or speak live via Voice.",
    highlight: false,
  },
  {
    number: "05",
    title: "Emotion-Free Discipline",
    body: "Explicit bear/base/bull assumptions, margin-of-safety checks, and red-flag scanners keep investment hypotheses grounded in repeatable process.",
    highlight: false,
  },
  {
    number: "06",
    title: "Institutional Governance",
    body: "Research-first presentation, transparent disclaimers, and clear separation between analytical computation and conversational commentary.",
    highlight: true,
  },
] as const;

const COMPARISON_ROWS = [
  {
    feature: "Authoritative DSP Buffett & valuation framework",
    dsp: "Built-in multi-stage analytical workflow with full evidence provenance",
    generic: "Ad-hoc prose summaries without structured institutional stages",
  },
  {
    feature: "Indian equities focus (NSE / BSE, INR reporting)",
    dsp: "Native Indian equity catalogue, Cr/Lakh formatting, and sector KPIs",
    generic: "US-centric defaults that frequently mis-scale Indian filings",
  },
  {
    feature: "Epistemic honesty & missing-data discipline",
    dsp: "Explicitly flags unavailable metrics instead of guessing figures",
    generic: "Prone to silently fabricating ratios or stale prices",
  },
  {
    feature: "Document & filing analysis (PDF, XLSX, DOCX)",
    dsp: "Upload annual reports, concall decks, or spreadsheets alongside live research",
    generic: "Disconnected chat sessions without portfolio or watchlist context",
  },
  {
    feature: "Autonomous Deep Research & Live Voice",
    dsp: "Cited multi-step web research plus real-time spoken analyst briefing",
    generic: "Single-pass text responses without integrated voice desk",
  },
] as const;

const RESEARCH_STARTERS = [
  {
    tag: "IT Services",
    symbol: "INFY",
    title: "Infosys — Capital efficiency, deal pipeline & valuation framework",
    excerpt:
      "Inspect ROCE durability, free-cash-flow conversion, peer multiple positioning, and margin sensitivity inside the complete DSP report.",
  },
  {
    tag: "Private Banking",
    symbol: "HDFCBANK",
    title: "HDFC Bank — Post-merger balance sheet quality & credit cycle lens",
    excerpt:
      "Review ROE trajectory, deposit franchise dynamics, valuation range, and institutional risk checks with full evidence traceability.",
  },
  {
    tag: "Conglomerate",
    symbol: "RELIANCE",
    title: "Reliance Industries — Multi-segment cash flows & capex discipline",
    excerpt:
      "Evaluate business-quality pillars, debt coverage, technical trend posture, and long-term compounding drivers in one view.",
  },
] as const;

export default function AboutPage() {
  return (
    <div className="bg-white dark:bg-[#090d16]">
      <section className="mx-auto max-w-[1160px] px-5 py-16 sm:px-8 sm:py-20">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0f6b53] dark:text-[#34d399]">
            Why {env.appName}
          </p>
          <h1 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(2.1rem,4vw,3.15rem)] font-bold leading-[1.12] tracking-tight text-[#0f172a] [text-wrap:balance] dark:text-[#f8fafc]">
            What makes it{" "}
            <span className="italic text-[#0f6b53] dark:text-[#34d399]">
              uniquely powerful
            </span>
          </h1>
          <p className="mt-4 text-[15.5px] leading-relaxed text-[#475569] dark:text-[#94a3b8]">
            Built around the authoritative DSP AI Indicator analytical framework,
            paired with modern conversational AI, live search grounding, document
            intelligence, and real-time voice briefings.
          </p>
        </div>

        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {BENTO_FEATURES.map((item) => (
            <article
              key={item.number}
              className={`flex flex-col justify-between rounded-3xl border p-7 transition-colors ${
                item.highlight
                  ? "border-[#cfe3da] bg-[#f1f7f4] dark:border-[#1f4a38] dark:bg-[#10261f]"
                  : "border-[#e5e7eb] bg-white dark:border-[#1e2538] dark:bg-[#111520]"
              }`}
            >
              <div>
                <span className="inline-flex items-center rounded-lg bg-white/90 px-2.5 py-1 font-mono text-xs font-bold text-[#0f6b53] ring-1 ring-[#d4e5de] dark:bg-[#090d16] dark:text-[#34d399] dark:ring-[#1f4a38]">
                  {item.number}
                </span>
                <h2 className="mt-5 font-[family-name:var(--font-display)] text-xl font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
                  {item.title}
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-[#475569] dark:text-[#94a3b8]">
                  {item.body}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-[#e6efeb] bg-[#f8fbf9] py-16 sm:py-20 dark:border-[#1e2538] dark:bg-[#0d111a]">
        <div className="mx-auto max-w-[1160px] px-5 sm:px-8">
          <div className="text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0f6b53] dark:text-[#34d399]">
              {env.appName} vs Generic LLMs
            </p>
            <h2 className="mt-3 font-[family-name:var(--font-display)] text-[clamp(1.9rem,3.6vw,2.85rem)] font-bold tracking-tight text-[#0f172a] [text-wrap:balance] dark:text-[#f8fafc]">
              Not just another AI.{" "}
              <span className="italic text-[#0f6b53] dark:text-[#34d399]">
                Built for investors.
              </span>
            </h2>
          </div>

          <div className="mt-10 overflow-x-auto rounded-3xl border border-[#dce8e3] bg-white shadow-[0_8px_30px_rgba(15,23,42,0.03)] dark:border-[#1e2538] dark:bg-[#111520]">
            <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#e5ece9] dark:border-[#1e2538]">
                  <th
                    scope="col"
                    className="w-[28%] px-6 py-4 text-xs font-semibold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]"
                  >
                    Capability
                  </th>
                  <th
                    scope="col"
                    className="w-[38%] bg-[#f1f7f4] px-6 py-4 text-sm font-bold text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]"
                  >
                    {env.appName}
                  </th>
                  <th
                    scope="col"
                    className="w-[34%] px-6 py-4 text-sm font-semibold text-[#64748b] dark:text-[#94a3b8]"
                  >
                    Generic LLMs
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf2f0] dark:divide-[#1e2538]">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.feature}>
                    <th
                      scope="row"
                      className="px-6 py-4 align-top font-semibold text-[#0f172a] dark:text-[#f8fafc]"
                    >
                      {row.feature}
                    </th>
                    <td className="bg-[#f1f7f4]/70 px-6 py-4 align-top text-[#1e293b] dark:bg-[#10261f]/60 dark:text-[#e2e8f0]">
                      <span className="flex items-start gap-2.5">
                        <Check
                          className="mt-0.5 size-4 shrink-0 text-[#0f6b53] dark:text-[#34d399]"
                          aria-hidden="true"
                        />
                        <span>{row.dsp}</span>
                      </span>
                    </td>
                    <td className="px-6 py-4 align-top text-[#64748b] dark:text-[#94a3b8]">
                      <span className="flex items-start gap-2.5">
                        <X
                          className="mt-0.5 size-4 shrink-0 text-[#94a3b8]"
                          aria-hidden="true"
                        />
                        <span>{row.generic}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1160px] px-5 py-16 sm:px-8 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0f6b53] dark:text-[#34d399]">
              Research
            </p>
            <h2 className="mt-2 font-[family-name:var(--font-display)] text-[clamp(1.85rem,3.4vw,2.65rem)] font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
              Latest{" "}
              <span className="italic text-[#0f6b53] dark:text-[#34d399]">
                research
              </span>
            </h2>
          </div>
          <Link
            href="/analysis"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0f6b53] hover:text-[#0b5340] dark:text-[#34d399]"
          >
            <span>Open full research workspace</span>
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {RESEARCH_STARTERS.map((card) => (
            <Link
              key={card.symbol}
              href={`/analysis?symbol=${encodeURIComponent(card.symbol)}`}
              className="group flex flex-col justify-between rounded-3xl border border-[#e5e7eb] bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-[#0f6b53]/50 hover:shadow-[0_12px_28px_rgba(15,107,83,0.08)] dark:border-[#1e2538] dark:bg-[#111520]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[#f1f7f4] px-3 py-1 text-xs font-semibold text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]">
                    {card.tag}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#64748b] dark:text-[#94a3b8]">
                    {card.symbol}
                  </span>
                </div>
                <h3 className="mt-4 font-[family-name:var(--font-display)] text-lg font-bold leading-snug text-[#0f172a] group-hover:text-[#0f6b53] dark:text-[#f8fafc] dark:group-hover:text-[#34d399]">
                  {card.title}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#475569] dark:text-[#94a3b8]">
                  {card.excerpt}
                </p>
              </div>
              <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f6b53] dark:text-[#34d399]">
                <span>Run Complete DSP Analysis</span>
                <ArrowUpRight
                  className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                  aria-hidden="true"
                />
              </span>
            </Link>
          ))}
        </div>

        <div className="mt-16 rounded-3xl border border-[#dce8e3] bg-[#f1f7f4] p-8 dark:border-[#1e2538] dark:bg-[#111520]">
          <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-[#0f172a] dark:text-[#f8fafc]">
            Research desk philosophy
          </h2>
          <div className="mt-3 max-w-3xl space-y-3 text-sm leading-relaxed text-[#475569] dark:text-[#94a3b8]">
            {ABOUT_PARAGRAPHS.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/analysis"
              className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0f6b53] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0b5340]"
            >
              Launch Stock Analysis
            </Link>
            <Link
              href="/contact"
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#cbd5e1] bg-white px-5 text-sm font-semibold text-[#1e293b] transition-colors hover:border-[#0f6b53] hover:text-[#0f6b53] dark:border-[#1e2538] dark:bg-[#090d16] dark:text-[#dde2ed]"
            >
              Contact research desk
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
