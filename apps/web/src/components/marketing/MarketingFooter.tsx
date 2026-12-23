import Link from "next/link";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { SUPPORT_CONTACT } from "@/lib/commercial";
import { env } from "@/lib/env";

export function MarketingFooter() {
  return (
    <footer className="border-t border-[var(--border)] bg-[var(--surface-2)]">
      <div className="mx-auto grid max-w-[1160px] gap-10 px-5 py-14 sm:px-8 md:grid-cols-4">
        <div className="md:col-span-2">
          <Link href="/" className="inline-flex items-center">
            <DspBrandLogo size="md" showTagline />
          </Link>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-[var(--muted)]">
            Evidence-first Indian and global equity research combining
            conversation-first simplicity with the authoritative DSP AI
            Indicator analytical framework.
          </p>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
            Platform
          </p>
          <ul className="mt-3 space-y-2.5 text-sm text-[var(--muted)]">
            <li>
              <Link
                className="hover:text-[var(--accent)]"
                href="/analysis?mode=full&intent=dsp_indicator"
              >
                Detailed DSP Analysis
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/blog">
                Research Blog
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/about">
                About &amp; Methodology
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/pricing">
                Pricing
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/faq">
                FAQ
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/contact">
                Contact
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
            Governance &amp; Legal
          </p>
          <ul className="mt-3 space-y-2.5 text-sm text-[var(--muted)]">
            <li>
              <Link className="hover:text-[var(--accent)]" href="/login">
                Sign in
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/docs/disclaimer">
                Research disclaimer
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/docs/privacy">
                Privacy policy
              </Link>
            </li>
            <li>
              <Link className="hover:text-[var(--accent)]" href="/docs/terms">
                Terms of use
              </Link>
            </li>
            <li>
              {SUPPORT_CONTACT.channelsPublished ? (
                <a
                  className="hover:text-[var(--accent)]"
                  href={`mailto:${SUPPORT_CONTACT.salesEmail}`}
                >
                  {SUPPORT_CONTACT.salesEmail}
                </a>
              ) : (
                <span className="text-xs text-[var(--muted)]">
                  {SUPPORT_CONTACT.unpublishedNote}
                </span>
              )}
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-[var(--border)] px-5 py-5 text-center text-xs leading-relaxed text-[var(--muted)]">
        © {new Date().getFullYear()} {env.appName} ({env.tagline}). For
        educational and informational research only — not a SEBI-registered
        investment advisor or brokerage order router.
      </div>
    </footer>
  );
}
