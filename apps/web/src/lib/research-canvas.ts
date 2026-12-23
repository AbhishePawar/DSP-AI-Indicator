import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import {
  escapeHtml,
  EXPORT_HTML_CSP_META,
  safeDownloadFilename,
} from "@/lib/launch/safeText";

export type CanvasTabId =
  | "overview"
  | "analysis"
  | "evidence"
  | "comparison"
  | "intelligence"
  | "timeline"
  | "notes";

export type CanvasTabMeta = {
  id: CanvasTabId;
  label: string;
  description: string;
  requiresFlag?: "researchIntelligence" | "companyComparison";
  href: (symbol: string | null) => string;
};

export const CANVAS_TABS: CanvasTabMeta[] = [
  {
    id: "overview",
    label: "Overview",
    description: "Company research summary and executive thesis",
    href: (sym) =>
      sym ? `/analysis?symbol=${encodeURIComponent(sym)}` : "/analysis",
  },
  {
    id: "analysis",
    label: "Analysis",
    description: "Deep fundamental, Buffett, and rating workspace",
    href: (sym) =>
      sym ? `/research/${encodeURIComponent(sym)}` : "/research",
  },
  {
    id: "evidence",
    label: "Evidence",
    description: "Supporting evidence and explainability trace",
    href: (sym) =>
      sym
        ? `/analysis?symbol=${encodeURIComponent(sym)}&section=evidence`
        : "/analysis?section=evidence",
  },
  {
    id: "comparison",
    label: "Comparison",
    description: "Side-by-side peer comparison workspace",
    requiresFlag: "companyComparison",
    href: (sym) =>
      sym
        ? `/analysis/compare?symbols=${encodeURIComponent(sym)}`
        : "/analysis/compare",
  },
  {
    id: "intelligence",
    label: "Intelligence",
    description: "Research accuracy, calibration, and outcome tracking",
    requiresFlag: "researchIntelligence",
    href: (sym) =>
      sym
        ? `/research/intelligence?symbol=${encodeURIComponent(sym)}`
        : "/research/intelligence",
  },
  {
    id: "timeline",
    label: "Timeline",
    description: "Combined notebook and session timeline",
    href: (sym) =>
      sym
        ? `/research/canvas?symbol=${encodeURIComponent(sym)}&tab=timeline`
        : "/research/canvas?tab=timeline",
  },
  {
    id: "notes",
    label: "Notes",
    description: "Personal research notebook entries",
    href: (sym) =>
      sym
        ? `/research/canvas?symbol=${encodeURIComponent(sym)}&tab=notes`
        : "/research/canvas?tab=notes",
  },
];

const TAB_ID_SET = new Set<string>(CANVAS_TABS.map((t) => t.id));

export function isCanvasTabId(
  value: string | null | undefined,
): value is CanvasTabId {
  return typeof value === "string" && TAB_ID_SET.has(value);
}

export function asCanvasTabId(value: string | null | undefined): CanvasTabId {
  return isCanvasTabId(value) ? value : "overview";
}

export const NOTEBOOK_KINDS = [
  "note",
  "thesis",
  "question",
  "action",
] as const;

export type NotebookEntryKind = (typeof NOTEBOOK_KINDS)[number];

export const NOTEBOOK_KIND_LABELS: Record<NotebookEntryKind, string> = {
  note: "Note",
  thesis: "Thesis",
  question: "Question",
  action: "Action Item",
};

export type NotebookEntry = {
  id: string;
  kind: NotebookEntryKind;
  text: string;
  symbol: string | null;
  bookmarked: boolean;
  createdAt: string;
};

export type BookmarkEntry = {
  id: string;
  label: string;
  href: string;
  createdAt: string;
};

export type SavedResearchSession = {
  id: string;
  title: string;
  symbol: string | null;
  tab: CanvasTabId;
  savedAt: string;
};

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

type CanvasPrefsState = {
  activeTab: CanvasTabId;
  setActiveTab: (tab: CanvasTabId) => void;
  symbol: string | null;
  setSymbol: (symbol: string | null) => void;
  leftOpen: boolean;
  rightOpen: boolean;
  bottomOpen: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
  toggleBottom: () => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
};

export const useResearchCanvasPrefsStore = create<CanvasPrefsState>()(
  persist(
    (set) => ({
      activeTab: "overview",
      setActiveTab: (activeTab) => set({ activeTab }),
      symbol: null,
      setSymbol: (symbol) => set({ symbol }),
      leftOpen: true,
      rightOpen: true,
      bottomOpen: true,
      toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
      toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
      toggleBottom: () => set((s) => ({ bottomOpen: !s.bottomOpen })),
      setLeftOpen: (leftOpen) => set({ leftOpen }),
      setRightOpen: (rightOpen) => set({ rightOpen }),
    }),
    {
      name: "dsp.research.canvas.prefs",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
      partialize: (s) => ({
        activeTab: s.activeTab,
        symbol: s.symbol,
      }),
    },
  ),
);

