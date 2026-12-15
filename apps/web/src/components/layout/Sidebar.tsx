"use client";

import {
  LayoutDashboard,
  Building2,
  Briefcase,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Shield,
  ShieldCheck,
  FileText,
  Settings,
  User,
  Plus,
  LogOut,
  GitCompareArrows,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState, type KeyboardEvent } from "react";

import { Sidebar as DsSidebar, SidebarGroup } from "@/components/ds";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useDashboardPrefsStore } from "@/lib/dashboard";
import {
  getAdminNavigation,
  getInvestorNavigation,
  isActivePath,
  type ShellNavIconId,
  type ShellNavItem,
} from "@/lib/shell";
import { cn } from "@/lib/utils";

const ICONS: Record<ShellNavIconId, LucideIcon> = {
  dashboard: LayoutDashboard,
  analysis: Building2,
  portfolio: Briefcase,
  research: BookOpen,
  reports: FileText,
  admin: Shield,
  settings: Settings,
  profile: User,
  compare: GitCompareArrows,
  copilot: Sparkles,
};

function NavLink({
  item,
  collapsed,
  mobile,
  onNavigate,
  nested = false,
}: {
  item: ShellNavItem;
  collapsed: boolean;
  mobile: boolean;
  onNavigate?: () => void;
  nested?: boolean;
}) {
  const pathname = usePathname();
  const active = isActivePath(pathname, item.href);
  const Icon = ICONS[item.icon];
  const hideLabel = collapsed && !mobile;

  return (
    <Link
      href={item.href}
      title={item.label}
      data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-${item.id}`}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] motion-reduce:transition-none",
        mobile ? "min-h-11" : "min-h-9",
        hideLabel ? "justify-center" : "justify-start",
        nested && !hideLabel ? "pl-8" : null,
        active
          ? "bg-[var(--surface-2,#181e2e)] text-[var(--foreground)] border-l-2 border-[var(--accent)] font-medium"
          : "text-[var(--muted-foreground,#6b7a99)] hover:bg-[var(--surface-2,#181e2e)] hover:text-[var(--foreground)]",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {!hideLabel ? <span className="truncate">{item.label}</span> : null}
      {hideLabel ? <span className="sr-only">{item.label}</span> : null}
    </Link>
  );
}

function NavTree({
  items,
  collapsed,
  mobile,
  onNavigate,
}: {
  items: ShellNavItem[];
  collapsed: boolean;
  mobile: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  return (
    <>
      {items.map((item) => {
        const hasChildren = Boolean(item.children?.length);
        const childActive = item.children?.some((c) => isActivePath(pathname, c.href));
        const open =
          expanded[item.id] ?? (childActive || isActivePath(pathname, item.href));

        return (
          <div key={item.id} className="flex flex-col gap-0.5">
            <div className="flex items-center gap-0.5">
              <div className="min-w-0 flex-1">
                <NavLink
                  item={item}
                  collapsed={collapsed}
                  mobile={mobile}
                  onNavigate={onNavigate}
                />
              </div>
              {hasChildren && !(collapsed && !mobile) ? (
                <button
                  type="button"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--muted)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-${item.id}-expand`}
                  aria-expanded={open}
                  aria-label={
                    open
                      ? `Collapse ${item.label} submenu`
                      : `Expand ${item.label} submenu`
                  }
                  onClick={() => setExpanded((s) => ({ ...s, [item.id]: !open }))}
                >
                  {open ? (
                    <ChevronDown className="size-4" aria-hidden />
                  ) : (
                    <ChevronRight className="size-4" aria-hidden />
                  )}
                </button>
              ) : null}
            </div>
            {hasChildren && open && !(collapsed && !mobile)
              ? item.children!.map((child) => (
                  <NavLink
                    key={child.id}
                    item={child}
                    collapsed={collapsed}
                    mobile={mobile}
                    onNavigate={onNavigate}
                    nested
                  />
                ))
              : null}
          </div>
        );
      })}
    </>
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
  const permissions = useMemo(
    () => session?.permissions ?? user?.permissions ?? [],
    [session?.permissions, user?.permissions],
  );
  const roles = useMemo(
    () => session?.roles ?? user?.roles ?? [],
    [session?.roles, user?.roles],
  );

  const investorSections = useMemo(
    () => getInvestorNavigation(permissions, roles),
    [permissions, roles],
  );
  const adminItems = useMemo(
    () => getAdminNavigation(permissions, roles),
    [permissions, roles],
  );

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
      const next = links[(index + 1 + links.length) % links.length];
      next?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = links[(index - 1 + links.length) % links.length];
      prev?.focus();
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
        "shrink-0 transition-[width] duration-200 motion-reduce:transition-none",
        mobile
          ? "flex h-full w-[240px] flex-col"
          : cn(
              "sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] md:flex",
              collapsed ? "w-[4.5rem]" : "w-[240px]",
            ),
      )}
      aria-label="Primary"
      data-collapsed={hideLabels ? "true" : undefined}
    >
      {/* Brand header — restrained DSP navy/gold mark */}
      <Link
        href="/"
        onClick={onNavigate}
        data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-home`}
        className="border-b border-[var(--border)] px-[18px] pb-4 pt-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <span className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-[28px] shrink-0 place-items-center rounded-md border border-[#c8a24a]/60 bg-[#0f172a] font-mono text-[11px] font-semibold text-[#c8a24a]"
          >
            DSP
          </span>
          {!hideLabels && (
            <span className="font-[family-name:var(--font-display)] text-base font-semibold tracking-tight text-[var(--fg)]">
              DSP Indicator
            </span>
          )}
        </span>
        {!hideLabels && (
          <span className="mt-1 block font-mono text-[10px] tracking-wider text-[var(--muted)]">
            INSTITUTIONAL RESEARCH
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
            "flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-[13px] font-medium text-[var(--fg)] transition-colors hover:border-[#c8a24a]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
            mobile ? "min-h-11" : "min-h-10",
          )}
        >
          <Plus className="size-4 shrink-0 text-[#c8a24a]" aria-hidden />
          {!hideLabels && <span>New Research</span>}
        </Link>

        <Link
          href={completeDspHref}
          onClick={onNavigate}
          data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-complete-dsp-cta`}
          title="Complete DSP Analysis"
          className={cn(
            "flex items-center justify-center gap-2 rounded-lg border border-[#c8a24a]/50 bg-[#0f172a] px-2.5 text-xs font-semibold text-[#f8fafc] transition-colors hover:border-[#c8a24a] hover:bg-[#1e293b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
            mobile ? "min-h-11" : "min-h-9",
          )}
        >
          <ShieldCheck className="size-3.5 shrink-0 text-[#c8a24a]" aria-hidden />
          {!hideLabels && <span className="truncate">Complete DSP Analysis</span>}
        </Link>
      </div>

      {/* Recent company shortcuts (shown progressively only when populated) */}
      {!hideLabels && recentSearches.length > 0 && (
        <div className="border-b border-[var(--border)] px-3.5 py-2.5">
          <p className="mb-1 font-mono text-[10px] tracking-wider text-[var(--muted)]">
            RECENT
          </p>
          <div className="space-y-0.5">
            {recentSearches.slice(0, 3).map(({ query }) => (
              <Link
                key={query}
                href={buildAnalysisUrl({ symbol: query, mode: "full" })}
                onClick={onNavigate}
                data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-recent-${query}`}
                className="block truncate rounded-md px-2 py-1 text-xs text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {query}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Simplified 5-section investor navigation + separate RBAC admin section */}
      <DsSidebar
        collapsed={hideLabels}
        className="!w-full flex-1 border-0 bg-transparent"
        onKeyDown={onNavKeyDown}
      >
        {investorSections.map((section) => (
          <SidebarGroup
            key={section.id}
            label={section.label}
            collapsed={hideLabels}
          >
            <NavTree
              items={section.items}
              collapsed={collapsed}
              mobile={mobile}
              onNavigate={onNavigate}
            />
          </SidebarGroup>
        ))}

        {adminItems.length > 0 && (
          <div
            data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-admin-section`}
            className="mt-2 border-t border-[var(--border)] pt-2"
          >
            <SidebarGroup label="Administration" collapsed={hideLabels}>
              <NavTree
                items={adminItems}
                collapsed={collapsed}
                mobile={mobile}
                onNavigate={onNavigate}
              />
            </SidebarGroup>
          </div>
        )}
      </DsSidebar>

      {/* Compact account session footer */}
      <div className="mt-auto border-t border-[var(--border)] p-2.5">
        <div className="flex items-center justify-between gap-2 px-1.5 py-1">
          <Link
            href={session ? "/profile" : "/login"}
            onClick={onNavigate}
            data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-account`}
            className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg px-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full border border-[#c8a24a]/40 bg-[#0f172a] text-[11px] font-medium text-[#c8a24a]">
              {user ? (
                user.displayName.slice(0, 2).toUpperCase()
              ) : (
                <User className="size-3.5" aria-hidden />
              )}
            </span>
            {!hideLabels && (
              <span className="truncate font-medium text-[var(--fg)]">
                {user?.displayName || "Sign in"}
              </span>
            )}
          </Link>
          {session && !hideLabels && (
            <Link
              href="/logout"
              onClick={onNavigate}
              data-testid={`sidebar-${mobile ? "mobile" : "desktop"}-logout`}
              aria-label="Log out"
              className="inline-flex size-9 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <LogOut className="size-4" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </aside>
  );
}
