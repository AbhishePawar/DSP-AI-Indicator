"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Menu, Moon, Sun, X } from "lucide-react";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useTheme } from "@/providers/ThemeProvider";

const PUBLIC_NAV_LINKS = [
  { href: "/#capabilities", label: "Research App" },
  { href: "/#why-dsp", label: "Why DSP" },
  { href: "/pricing", label: "Pricing" },
  { href: "/blog", label: "Blog" },
] as const;

export function StitchPublicHeader() {
  const pathname = usePathname();
  const { session } = useAuth();
  const { resolved, setMode } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header
      data-testid="public-header"
      className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--card)]/95 backdrop-blur-sm"
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2">
          <DspBrandLogo size="sm" showWordmark />
        </Link>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Public navigation">
          {PUBLIC_NAV_LINKS.map((item) => {
            const active = item.href !== "/#capabilities" && item.href !== "/#why-dsp" && pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`text-[14px] font-bold transition-colors ${
                  active
                    ? "text-[var(--accent)]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <button
            type="button"
            onClick={() => setMode(resolved === "dark" ? "light" : "dark")}
            aria-label={resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex size-9 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--card)] text-[var(--fg)] hover:bg-[var(--surface-low)]"
          >
            {resolved === "dark" ? (
              <Sun className="size-4 text-[#EAC166]" aria-hidden />
            ) : (
              <Moon className="size-4 text-[#14243B]" aria-hidden />
            )}
          </button>

          {session ? (
            <Link
              href="/dashboard"
              data-testid="public-nav-open-app"
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              Open App
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                data-testid="public-nav-signin"
                className="rounded-[8px] border border-[var(--border)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                Sign In
              </Link>
              <Link
                href="/register"
                data-testid="public-nav-join"
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
              >
                Join Free
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle public menu"
          aria-expanded={mobileOpen}
          className="inline-flex size-10 items-center justify-center rounded-[8px] border border-[var(--border)] text-[var(--fg)] md:hidden"
        >
          {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--card)] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-2">
            {PUBLIC_NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-[8px] px-3 py-2 text-[14px] font-bold text-[var(--fg)] hover:bg-[var(--surface-low)]"
              >
                {item.label}
              </Link>
            ))}
            <div className="mt-2 flex items-center gap-2 border-t border-[var(--border)] pt-3">
              {session ? (
                <Link
                  href="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 rounded-[8px] bg-[#14243B] px-4 py-2.5 text-center text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                >
                  Open App
                </Link>
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex-1 rounded-[8px] border border-[var(--border)] px-4 py-2.5 text-center text-[13px] font-bold text-[var(--fg)]"
                  >
                    Sign In
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex-1 rounded-[8px] bg-[#14243B] px-4 py-2.5 text-center text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                  >
                    Join Free
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
