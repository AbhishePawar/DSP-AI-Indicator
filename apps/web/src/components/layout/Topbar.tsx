"use client";

import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Menu,
  Moon,
  Search,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Avatar, AvatarFallback, Button, Header, UserMenu } from "@/components/ds";
import { useAuth } from "@/lib/auth/AuthProvider";
import { env } from "@/lib/env";
import { useUiStore } from "@/lib/shell";
import { useTheme } from "@/providers/ThemeProvider";

export function Topbar({
  onMenuClick,
  onToggleCollapse,
  sidebarCollapsed,
}: {
  onMenuClick: () => void;
  onToggleCollapse: () => void;
  sidebarCollapsed: boolean;
}) {
  const { user, session } = useAuth();
  const { resolved, setMode } = useTheme();
  const router = useRouter();
  const setCommandPaletteOpen = useUiStore((s) => s.setCommandPaletteOpen);
  const initials = (user?.displayName || "U").slice(0, 2).toUpperCase();

  function toggleTheme() {
    setMode(resolved === "dark" ? "light" : "dark");
  }

  return (
    <Header
      aria-label="Application header"
      data-testid="app-topbar"
      className="!h-14 !min-h-14 !gap-2 !border-b !border-[var(--border)] !bg-[var(--header-bg)] !px-4 !py-0 motion-reduce:transition-none"
      left={
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            data-testid="open-navigation"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[8px] text-[var(--on-surface-variant)] transition-colors duration-[120ms] ease-out hover:bg-[var(--surface-container-low)] hover:text-[var(--on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary-brand)] md:hidden"
            onClick={onMenuClick}
            aria-label="Open navigation menu"
          >
            <Menu className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            className="hidden min-h-9 min-w-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--on-surface-variant)] transition-colors duration-[120ms] ease-out hover:bg-[var(--surface-container-low)] hover:text-[var(--on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary-brand)] md:inline-flex"
            data-testid="toggle-sidebar"
            onClick={onToggleCollapse}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={sidebarCollapsed}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="size-4" aria-hidden />
            ) : (
              <ChevronLeft className="size-4" aria-hidden />
            )}
          </button>
          <Link
            href="/dashboard"
            data-testid="topbar-home"
            className="flex min-w-0 items-center gap-2 font-[family-name:var(--font-display)] text-[17px] font-semibold tracking-tight text-[var(--on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary-brand)]"
            aria-label={`${env.appName} home`}
          >
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[4px] bg-[#14243B] font-mono text-[11px] font-bold text-[#C8A24A]">
              D
            </span>
            <span className="truncate">DSP AI Indicator</span>
          </Link>
        </div>
      }
      right={
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            variant="ghost"
            size="sm"
            data-testid="open-command-palette"
            className="min-h-9 gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-xs text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--fg)]"
            onClick={() => setCommandPaletteOpen(true)}
            aria-label="Open search and command palette"
          >
            <Search className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">Search ticker or route</span>
            <kbd className="hidden rounded border border-[var(--border)] bg-[var(--surface)] px-1 font-mono text-[10px] sm:inline">
              ⌘K
            </kbd>
          </Button>

          <button
            type="button"
            data-testid="topbar-theme-toggle"
            onClick={toggleTheme}
            aria-label={
              resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            className="inline-flex size-9 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--fg)]"
          >
            {resolved === "dark" ? (
              <Sun className="size-4 text-[#EAC166]" aria-hidden />
            ) : (
              <Moon className="size-4 text-[var(--fg)]" aria-hidden />
            )}
          </button>

          <Link
            href="/diagnostics"
            data-testid="topbar-diagnostics"
            className="hidden items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--fg)] lg:inline-flex"
            title="System & Runtime Diagnostics"
          >
            <Activity className="size-3.5" aria-hidden />
            <span>Diagnostics</span>
          </Link>

          {session && user ? (
            <UserMenu
              name={user.displayName}
              email={user.email || undefined}
              avatar={
                <Avatar className="size-7 border border-[var(--border)]">
                  <AvatarFallback className="bg-[#14243B] font-mono text-[10px] font-bold text-[#C8A24A]">
                    {initials}
                  </AvatarFallback>
                </Avatar>
              }
              items={[
                {
                  id: "reports",
                  label: "Saved Reports",
                  onSelect: () => router.push("/reports"),
                },
                {
                  id: "settings",
                  label: "Account Settings",
                  onSelect: () => router.push("/settings"),
                },
                {
                  id: "diagnostics",
                  label: "Diagnostics",
                  onSelect: () => router.push("/diagnostics"),
                },
                {
                  id: "logout",
                  label: "Log out",
                  destructive: true,
                  onSelect: () => router.push("/logout"),
                },
              ]}
            />
          ) : (
            <Link
              href="/login"
              data-testid="topbar-login"
              className="rounded-[8px] bg-[var(--primary)] px-3.5 py-1.5 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
            >
              Sign in
            </Link>
          )}
        </div>
      }
    />
  );
}
