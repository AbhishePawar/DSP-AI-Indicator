"use client";

import { ArrowRight, Menu, Moon, Sun, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useTheme } from "@/providers/ThemeProvider";

export function StitchPublicHeader() {
  const { session } = useAuth();
  const { resolved, setMode } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { href: "/dashboard", label: "Research App" },
    { href: "/#why-dsp", label: "Why DSP" },
    { href: "/blog", label: "Research Blog" },
    { href: "/pricing", label: "Pricing" },
  ];

  return (
    <header
      data-testid="stitch-public-header"
      className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--header-bg)]/95 backdrop-blur-md"
    >
      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <DspBrandLogo size="sm" showWordmark />
        </Link>

        <nav aria-label="Public navigation" className="hidden items-center gap-6 md:flex">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-semibold text-[var(--muted)] transition-colors duration-[120ms] ease-out hover:text-[var(--fg)]"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <button
            type="button"
            onClick={() => setMode(resolved === "dark" ? "light" : "dark")}
            aria-label={resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex size-9 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)] hover:text-[var(--fg)]"
          >
            {resolved === "dark" ? (
              <Sun className="size-4 text-[#EAC166]" aria-hidden />
            ) : (
              <Moon className="size-4 text-[var(--fg)]" aria-hidden />
            )}
          </button>

          {session ? (
            <Link
              href="/dashboard"
              data-testid="public-header-open-app"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
            >
              <span>Open App</span>
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                data-testid="public-header-signin"
                className="inline-flex min-h-9 items-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                data-testid="public-header-join"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] bg-[var(--secondary-brand)] px-4 text-xs font-semibold text-[var(--on-secondary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
              >
                <span>Join Free</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="inline-flex size-10 items-center justify-center rounded-[8px] border border-[var(--border)] md:hidden"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {mobileOpen ? (
        <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-[8px] px-2 py-2 text-sm font-semibold text-[var(--fg)] hover:bg-[var(--surface-2)]"
              >
                {link.label}
              </Link>
            ))}
            <div className="flex items-center gap-2 border-t border-[var(--border)] pt-3">
              {session ? (
                <Link
                  href="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-semibold text-[var(--on-primary)] hover:opacity-90"
                >
                  Open App
                </Link>
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex min-h-10 flex-1 items-center justify-center rounded-[8px] border border-[var(--border)] text-xs font-semibold text-[var(--fg)]"
                  >
                    Sign In
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="inline-flex min-h-10 flex-1 items-center justify-center rounded-[8px] bg-[var(--secondary-brand)] text-xs font-semibold text-[var(--on-secondary)] hover:opacity-90"
                  >
                    Join Free
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
