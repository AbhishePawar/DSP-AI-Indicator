import Link from "next/link";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";

export function StitchPublicFooter() {
  return (
    <footer
      data-testid="public-footer"
      className="border-t border-[var(--border)] bg-[var(--card)] text-[var(--fg)]"
    >
      <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <DspBrandLogo size="sm" showWordmark />
            <p className="max-w-md text-[13px] leading-relaxed text-[var(--muted-foreground)]">
              Institutional-grade financial research, Buffett-style business quality
              diagnostics, DCF valuation sensitivity, and forensic accounting checks —
              built strictly on verified primary filings.
            </p>
            <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
              Educational &amp; analytical research tool only. Not SEBI-registered investment
              advice, portfolio management, or trade execution.
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
              Platform
            </p>
            <ul className="space-y-2 text-[13px] text-[var(--muted-foreground)]">
              <li>
                <Link href="/dashboard" className="hover:text-[var(--fg)]">
                  Research Workspace
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-[var(--fg)]">
                  Pricing &amp; Plans
                </Link>
              </li>
              <li>
                <Link href="/blog" className="hover:text-[var(--fg)]">
                  Public Research Blog
                </Link>
              </li>
              <li>
                <Link href="/docs/research-methodology" className="hover:text-[var(--fg)]">
                  Research Methodology
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
              Governance &amp; Legal
            </p>
            <ul className="space-y-2 text-[13px] text-[var(--muted-foreground)]">
              <li>
                <Link href="/docs/disclaimer" className="hover:text-[var(--fg)]">
                  Research Disclaimer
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
              <li>
                <Link href="/contact" className="hover:text-[var(--fg)]">
                  Contact &amp; Support
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-6 text-[12px] text-[var(--muted-foreground)]">
          <p>© {new Date().getFullYear()} DSP AI Indicator. All rights reserved.</p>
          <p className="font-mono text-[11px]">
            dspaiindicator.com · Verified Evidence Protocol
          </p>
        </div>
      </div>
    </footer>
  );
}
