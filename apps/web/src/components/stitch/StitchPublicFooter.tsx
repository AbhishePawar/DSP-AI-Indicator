import Link from "next/link";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";

export function StitchPublicFooter() {
  return (
    <footer
      data-testid="stitch-public-footer"
      className="border-t border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
    >
      <div className="mx-auto max-w-[1160px] px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <DspBrandLogo size="sm" showWordmark />
            <p className="max-w-md text-xs leading-relaxed text-[var(--muted)]">
              DSP AI Indicator transforms complex financial statements, forensic
              accounting signals, Buffett-quality criteria, and valuation scenarios
              into transparent, evidence-backed research briefs.
            </p>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
              For research and educational use only · Not investment advice.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--fg)]">
              Platform
            </p>
            <ul className="space-y-1.5">
              <li>
                <Link href="/dashboard" className="hover:text-[var(--fg)]">
                  Research Workspace
                </Link>
              </li>
              <li>
                <Link href="/analysis" className="hover:text-[var(--fg)]">
                  Detailed DSP AI Analysis
                </Link>
              </li>
              <li>
                <Link href="/screening" className="hover:text-[var(--fg)]">
                  Multi-Asset Screener
                </Link>
              </li>
              <li>
                <Link href="/blog" className="hover:text-[var(--fg)]">
                  Research Blog
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-[var(--fg)]">
                  Pricing &amp; Plans
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-xs">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--fg)]">
              Governance &amp; Legal
            </p>
            <ul className="space-y-1.5">
              <li>
                <Link href="/docs/research-methodology" className="hover:text-[var(--fg)]">
                  Research Methodology
                </Link>
              </li>
              <li>
                <Link href="/docs/disclaimer" className="hover:text-[var(--fg)]">
                  Investment Disclaimer
                </Link>
              </li>
              <li>
                <Link href="/docs/risk-disclosure" className="hover:text-[var(--fg)]">
                  Risk Disclosure
                </Link>
              </li>
              <li>
                <Link href="/docs/privacy" className="hover:text-[var(--fg)]">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/docs/terms" className="hover:text-[var(--fg)]">
                  Terms of Service
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-6 text-[11px]">
          <span>© {new Date().getUTCFullYear()} DSP AI Indicator. All rights reserved.</span>
          <span className="font-mono">
            Authoritative Evidence Pipeline · Zero Fabricated Financial Data
          </span>
        </div>
      </div>
    </footer>
  );
}
