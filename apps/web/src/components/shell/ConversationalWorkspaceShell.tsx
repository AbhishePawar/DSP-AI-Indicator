"use client";

import {
  BarChart2,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Eye,
  Home,
  MessageSquare,
  MoonStar,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  Search,
  Settings,
  SquarePen,
  Sun,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import {
  loadRecentAnalyses,
  type RecentAnalysisEntry,
} from "@/lib/analysis/recentAnalyses";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useDashboardPrefsStore } from "@/lib/dashboard";
import {
  groupConversationsByDate,
  useResearchConversationStore,
  type StoredResearchConversation,
} from "@/lib/research/conversationHistoryStore";
import {
  getAdminNavigation,
  getInvestorNavigation,
  useUiStore,
} from "@/lib/shell";
import { useTheme } from "@/providers/ThemeProvider";

export type WorkspaceNavKey = "home" | "analysis" | "watchlist" | "chat";

interface ConversationalWorkspaceShellProps {
  activeNav: WorkspaceNavKey;
  activeSymbol?: string | null;
  activeConversationId?: string | null;
  onNewResearch?: () => void;
  onSelectConversation?: (conversation: StoredResearchConversation) => void;
  onDeleteConversation?: (id: string) => void;
  onSelectSearchQuery?: (query: string) => void;
  defaultSidebarOpen?: boolean;
  children: ReactNode;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "IN";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function ConversationalWorkspaceShell({
  activeNav,
  activeSymbol,
  activeConversationId = null,
  onNewResearch,
  onSelectConversation,
  onDeleteConversation,
  onSelectSearchQuery,
  children,
}: ConversationalWorkspaceShellProps) {
  const router = useRouter();
  const { user, session } = useAuth();
  const { resolved: resolvedTheme, cycleMode } = useTheme();

  // Persisted collapsible desktop sidebar state via shared shell uiStore
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useUiStore((s) => s.setSidebarCollapsed);
  const toggleSidebarCollapsed = useUiStore((s) => s.toggleSidebarCollapsed);

  // Persisted research conversation history & search history
  const conversations = useResearchConversationStore((s) => s.conversations);
  const togglePinConversation = useResearchConversationStore(
    (s) => s.togglePinConversation,
  );
  const renameConversation = useResearchConversationStore(
    (s) => s.renameConversation,
  );
  const deleteStoredConversation = useResearchConversationStore(
    (s) => s.deleteConversation,
  );
  const recentSearches = useDashboardPrefsStore((s) => s.recentSearches);

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("");
  const [editingConvId, setEditingConvId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [recentAnalyses, setRecentAnalyses] = useState<RecentAnalysisEntry[]>(
    () => loadRecentAnalyses(),
  );

  const sidebarOpen = !sidebarCollapsed;

  useEffect(() => {
    const refresh = () => setRecentAnalyses(loadRecentAnalyses());
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileDrawerOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerOpen]);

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

  const filteredConversations = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.symbol && c.symbol.toLowerCase().includes(q)),
    );
  }, [conversations, historyFilter]);

  const groupedConversations = useMemo(
    () => groupConversationsByDate(filteredConversations),
    [filteredConversations],
  );

  const filteredSearches = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return recentSearches.slice(0, 6);
    return recentSearches
      .filter((item) => item.query.toLowerCase().includes(q))
      .slice(0, 6);
  }, [recentSearches, historyFilter]);

  const displayName = user?.displayName?.trim() || "Investor";
  const roleLabel = user?.role
    ? user.role.replace(/_/g, " ")
    : "Research workspace";

  const completeDspHref = buildAnalysisUrl({
    symbol: activeSymbol ?? null,
    mode: "full",
    intent: "dsp_indicator",
  });

  function handleToggleSidebar() {
    setRecentAnalyses(loadRecentAnalyses());
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setMobileDrawerOpen((prev) => !prev);
    } else {
      toggleSidebarCollapsed();
    }
  }

  function handleNewClick() {
    setMobileDrawerOpen(false);
    if (onNewResearch) {
      onNewResearch();
    } else {
      router.push("/");
    }
  }

  function handleConversationClick(conversation: StoredResearchConversation) {
    setMobileDrawerOpen(false);
    if (onSelectConversation) {
      onSelectConversation(conversation);
    } else {
      router.push(`/?thread=${encodeURIComponent(conversation.id)}`);
    }
  }

  function handleDeleteConv(id: string) {
    deleteStoredConversation(id);
    if (editingConvId === id) {
      setEditingConvId(null);
      setEditingTitle("");
    }
    onDeleteConversation?.(id);
  }

  function handleCommitRename(id: string) {
    const cleaned = editingTitle.trim();
    if (cleaned) {
      renameConversation(id, cleaned);
    }
    setEditingConvId(null);
    setEditingTitle("");
  }

  function handleSearchHistoryClick(searchQuery: string) {
    setMobileDrawerOpen(false);
    if (onSelectSearchQuery) {
      onSelectSearchQuery(searchQuery);
    } else {
      router.push(`/?q=${encodeURIComponent(searchQuery)}`);
    }
  }

  const expandedSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full w-full flex-col justify-between bg-[var(--surface-2)]">
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Top brand bar */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-3">
          <Link
            href="/"
            onClick={() => setMobileDrawerOpen(false)}
            className="inline-flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <DspBrandLogo size="sm" />
          </Link>

          <button
            type="button"
            onClick={() =>
              isMobile
                ? setMobileDrawerOpen(false)
                : setSidebarCollapsed(true)
            }
            aria-label={isMobile ? "Close workspace sidebar" : "Collapse sidebar"}
            aria-expanded={true}
            data-testid={isMobile ? "mobile-drawer-close" : "sidebar-collapse-btn"}
            className="inline-flex size-8 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {isMobile ? (
              <X className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* New research CTA + history search filter */}
        <div className="space-y-2 border-b border-[var(--border)]/70 px-3 py-2.5">
          <button
            type="button"
            onClick={handleNewClick}
            data-testid="sidebar-new-research"
            className="flex min-h-9 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-sm)] transition-colors hover:bg-[var(--accent-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <SquarePen className="size-3.5" aria-hidden="true" />
            <span>New research</span>
          </button>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden="true"
            />
            <label htmlFor={isMobile ? "mobile-history-filter" : "desktop-history-filter"} className="sr-only">
              Filter conversation and search history
            </label>
            <input
              id={isMobile ? "mobile-history-filter" : "desktop-history-filter"}
              type="search"
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              placeholder="Search history..."
              data-testid={isMobile ? "mobile-history-search" : "sidebar-history-search"}
              className="min-h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] pl-8 pr-2.5 text-xs text-[var(--fg)] placeholder:text-[var(--muted)]/80 focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        </div>

        {/* Scrollable history & navigation body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5">
          {/* Conversation History grouped by date */}
          <div data-testid="sidebar-conversation-history">
            <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Conversations
            </p>
            {groupedConversations.length > 0 ? (
              <div className="space-y-3">
                {groupedConversations.map((group) => (
                  <div key={group.key} data-testid={`history-group-${group.key}`}>
                    <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]/90">
                      {group.label}
                    </p>
                    <ul className="space-y-0.5">
                      {group.items.map((conv) => {
                        const isActive = activeConversationId === conv.id;
                        const isEditing = editingConvId === conv.id;

                        return (
                          <li
                            key={conv.id}
                            data-testid={`sidebar-conv-${conv.id}`}
                            className={`group rounded-xl transition-colors ${
                              isActive
                                ? "bg-[var(--surface)] shadow-[var(--shadow-sm)]"
                                : "hover:bg-[var(--surface)]/80"
                            }`}
                          >
                            {isEditing ? (
                              <div className="flex items-center gap-1 p-1.5">
                                <input
                                  type="text"
                                  value={editingTitle}
                                  onChange={(e) =>
                                    setEditingTitle(e.target.value)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      handleCommitRename(conv.id);
                                    } else if (e.key === "Escape") {
                                      setEditingConvId(null);
                                      setEditingTitle("");
                                    }
                                  }}
                                  aria-label="Rename conversation"
                                  data-testid="sidebar-rename-input"
                                  autoFocus
                                  className="min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--fg)] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCommitRename(conv.id)}
                                  aria-label="Save conversation name"
                                  className="inline-flex size-6 items-center justify-center rounded text-[var(--accent)] hover:bg-[var(--surface-2)]"
                                >
                                  <Check className="size-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingConvId(null);
                                    setEditingTitle("");
                                  }}
                                  aria-label="Cancel rename"
                                  className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-2)]"
                                >
                                  <X className="size-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 pr-1">
                                <button
                                  type="button"
                                  onClick={() => handleConversationClick(conv)}
                                  aria-current={isActive ? "true" : undefined}
                                  className={`flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1.5 text-left text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                                    isActive
                                      ? "font-semibold text-[var(--accent)]"
                                      : "text-[var(--fg)]/85 hover:text-[var(--accent)]"
                                  }`}
                                >
                                  <MessageSquare
                                    className="size-3.5 shrink-0 text-[var(--accent)]/80"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{conv.title}</span>
                                </button>

                                <div className="flex shrink-0 items-center gap-0.5 opacity-75 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                                  <button
                                    type="button"
                                    onClick={() => togglePinConversation(conv.id)}
                                    aria-label={
                                      conv.pinned
                                        ? `Unpin ${conv.title}`
                                        : `Pin ${conv.title}`
                                    }
                                    title={conv.pinned ? "Unpin" : "Pin"}
                                    className={`inline-flex size-6 items-center justify-center rounded hover:bg-[var(--surface-2)] ${
                                      conv.pinned
                                        ? "text-[var(--dsp-gold-text)]"
                                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                                    }`}
                                  >
                                    <Pin className="size-3" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingConvId(conv.id);
                                      setEditingTitle(conv.title);
                                    }}
                                    aria-label={`Rename ${conv.title}`}
                                    title="Rename"
                                    className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]"
                                  >
                                    <Pencil
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteConv(conv.id)}
                                    aria-label={`Delete ${conv.title}`}
                                    title="Delete"
                                    className="inline-flex size-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-fg)]"
                                  >
                                    <Trash2
                                      className="size-3"
                                      aria-hidden="true"
                                    />
                                  </button>
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-2 py-1 text-xs text-[var(--muted)]">
                {historyFilter.trim()
                  ? "No matching conversations."
                  : "Your research conversations appear here."}
              </p>
            )}
          </div>

          {/* Search History */}
          {filteredSearches.length > 0 ? (
            <div
              className="border-t border-[var(--border)] pt-3.5"
              data-testid="sidebar-search-history"
            >
              <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                Search History
              </p>
              <ul className="space-y-0.5">
                {filteredSearches.map((entry) => (
                  <li key={`${entry.query}-${entry.at}`}>
                    <button
                      type="button"
                      onClick={() => handleSearchHistoryClick(entry.query)}
                      className="flex min-h-8 w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs text-[var(--fg)]/85 transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <Clock
                        className="size-3 shrink-0 text-[var(--muted)]"
                        aria-hidden="true"
                      />
                      <span className="truncate">{entry.query}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Recent Company Analyses */}
          <div className="border-t border-[var(--border)] pt-3.5">
            <p className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Recent Analyses
            </p>
            {recentAnalyses.length > 0 ? (
              <ul className="space-y-0.5">
                {recentAnalyses.map((entry) => {
                  const isCurrent =
                    activeSymbol &&
                    entry.ticker.toUpperCase() === activeSymbol.toUpperCase();
                  return (
                    <li key={`${entry.ticker}-${entry.analysedAt}`}>
                      <Link
                        href={buildAnalysisUrl({
                          symbol: entry.ticker,
                          mode: "full",
                          intent: "dsp_indicator",
                        })}
                        onClick={() => setMobileDrawerOpen(false)}
                        className={`flex min-h-8 items-center gap-2 rounded-xl px-2 py-1.5 text-[12.5px] transition-colors ${
                          isCurrent
                            ? "bg-[var(--surface)] font-semibold text-[var(--fg)] shadow-[var(--shadow-sm)]"
                            : "text-[var(--fg)]/85 hover:bg-[var(--surface)] hover:text-[var(--accent)]"
                        }`}
                      >
                        <TrendingUp
                          className="size-3.5 shrink-0 text-[var(--accent)]"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {entry.company && entry.company !== entry.ticker
                            ? `${entry.company} (${entry.ticker})`
                            : `${entry.ticker} Analysis`}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-2 py-1 text-xs text-[var(--muted)]">
                Recent company analyses appear here
              </p>
            )}
          </div>

          {/* Unified 5-section Investor Navigation & gated Administration */}
          <div className="border-t border-[var(--border)] pt-3.5">
            <div className="space-y-3.5">
              {investorSections.map((section) => (
                <div key={section.id}>
                  <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    {section.label}
                  </p>
                  <ul className="space-y-0.5">
                    {section.items.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          onClick={() => setMobileDrawerOpen(false)}
                          className="flex min-h-8 items-center rounded-lg px-2 py-1.5 text-[13px] text-[var(--fg)]/85 transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent)]"
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              {adminItems.length > 0 ? (
                <div className="border-t border-[var(--border)] pt-3">
                  <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Administration
                  </p>
                  <ul className="space-y-0.5">
                    {adminItems.map((item) => (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          onClick={() => setMobileDrawerOpen(false)}
                          className="flex min-h-8 items-center rounded-lg px-2 py-1.5 text-[13px] text-[var(--fg)]/85 transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent)]"
                        >
                          {item.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Footer: DSP Protocol shortcut + Account & Settings */}
      <div className="space-y-2 border-t border-[var(--border)] p-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[var(--fg)]">
              DSP Protocol
            </span>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--dsp-gold-text)]">
              Evidence-first
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
            Full multi-stage quality, governance, risk, and valuation framework.
          </p>
          <Link
            href={completeDspHref}
            onClick={() => setMobileDrawerOpen(false)}
            className="mt-2 flex min-h-8 w-full items-center justify-center rounded-lg bg-[var(--accent)] text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-strong)]"
          >
            Detailed DSP AI Analysis
          </Link>
        </div>

        <div className="flex items-center gap-1.5">
          <Link
            href={user ? "/profile" : "/login"}
            onClick={() => setMobileDrawerOpen(false)}
            data-testid="workspace-account-card"
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 transition-colors hover:border-[var(--accent)]/60"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--dsp-gold)]/50 bg-[#14243B] text-xs font-semibold text-white">
              {getInitials(displayName)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[var(--fg)]">
                {user ? displayName : "Sign in"}
              </p>
              <p className="truncate text-[11px] capitalize text-[var(--muted)]">
                {user ? roleLabel : "Save research & watchlist"}
              </p>
            </div>
          </Link>
          <Link
            href="/settings"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label="Settings"
            title="Settings"
            data-testid="workspace-settings-link"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Settings className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );

  // Collapsed Desktop Compact Icon Rail (~60px wide)
  const collapsedRailContent = (
    <div
      data-testid="sidebar-compact-rail"
      className="flex h-full w-full flex-col items-center justify-between bg-[var(--surface-2)] py-3"
    >
      <div className="flex flex-col items-center gap-2">
        <Link
          href="/"
          aria-label="DSP AI Indicator Home"
          title="DSP AI Indicator"
          className="inline-flex items-center justify-center rounded-lg p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <DspBrandLogo size="sm" showWordmark={false} />
        </Link>

        <button
          type="button"
          onClick={() => setSidebarCollapsed(false)}
          aria-label="Expand sidebar"
          aria-expanded={false}
          title="Expand sidebar"
          data-testid="sidebar-rail-expand"
          className="inline-flex size-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <PanelLeftOpen className="size-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleNewClick}
          aria-label="New research"
          title="New research"
          data-testid="sidebar-rail-new"
          className="inline-flex size-9 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <SquarePen className="size-4" aria-hidden="true" />
        </button>

        <div className="my-1 h-px w-7 bg-[var(--border)]" />

        <nav aria-label="Compact workspace shortcuts" className="flex flex-col items-center gap-1.5">
          <Link
            href="/"
            aria-label="Research Home"
            title="Research"
            aria-current={activeNav === "home" ? "page" : undefined}
            className={`inline-flex size-9 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              activeNav === "home"
                ? "bg-[var(--surface)] text-[var(--accent)] shadow-[var(--shadow-sm)]"
                : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--fg)]"
            }`}
          >
            <Home className="size-4" aria-hidden="true" />
          </Link>
          <Link
            href={completeDspHref}
            aria-label="Detailed DSP AI Analysis"
            title="Detailed DSP AI Analysis"
            aria-current={activeNav === "analysis" ? "page" : undefined}
            className={`inline-flex size-9 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              activeNav === "analysis"
                ? "bg-[var(--surface)] text-[var(--accent)] shadow-[var(--shadow-sm)]"
                : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--fg)]"
            }`}
          >
            <BarChart2 className="size-4" aria-hidden="true" />
          </Link>
          <Link
            href="/portfolio"
            aria-label="Watchlist & Portfolio"
            title="Watchlist"
            aria-current={activeNav === "watchlist" ? "page" : undefined}
            className={`inline-flex size-9 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              activeNav === "watchlist"
                ? "bg-[var(--surface)] text-[var(--accent)] shadow-[var(--shadow-sm)]"
                : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--fg)]"
            }`}
          >
            <Eye className="size-4" aria-hidden="true" />
          </Link>
          <Link
            href="/research-workspace"
            aria-label="Saved Research"
            title="Saved Research"
            className="inline-flex size-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Bookmark className="size-4" aria-hidden="true" />
          </Link>
          <Link
            href="/blog"
            aria-label="Research Blog"
            title="Research Blog"
            className="inline-flex size-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <BookOpen className="size-4" aria-hidden="true" />
          </Link>
        </nav>
      </div>

      <div className="flex flex-col items-center gap-2">
        <Link
          href="/settings"
          aria-label="Settings"
          title="Settings"
          className="inline-flex size-9 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <Settings className="size-4" aria-hidden="true" />
        </Link>
        <Link
          href={user ? "/profile" : "/login"}
          aria-label={user ? `${displayName} profile` : "Sign in"}
          title={user ? displayName : "Sign in"}
          className="grid size-8 place-items-center rounded-full border border-[var(--dsp-gold)]/55 bg-[#14243B] text-[11px] font-semibold text-white transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {getInitials(displayName)}
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[var(--bg)] text-[var(--fg)] transition-colors">
      {/* Desktop Sliding Collapsible Sidebar (Expanded 276px <-> Compact Icon Rail 60px) */}
      <aside
        aria-label="Research history and workspace"
        data-testid="workspace-desktop-sidebar"
        data-sidebar-state={sidebarOpen ? "expanded" : "collapsed"}
        className={`sticky top-0 hidden h-screen shrink-0 overflow-hidden border-r border-[var(--border)] transition-[width] duration-200 ease-out motion-reduce:transition-none lg:block ${
          sidebarOpen ? "w-[276px]" : "w-[60px]"
        }`}
      >
        {sidebarOpen ? expandedSidebarContent(false) : collapsedRailContent}
      </aside>

      {/* Main Content Area — never remounts when sidebar collapses/expands */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          data-testid="marketing-header"
          className="sticky top-0 z-30 border-b border-[var(--border)]/70 bg-[var(--header-bg)]/92 backdrop-blur-md"
        >
          <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleSidebar}
                aria-label="Toggle DSP workspace sidebar"
                aria-expanded={sidebarOpen}
                data-testid="frontpage-menu-toggle"
                className="inline-flex size-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {sidebarOpen ? (
                  <PanelLeftClose className="size-[17px]" aria-hidden="true" />
                ) : (
                  <PanelLeftOpen className="size-[17px]" aria-hidden="true" />
                )}
              </button>

              {onNewResearch ? (
                <button
                  type="button"
                  onClick={handleNewClick}
                  aria-label="New research"
                  title="New research"
                  data-testid="frontpage-new-research"
                  className="inline-flex size-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <SquarePen className="size-[17px]" aria-hidden="true" />
                </button>
              ) : (
                <Link
                  href="/"
                  aria-label="New research"
                  title="New research"
                  data-testid="frontpage-new-research"
                  className="inline-flex size-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <SquarePen className="size-[17px]" aria-hidden="true" />
                </Link>
              )}

              <Link
                href="/"
                data-testid="marketing-home"
                className={`ml-1 items-center whitespace-nowrap rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  sidebarOpen ? "inline-flex lg:hidden" : "inline-flex"
                }`}
              >
                <DspBrandLogo size="sm" />
              </Link>
            </div>

            <div className="flex items-center gap-2">
              <nav
                aria-label="Primary shortcuts"
                className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-1"
              >
                <Link
                  href="/"
                  aria-current={activeNav === "home" ? "page" : undefined}
                  className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs transition-colors sm:text-[13px] ${
                    activeNav === "home"
                      ? "bg-[var(--surface)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]"
                      : "font-medium text-[var(--fg)] hover:text-[var(--accent)]"
                  }`}
                >
                  <Home className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Research</span>
                </Link>
                <Link
                  href={completeDspHref}
                  data-testid="frontpage-nav-stock-analysis"
                  aria-current={activeNav === "analysis" ? "page" : undefined}
                  className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs transition-colors sm:text-[13px] ${
                    activeNav === "analysis"
                      ? "bg-[var(--surface)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]"
                      : "font-medium text-[var(--fg)] hover:text-[var(--accent)]"
                  }`}
                >
                  <BarChart2 className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Complete DSP Analysis</span>
                  <span className="sm:hidden">DSP Analysis</span>
                </Link>
                <Link
                  href="/portfolio"
                  data-testid="frontpage-nav-watchlist"
                  aria-current={activeNav === "watchlist" ? "page" : undefined}
                  className={`hidden min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs transition-colors sm:inline-flex sm:text-[13px] ${
                    activeNav === "watchlist"
                      ? "bg-[var(--surface)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]"
                      : "font-medium text-[var(--fg)] hover:text-[var(--accent)]"
                  }`}
                >
                  <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Watchlist</span>
                </Link>
              </nav>

              <Link
                href="/blog"
                className="hidden min-h-9 items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] md:inline-flex"
              >
                Blog
              </Link>

              <button
                type="button"
                onClick={cycleMode}
                data-testid="marketing-theme"
                aria-label={`Switch theme (current: ${resolvedTheme})`}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="size-4" aria-hidden="true" />
                ) : (
                  <MoonStar className="size-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </header>

        <div className="min-w-0 flex-1">{children}</div>
      </div>

      {/* Responsive Mobile Slide-Out Drawer */}
      <div
        className={`fixed inset-0 z-50 flex transition-opacity duration-200 motion-reduce:transition-none lg:hidden ${
          mobileDrawerOpen
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0"
        }`}
        aria-hidden={!mobileDrawerOpen}
      >
        {mobileDrawerOpen ? (
          <div
            className="fixed inset-0 flex"
            role="dialog"
            aria-modal="true"
            aria-label="DSP Workspace Navigation"
            data-testid="frontpage-nav-drawer"
          >
            <button
              type="button"
              aria-label="Close workspace menu"
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            />
            <aside className="relative z-10 h-full w-[284px] max-w-[86vw] translate-x-0 border-r border-[var(--border)] shadow-xl transition-transform duration-200 ease-out motion-reduce:transition-none">
              {expandedSidebarContent(true)}
            </aside>
          </div>
        ) : null}
      </div>
    </div>
  );
}