type NotebookState = {
  entries: NotebookEntry[];
  bookmarks: BookmarkEntry[];
  savedSessions: SavedResearchSession[];
  addEntry: (
    kind: NotebookEntryKind,
    text: string,
    symbol: string | null,
  ) => void;
  removeEntry: (id: string) => void;
  toggleBookmarkEntry: (id: string) => void;
  addBookmark: (label: string, href: string) => void;
  removeBookmark: (id: string) => void;
  saveSession: (
    title: string,
    symbol: string | null,
    tab: CanvasTabId,
  ) => void;
};

export const useResearchNotebookStore = create<NotebookState>()(
  persist(
    (set) => ({
      entries: [],
      bookmarks: [],
      savedSessions: [],
      addEntry: (kind, raw, symbol) => {
        const text = raw.trim();
        if (!text) return;
        set((s) => ({
          entries: [
            {
              id: `nb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind,
              text,
              symbol: symbol ? symbol.trim().toUpperCase() : null,
              bookmarked: false,
              createdAt: new Date().toISOString(),
            },
            ...s.entries,
          ],
        }));
      },
      removeEntry: (id) =>
        set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
      toggleBookmarkEntry: (id) =>
        set((s) => ({
          entries: s.entries.map((e) =>
            e.id === id ? { ...e, bookmarked: !e.bookmarked } : e,
          ),
        })),
      addBookmark: (label, href) => {
        const cleanLabel = label.trim();
        if (!cleanLabel) return;
        set((s) => ({
          bookmarks: [
            {
              id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              label: cleanLabel,
              href,
              createdAt: new Date().toISOString(),
            },
            ...s.bookmarks,
          ],
        }));
      },
      removeBookmark: (id) =>
        set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.id !== id) })),
      saveSession: (title, symbol, tab) => {
        set((s) => ({
          savedSessions: [
            {
              id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title,
              symbol: symbol ? symbol.trim().toUpperCase() : null,
              tab,
              savedAt: new Date().toISOString(),
            },
            ...s.savedSessions,
          ].slice(0, 25),
        }));
      },
    }),
    {
      name: "dsp.research.canvas.notebook",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
    },
  ),
);

export type CanvasSearchHit = {
  id: string;
  group: string;
  label: string;
  detail?: string;
  href: string;
};

export function searchResearchCanvas(args: {
  query: string;
  notebookEntries: NotebookEntry[];
  savedComparisonTitles?: Array<{
    title: string;
    symbols: string[];
    href: string;
  }>;
}): CanvasSearchHit[] {
  const q = args.query.trim().toLowerCase();
  if (!q) return [];
  const hits: CanvasSearchHit[] = [];

  for (const c of COMPANY_CATALOGUE) {
    if (
      c.ticker.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q)
    ) {
      hits.push({
        id: `co-${c.ticker}`,
        group: "Company",
        label: `${c.ticker} · ${c.name}`,
        detail: `${c.exchange} · ${c.sector}`,
        href: `/analysis?symbol=${encodeURIComponent(c.ticker)}`,
      });
    }
  }

  for (const tab of CANVAS_TABS) {
    if (
      tab.label.toLowerCase().includes(q) ||
      tab.description.toLowerCase().includes(q)
    ) {
      hits.push({
        id: `tab-${tab.id}`,
        group: "Tab",
        label: tab.label,
        detail: tab.description,
        href: `/research/canvas?tab=${tab.id}`,
      });
    }
  }

  for (const entry of args.notebookEntries) {
    if (
      entry.text.toLowerCase().includes(q) ||
      (entry.symbol ?? "").toLowerCase().includes(q)
    ) {
      hits.push({
        id: `nb-${entry.id}`,
        group: NOTEBOOK_KIND_LABELS[entry.kind],
        label: entry.text.slice(0, 80),
        detail: entry.symbol ?? undefined,
        href: entry.symbol
          ? `/research/canvas?symbol=${encodeURIComponent(entry.symbol)}&tab=notes`
          : "/research/canvas?tab=notes",
      });
    }
  }

  for (const cmp of args.savedComparisonTitles ?? []) {
    if (
      cmp.title.toLowerCase().includes(q) ||
      cmp.symbols.some((s) => s.toLowerCase().includes(q))
    ) {
      hits.push({
        id: `cmp-${cmp.href}`,
        group: "Comparison",
        label: cmp.title,
        detail: cmp.symbols.join(", "),
        href: cmp.href,
      });
    }
  }

  return hits.slice(0, 25);
}

export type CanvasTimelineEvent = {
  id: string;
  at: string;
  title: string;
  detail: string;
  href?: string;
};

export function composeResearchTimeline(args: {
  symbol: string | null;
  notebookEntries: NotebookEntry[];
  savedSessions?: SavedResearchSession[];
  comparisonEvents?: Array<{
    id: string;
    at: string;
    title: string;
    symbols: string[];
    href: string;
  }>;
}): CanvasTimelineEvent[] {
  const sym = args.symbol?.trim().toUpperCase() ?? null;
  const events: CanvasTimelineEvent[] = [];

  for (const e of args.notebookEntries) {
    if (sym && e.symbol && e.symbol !== sym) continue;
    events.push({
      id: `tl-nb-${e.id}`,
      at: e.createdAt,
      title: `${NOTEBOOK_KIND_LABELS[e.kind]}${e.symbol ? ` · ${e.symbol}` : ""}`,
      detail: e.text,
      href: e.symbol
        ? `/research/canvas?symbol=${encodeURIComponent(e.symbol)}&tab=notes`
        : "/research/canvas?tab=notes",
    });
  }

  for (const s of args.savedSessions ?? []) {
    if (sym && s.symbol && s.symbol !== sym) continue;
    events.push({
      id: `tl-sess-${s.id}`,
      at: s.savedAt,
      title: s.title,
      detail: `Saved canvas tab: ${s.tab}`,
      href: s.symbol
        ? `/research/canvas?symbol=${encodeURIComponent(s.symbol)}&tab=${s.tab}`
        : `/research/canvas?tab=${s.tab}`,
    });
  }

  for (const c of args.comparisonEvents ?? []) {
    if (sym && !c.symbols.some((s) => s.toUpperCase() === sym)) continue;
    events.push({
      id: `tl-cmp-${c.id}`,
      at: c.at,
      title: c.title,
      detail: c.symbols.join(", "),
      href: c.href,
    });
  }

  if (events.length === 0) {
    events.push({
      id: "tl-empty",
      at: new Date(0).toISOString(),
      title: "Session timeline",
      detail: "Data unavailable. Add notebook entries or save a session.",
    });
  }

  return events.sort((a, b) => b.at.localeCompare(a.at));
}

export type CanvasExportPackage = {
  exportedAt: string;
  symbol: string | null;
  activeTab: CanvasTabId;
  entries: NotebookEntry[];
  savedSessions: SavedResearchSession[];
  timeline: CanvasTimelineEvent[];
};

export function buildCanvasExportPackage(args: {
  symbol: string | null;
  activeTab?: CanvasTabId;
  tab?: CanvasTabId;
  entries?: NotebookEntry[];
  notebook?: NotebookEntry[];
  savedSessions?: SavedResearchSession[];
  timeline: CanvasTimelineEvent[];
}): CanvasExportPackage {
  return {
    exportedAt: new Date().toISOString(),
    symbol: args.symbol,
    activeTab: args.activeTab ?? args.tab ?? "overview",
    entries: args.entries ?? args.notebook ?? [],
    savedSessions: args.savedSessions ?? [],
    timeline: args.timeline,
  };
}

export function canvasPackageToJson(pkg: CanvasExportPackage): string {
  return JSON.stringify(pkg, null, 2);
}

export function canvasPackageToHtml(pkg: CanvasExportPackage): string {
  const entryRows = pkg.entries
    .map(
      (e) =>
        `<li><strong>[${escapeHtml(NOTEBOOK_KIND_LABELS[e.kind])}]</strong> ${escapeHtml(e.symbol ?? "Global")} — ${escapeHtml(e.text)}</li>`,
    )
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/>${EXPORT_HTML_CSP_META}<title>Research Canvas Export</title></head><body><h1>Research Canvas (${escapeHtml(pkg.symbol ?? "All symbols")})</h1><p>Exported: ${escapeHtml(pkg.exportedAt)}</p><ul>${entryRows || "<li>Data unavailable.</li>"}</ul></body></html>`;
}

export function downloadText(
  filename: string,
  content: string,
  mime: string,
): void {
  if (typeof window === "undefined") return;
  const safeMime =
    /^text\/html\b|^image\/svg\+xml\b|^application\/xhtml\+xml\b/i.test(
      mime.trim(),
    )
      ? "text/plain;charset=utf-8"
      : mime;
  const blob = new Blob([content], { type: safeMime });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = safeDownloadFilename(filename, "dsp-canvas-export.txt");
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type ResearchQuickAction = {
  id: string;
  label: string;
  keywords: string;
  href: string;
  permission?: string;
};

const RESEARCH_QUICK_ACTIONS: ResearchQuickAction[] = [
  {
    id: "qa-research-canvas",
    label: "Open Research Canvas",
    keywords: "canvas notebook thesis research os",
    href: "/research/canvas",
  },
  {
    id: "qa-research-intelligence",
    label: "Open Research Intelligence",
    keywords: "calibration accuracy snapshots coverage",
    href: "/research/intelligence",
  },
  {
    id: "qa-institutional-research",
    label: "Open Institutional Research Dashboard",
    keywords: "rs-001 rs-010 institutional reports",
    href: "/research/institutional",
  },
  {
    id: "qa-company-analysis",
    label: "Start Company Analysis",
    keywords: "analyse company valuation moat",
    href: "/analysis",
  },
];

export function filterResearchQuickActions(
  permissions: readonly string[] = [],
  _roles: readonly string[] = [],
): ResearchQuickAction[] {
  const permSet = new Set(permissions);
  return RESEARCH_QUICK_ACTIONS.filter(
    (action) => !action.permission || permSet.has(action.permission),
  );
}
