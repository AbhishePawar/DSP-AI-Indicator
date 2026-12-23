"use client";

import { MessageSquare, MoonStar, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { useAuth } from "@/lib/auth/AuthProvider";
import { env } from "@/lib/env";
import { useTheme } from "@/providers/ThemeProvider";

import { MARKETING_NAV } from "./content";

export function MarketingHeader() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { cycleMode, resolved, mode } = useTheme();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;

    const panel = panelRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () =>
      panel
        ? Array.from(
            panel.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          )
        : [];

    const first = focusables()[0];
    first?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        menuButtonRef.current?.focus();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const items = focusables();
      if (!items.length) return;
      const firstEl = items[0]!;
      const lastEl = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [open]);

  const themeLabel =
    mode === "system"
      ? `Theme: System (${resolved}). Activate to cycle theme.`
      : `Theme: ${mode}. Activate to cycle theme. Currently showing ${resolved}.`;

  return (
    <header
      data-testid="marketing-header"
      className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--header-bg)]/95 backdrop-blur-md"
    >
      <div className="mx-auto flex min-h-[70px] max-w-[1200px] items-center justify-between gap-6 px-5 py-3.5 sm:px-8">
        <Link
          href="/"
          data-testid="marketing-home"
          aria-label={`${env.appName} home`}
          className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          <DspBrandLogo size="md" />
        </Link>

        <nav
          aria-label="Marketing"
          className="hidden items-center gap-1 lg:flex"
        >
          {MARKETING_NAV.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                data-testid={`marketing-nav-${item.label.toLowerCase()}`}
                className={`inline-flex items-center whitespace-nowrap rounded-lg px-3.5 py-2 text-[14px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  active
                    ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                    : "text-[var(--fg)] hover:text-[var(--accent)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2.5">
          <Link
            href="/"
            className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <MessageSquare className="size-4" aria-hidden="true" />
            <span>Research</span>
          </Link>

          <Link
            data-testid="marketing-account"
            href={user ? "/profile" : "/login"}
            className="hidden min-h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:inline-flex"
          >
            {user ? (
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--accent)] font-mono text-[10px] font-bold text-[var(--accent-fg)]">
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
            ) : null}
            <span className="max-w-28 truncate">
              {user?.displayName || "Sign in"}
            </span>
          </Link>

          <button
            data-testid="marketing-theme"
            type="button"
            onClick={cycleMode}
            className="inline-flex size-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--fg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            aria-label={themeLabel}
          >
            {resolved === "dark" ? (
              <Sun className="size-4" aria-hidden="true" />
            ) : (
              <MoonStar className="size-4" aria-hidden="true" />
            )}
          </button>

          <button
            data-testid="marketing-menu-toggle"
            ref={menuButtonRef}
            type="button"
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl border border-[var(--border)] px-2.5 text-sm font-medium text-[var(--fg)] lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => setOpen((v) => !v)}
          >
            Menu
          </button>
        </div>
      </div>

      {open ? (
        <nav
          data-testid="marketing-mobile-menu"
          ref={panelRef}
          id={menuId}
          aria-label="Marketing mobile"
          className="border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3 lg:hidden"
        >
          <ul className="flex flex-col gap-1">
            {MARKETING_NAV.map((item) => (
              <li key={item.href}>
                <Link
                  data-testid={`marketing-mobile-${item.label.toLowerCase()}`}
                  href={item.href}
                  className="flex min-h-11 items-center text-sm font-medium text-[var(--fg)] hover:text-[var(--accent)]"
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/analysis?mode=full&intent=dsp_indicator"
                className="flex min-h-11 items-center text-sm font-medium text-[var(--fg)] hover:text-[var(--accent)]"
                onClick={() => setOpen(false)}
              >
                Detailed DSP Analysis
              </Link>
            </li>
            <li>
              <Link
                href={user ? "/profile" : "/login"}
                className="flex min-h-11 items-center text-sm font-semibold text-[var(--accent)]"
                onClick={() => setOpen(false)}
              >
                {user ? user.displayName : "Sign in"}
              </Link>
            </li>
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
