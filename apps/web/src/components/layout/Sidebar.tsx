"use client";

import {
  BookOpen,
  Briefcase,
  Building2,
  FileText,
  Filter,
  GitCompareArrows,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Tag,
  User,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type KeyboardEvent } from "react";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";
import { hasPlatformAdminAccess } from "@/lib/auth/rbacPolicy";
import { useDashboardPrefsStore } from "@/lib/dashboard";
import { isActivePath } from "@/lib/shell";
import { cn } from "@/lib/utils";

type SidebarItem = {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
};

const RESEARCH_ITEMS: SidebarItem[] = [
  { id: "dashboard", label: "Research Home", href: "/dashboard", icon: LayoutDashboard },
  { id: "copilot", label: "AI Research Workspace", href: "/copilot", icon: Sparkles },
  { id: "analysis", label: "Detailed Analysis", href: "/analysis", icon: Building2 },
  { id: "compare", label: "Side-by-Side Compare", href: "/analysis/compare", icon: GitCompareArrows },
  { id: "screening", label: "Multi-Asset Screener", href: "/screening", icon: Filter },
];

const WORKSPACE_ITEMS: SidebarItem[] = [
  { id: "portfolio", label: "Portfolio & Watchlist", href: "/portfolio", icon: Briefcase },
  { id: "reports", label: "Saved Reports", href: "/reports", icon: FileText },
  { id: "blog", label: "Research Publications", href: "/blog", icon: BookOpen },
  { id: "pricing", label: "Plans & Pricing", href: "/pricing", icon: Tag },
  { id: "settings", label: "Account Settings", href: "/settings", icon: Settings },
];

