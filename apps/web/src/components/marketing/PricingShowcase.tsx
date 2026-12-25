"use client";

import { Check, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  COMMERCIAL_PRICING_DISCLOSURE,
  FEATURE_MATRIX_ROWS,
  PRODUCT_EDITIONS,
} from "@/lib/commercial";

export function PricingShowcase() {
  const [yearly, setYearly] = useState(false);

  return (
    <div className="mx-auto max-w-[1140px] px-5 py-16 sm:px-8">
      <div className="text-center">
        <h1 className="font-[family-name:var(--font-display)] text-[clamp(2rem,4vw,3rem)] font-bold tracking-tight text-[#0f172a] [text-wrap:balance] dark:text-[#f8fafc]">
          Choose your{" "}
          <span className="italic text-[var(--accent)] dark:text-[#34d399]">plan</span>
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-[15px] text-[#475569] dark:text-[#94a3b8]">
          Start free with core research tools. Illustrative DSP editions shown
          below for planning — live checkout is not enabled on this release.
        </p>

        <div className="mt-7 inline-flex items-center gap-3">
          <span
            className={`text-sm font-semibold ${
              !yearly
                ? "text-[#0f172a] dark:text-white"
                : "text-[#64748b] dark:text-[#94a3b8]"
            }`}
          >
            Monthly
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={yearly}
            aria-label="Toggle annual billing view"
            onClick={() => setYearly((prev) => !prev)}
            className={`relative inline-flex h-7 w-13 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              yearly ? "bg-[var(--accent)]" : "bg-[#94a3b8]"
            }`}
          >
            <span
              className={`inline-block size-5 transform rounded-full bg-white shadow-xs transition-transform ${
                yearly ? "translate-x-7" : "translate-x-1"
              }`}
            />
          </button>
          <span
            className={`text-sm font-semibold ${
              yearly
                ? "text-[#0f172a] dark:text-white"
                : "text-[#64748b] dark:text-[#94a3b8]"
            }`}
          >
            Yearly
          </span>
          <span className="text-xs font-semibold text-[var(--accent)] dark:text-[#34d399]">
            Save 17%
          </span>
        </div>
      </div>

      <div className="mt-12 grid gap-6 lg:grid-cols-3">
        <div className="relative flex flex-col justify-between rounded-3xl border-2 border-[var(--accent)] bg-white p-7 dark:bg-[#111520]">
          <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-1 text-xs font-semibold text-[var(--accent-fg)]">
            Current plan
          </span>
          <div>
            <h2 className="text-xl font-bold text-[#0f172a] dark:text-[#f8fafc]">
              Research
            </h2>
            <p className="mt-1 text-sm text-[#64748b] dark:text-[#94a3b8]">
              For independent analysts &amp; learners
            </p>
            <div className="mt-6 flex items-baseline gap-1">
              <span className="font-mono text-4xl font-bold tabular-nums text-[#0f172a] dark:text-white">
                ₹0
              </span>
              <span className="text-sm text-[#526174] dark:text-[#94a3b8]">/month</span>
            </div>
            <p className="mt-1 text-xs text-[#526174] dark:text-[#94a3b8]">Free forever</p>

            <ul className="mt-6 space-y-3 border-t border-[#f1f5f9] pt-6 text-sm text-[#334155] dark:border-[#1e2538] dark:text-[#cbd5e1]">
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>25 structured company analyses / month</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Full DSP Buffett &amp; valuation transparency</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Interactive AI Research Chat &amp; Google Search</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>10 HTML / CSV report exports per month</span>
              </li>
            </ul>
          </div>

          <Link
            href="/analysis"
            className="mt-8 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--accent)] bg-white text-sm font-semibold text-[var(--accent)] transition-colors hover:bg-[#f1f7f4] dark:bg-transparent dark:text-[#34d399]"
          >
            Start researching free
          </Link>
        </div>

        <div className="relative flex flex-col justify-between rounded-3xl border-2 border-[#eab308] bg-white p-7 shadow-[0_12px_36px_rgba(234,179,8,0.08)] dark:bg-[#111520]">
          <span className="absolute -top-3.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-[#eab308] px-4 py-1 text-xs font-bold text-[#0f172a]">
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>Everything unlocked</span>
          </span>
          <div>
            <h2 className="text-xl font-bold text-[#0f172a] dark:text-[#f8fafc]">
              Professional
            </h2>
            <p className="mt-1 text-sm text-[#64748b] dark:text-[#94a3b8]">
              For active investors &amp; boutique research desks
            </p>
            <div className="mt-6 flex items-baseline gap-1">
              <span className="font-mono text-4xl font-bold tabular-nums text-[#0f172a] dark:text-white">
                {yearly ? "₹417" : "₹499"}
              </span>
              <span className="text-sm text-[#526174] dark:text-[#94a3b8]">/month</span>
            </div>
            <p className="mt-1 text-xs text-[#526174] dark:text-[#94a3b8]">
              {yearly
                ? "Illustrative ₹4,999 billed yearly · Save ₹989/yr"
                : "Illustrative monthly packaging · not live checkout"}
            </p>

            <ul className="mt-6 space-y-3 border-t border-[#f1f5f9] pt-6 text-sm text-[#334155] dark:border-[#1e2538] dark:text-[#cbd5e1]">
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>500 company analyses &amp; 5 team seats (illustrative)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Autonomous Deep Research &amp; Carbon deep reasoning</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Document analysis (PDF, Excel, Word, PowerPoint)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Portfolio Intelligence &amp; institutional report exports</span>
              </li>
            </ul>
          </div>

          <Link
            href="/contact"
            className="mt-8 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[var(--accent)] text-sm font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
          >
            Request desk access
          </Link>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-[#e2e8f0] bg-[#f8faf9] p-7 dark:border-[#1e2538] dark:bg-[#0d111a]">
          <div>
            <h2 className="text-xl font-bold text-[#0f172a] dark:text-[#f8fafc]">
              Enterprise
            </h2>
            <p className="mt-1 text-sm text-[#64748b] dark:text-[#94a3b8]">
              For institutions, funds &amp; research platforms
            </p>
            <div className="mt-6 flex items-baseline gap-1">
              <span className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#0f172a] dark:text-white">
                Custom
              </span>
            </div>
            <p className="mt-1 text-xs text-[#526174] dark:text-[#94a3b8]">
              Contact programme administrator
            </p>

            <ul className="mt-6 space-y-3 border-t border-[#e5ece9] pt-6 text-sm text-[#334155] dark:border-[#1e2538] dark:text-[#cbd5e1]">
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Unlimited seats, analyses, and institutional exports</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>SSO / IdP, audit logging &amp; dedicated governance</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <span>Custom data connectors &amp; contracted SLA</span>
              </li>
            </ul>
          </div>

          <Link
            href="/contact"
            className="mt-8 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[#cbd5e1] bg-white text-sm font-semibold text-[#1e293b] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#dde2ed]"
          >
            Contact programme desk
          </Link>
        </div>
      </div>

      <p
        role="note"
        className="mt-8 rounded-2xl border border-[#dce8e3] bg-[#f1f7f4] px-5 py-3.5 text-center text-xs leading-relaxed text-[#475569] dark:border-[#1e2538] dark:bg-[#111520] dark:text-[#94a3b8]"
      >
        {COMMERCIAL_PRICING_DISCLOSURE}
      </p>

      <div className="mt-14">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
          Capability matrix (illustrative)
        </h2>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-[#e5e7eb] bg-white dark:border-[#1e2538] dark:bg-[#111520]">
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e5e7eb] bg-[#f8faf9] dark:border-[#1e2538] dark:bg-[#0d111a]">
                <th scope="col" className="px-5 py-3.5 font-semibold text-[#0f172a] dark:text-[#f8fafc]">
                  Capability
                </th>
                {PRODUCT_EDITIONS.map((e) => (
                  <th
                    scope="col"
                    key={e.id}
                    className="px-4 py-3.5 font-semibold text-[#0f172a] dark:text-[#f8fafc]"
                  >
                    {e.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9] dark:divide-[#1e2538]">
              {FEATURE_MATRIX_ROWS.map((row) => (
                <tr key={row.key}>
                  <th
                    scope="row"
                    className="px-5 py-3 font-medium text-[#1e293b] dark:text-[#e2e8f0]"
                  >
                    {row.label}
                  </th>
                  {PRODUCT_EDITIONS.map((edition) => {
                    const value = edition.features[row.key];
                    const label =
                      typeof value === "boolean"
                        ? value
                          ? "Planned"
                          : "Not in edition"
                        : String(value);
                    return (
                      <td
                        key={edition.id}
                        className="px-4 py-3 text-[#475569] dark:text-[#94a3b8]"
                      >
                        {label}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