function SidebarNavLink({
  item,
  collapsed,
  mobile,
  onNavigate,
}: {
  item: SidebarItem;
  collapsed: boolean;
  mobile: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const active =
    item.href === "/analysis"
      ? pathname === "/analysis"
      : isActivePath(pathname, item.href);
  const Icon = item.icon;
  const hideLabel = collapsed && !mobile;

  return (
    <Link
      href={item.href}
      title={item.label}
      data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-${item.id}`}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] font-medium transition-colors duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary-brand)]",
        mobile ? "min-h-11" : "min-h-9",
        hideLabel ? "justify-center" : "justify-start",
        active
          ? "border-l-2 border-[var(--secondary-brand)] bg-[var(--surface-container-low)] text-[var(--on-surface)] font-semibold"
          : "text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-low)] hover:text-[var(--on-surface)]",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {!hideLabel ? <span className="truncate">{item.label}</span> : null}
      {hideLabel ? <span className="sr-only">{item.label}</span> : null}
    </Link>
  );
}

export function Sidebar({
  collapsed,
  onNavigate,
  mobile = false,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
  mobile?: boolean;
}) {
  const { session, user } = useAuth();
  const isAdmin = hasPlatformAdminAccess(session);
  const recentSearches = useDashboardPrefsStore((s) => s.recentSearches);
  const hideLabels = collapsed && !mobile;
  const completeDspHref = buildAnalysisUrl({ mode: "full" });

  function onNavKeyDown(event: KeyboardEvent<HTMLElement>) {
    const root = event.currentTarget;
    const links = Array.from(root.querySelectorAll<HTMLAnchorElement>("a[href]"));
    if (!links.length) return;
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      links[(index + 1 + links.length) % links.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      links[(index - 1 + links.length) % links.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      links[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      links[links.length - 1]?.focus();
    }
  }

  return (
    <aside
      data-testid={mobile ? "mobile-sidebar" : "desktop-sidebar"}
      className={cn(
        "shrink-0 transition-[width] duration-[220ms] ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none",
        mobile
          ? "flex h-full w-[260px] flex-col bg-[var(--surface-container-lowest)]"
          : cn(
              "sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] md:flex",
              collapsed ? "w-[72px]" : "w-[260px]",
            ),
      )}
      aria-label="Primary"
      data-collapsed={hideLabels ? "true" : undefined}
    >
      {/* Brand header */}
      <Link
        href="/"
        onClick={onNavigate}
        data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-home`}
        className="border-b border-[var(--border)] px-4 pb-4 pt-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <DspBrandLogo size="sm" showWordmark={!hideLabels} />
        {!hideLabels && (
          <span className="mt-1.5 block font-mono text-[10px] tracking-[0.08em] text-[var(--muted)]">
            COMPLEX ANALYSIS. MADE SIMPLE.
          </span>
        )}
      </Link>

      {/* Primary Research CTAs */}
      <div className="space-y-2 border-b border-[var(--border)] p-3">
        <Link
          href="/copilot"
          onClick={onNavigate}
          data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-new-research`}
          title="New Research"
          className={cn(
            "flex items-center justify-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-[13px] font-semibold text-[var(--fg)] transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
            mobile ? "min-h-11" : "min-h-9",
          )}
        >
          <Plus className="size-4 shrink-0 text-[var(--dsp-gold-text)]" aria-hidden />
          {!hideLabels && <span>New Research</span>}
        </Link>

        <Link
          href={completeDspHref}
          onClick={onNavigate}
          data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-complete-dsp-cta`}
          title="Detailed DSP AI Analysis"
          className={cn(
            "flex items-center justify-center gap-2 rounded-[8px] border border-[var(--dsp-gold)]/50 bg-[var(--primary)] px-2.5 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary-brand)]",
            mobile ? "min-h-11" : "min-h-9",
          )}
        >
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
          {!hideLabels && <span className="truncate">Detailed DSP AI Analysis</span>}
        </Link>
      </div>

      {/* Recent company shortcuts */}
      {!hideLabels && recentSearches.length > 0 && (
        <div className="border-b border-[var(--outline-variant)] px-3.5 py-2.5">
          <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
            Recent
          </p>
          <div className="space-y-0.5">
            {recentSearches.slice(0, 3).map(({ query }) => (
              <Link
                key={query}
                href={buildAnalysisUrl({ symbol: query, mode: "full" })}
                onClick={onNavigate}
                data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-recent-${query}`}
                className="block truncate rounded-[8px] px-2 py-1 text-xs text-[var(--muted)] transition-colors duration-[120ms] ease-out hover:bg-[var(--surface-container-low)] hover:text-[var(--on-surface)]"
              >
                {query}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Navigation groups */}
      <nav
        className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3"
        onKeyDown={onNavKeyDown}
        aria-label="Workspace navigation"
      >
        <div>
          {!hideLabels && (
            <p className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
              Research Engine
            </p>
          )}
          <div className="space-y-0.5">
            {RESEARCH_ITEMS.map((item) => (
              <SidebarNavLink
                key={item.id}
                item={item}
                collapsed={collapsed}
                mobile={mobile}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>

        <div>
          {!hideLabels && (
            <p className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
              Library &amp; Account
            </p>
          )}
          <div className="space-y-0.5">
            {WORKSPACE_ITEMS.map((item) => (
              <SidebarNavLink
                key={item.id}
                item={item}
                collapsed={collapsed}
                mobile={mobile}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>

        {isAdmin && (
          <div
            data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-admin-section`}
            className="border-t border-[var(--border)] pt-3"
          >
            {!hideLabels && (
              <p className="mb-1.5 px-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                Administration
              </p>
            )}
            <SidebarNavLink
              item={{
                id: "admin",
                label: "Admin Control Plane",
                href: "/admin",
                icon: Shield,
              }}
              collapsed={collapsed}
              mobile={mobile}
              onNavigate={onNavigate}
            />
          </div>
        )}
      </nav>

      {/* Compact account footer */}
      <div className="mt-auto border-t border-[var(--border)] p-2.5">
        <div className="flex items-center justify-between gap-2 px-1.5 py-1">
          <Link
            href={session ? "/settings" : "/login"}
            onClick={onNavigate}
            data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-account`}
            className="flex min-h-9 min-w-0 items-center gap-2 rounded-[8px] px-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-[var(--dsp-gold)]/50 bg-[#14243B] text-[11px] font-semibold text-[#C8A24A]">
              {user ? (
                user.displayName.slice(0, 2).toUpperCase()
              ) : (
                <User className="size-3.5" aria-hidden />
              )}
            </span>
            {!hideLabels && (
              <div className="min-w-0">
                <span className="block truncate font-semibold text-[var(--fg)]">
                  {user?.displayName || "Sign in"}
                </span>
                {user?.email && (
                  <span className="block truncate text-[10px] text-[var(--muted)]">
                    {user.email}
                  </span>
                )}
              </div>
            )}
          </Link>
          {session && !hideLabels && (
            <Link
              href="/logout"
              onClick={onNavigate}
              data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-logout`}
              aria-label="Log out"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg)]"
            >
              <LogOut className="size-4" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </aside>
  );
}
