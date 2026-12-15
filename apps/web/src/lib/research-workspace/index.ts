import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  downloadText,
  isPreviewFixtureResearchView,
  researchViewToCsv,
  researchViewToHtml,
  researchViewToJson,
} from "@/lib/company-analysis/exportView";

export type ResearchSectionId =
  | "library"
  | "viewer"
  | "ratings"
  | "valuationTransparency"
  | "ai"
  | "buffett"
  | "diff"
  | "archive"
  | "compliance"
  | "export";

export type ResearchSectionMeta = {
  id: ResearchSectionId;
  label: string;
  shortcut: string;
};

export const RESEARCH_SECTIONS: ResearchSectionMeta[] = [
  { id: "library", label: "Library", shortcut: "1" },
  { id: "viewer", label: "Viewer", shortcut: "2" },
  { id: "ratings", label: "Ratings", shortcut: "3" },
  { id: "valuationTransparency", label: "Valuation", shortcut: "4" },
  { id: "ai", label: "AI Committee", shortcut: "5" },
  { id: "buffett", label: "Buffett Indicator", shortcut: "6" },
  { id: "diff", label: "Diff", shortcut: "7" },
  { id: "archive", label: "Archive", shortcut: "8" },
  { id: "compliance", label: "Compliance", shortcut: "9" },
  { id: "export", label: "Export", shortcut: "0" },
];

const SECTION_SET = new Set<string>(RESEARCH_SECTIONS.map((s) => s.id));

export function isResearchSectionId(
  value: string | null | undefined,
): value is ResearchSectionId {
  return typeof value === "string" && SECTION_SET.has(value);
}

export type ResearchNote = {
  id: string;
  ticker: string;
  text: string;
  at: string;
};

export type ResearchTag = {
  id: string;
  ticker: string;
  label: string;
  at: string;
};

export type FavouriteTicker = {
  ticker: string;
  company?: string;
  addedAt: string;
};

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

type ResearchWorkspacePrefsState = {
  activeSection: ResearchSectionId;
  setActiveSection: (id: ResearchSectionId) => void;
  leftOpen: boolean;
  rightOpen: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  selectedTicker: string | null;
  setSelectedTicker: (ticker: string | null) => void;
  favourites: FavouriteTicker[];
  pinnedTickers: string[];
  toggleFavourite: (ticker: string, company?: string) => void;
  togglePinned: (ticker: string) => void;
  isFavourite: (ticker: string) => boolean;
  isPinned: (ticker: string) => boolean;
  notes: ResearchNote[];
  tags: ResearchTag[];
  addNote: (ticker: string, text: string) => void;
  removeNote: (id: string) => void;
  addTag: (ticker: string, label: string) => void;
  removeTag: (id: string) => void;
};

export const useResearchWorkspacePrefsStore =
  create<ResearchWorkspacePrefsState>()(
    persist(
      (set, get) => ({
        activeSection: "library",
        setActiveSection: (activeSection) => set({ activeSection }),
        leftOpen: true,
        rightOpen: true,
        toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
        toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
        setLeftOpen: (leftOpen) => set({ leftOpen }),
        setRightOpen: (rightOpen) => set({ rightOpen }),
        selectedTicker: null,
        setSelectedTicker: (raw) =>
          set({
            selectedTicker: raw ? raw.trim().toUpperCase() || null : null,
          }),
        favourites: [],
        pinnedTickers: [],
        toggleFavourite: (raw, company) => {
          const ticker = raw.trim().toUpperCase();
          if (!ticker) return;
          set((s) => {
            const exists = s.favourites.some((f) => f.ticker === ticker);
            return {
              favourites: exists
                ? s.favourites.filter((f) => f.ticker !== ticker)
                : [
                    ...s.favourites,
                    { ticker, company, addedAt: new Date().toISOString() },
                  ],
            };
          });
        },
        togglePinned: (raw) => {
          const ticker = raw.trim().toUpperCase();
          if (!ticker) return;
          set((s) => {
            const exists = s.pinnedTickers.includes(ticker);
            return {
              pinnedTickers: exists
                ? s.pinnedTickers.filter((t) => t !== ticker)
                : [...s.pinnedTickers, ticker],
            };
          });
        },
        isFavourite: (raw) => {
          const ticker = raw.trim().toUpperCase();
          return get().favourites.some((f) => f.ticker === ticker);
        },
        isPinned: (raw) => {
          const ticker = raw.trim().toUpperCase();
          return get().pinnedTickers.includes(ticker);
        },
        notes: [],
        tags: [],
        addNote: (rawTicker, rawText) => {
          const ticker = rawTicker.trim().toUpperCase();
          const text = rawText.trim();
          if (!ticker || !text) return;
          set((s) => ({
            notes: [
              {
                id: `rnote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                ticker,
                text,
                at: new Date().toISOString(),
              },
              ...s.notes,
            ],
          }));
        },
        removeNote: (id) =>
          set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
        addTag: (rawTicker, rawLabel) => {
          const ticker = rawTicker.trim().toUpperCase();
          const label = rawLabel.trim();
          if (!ticker || !label) return;
          set((s) => ({
            tags: [
              {
                id: `rtag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                ticker,
                label,
                at: new Date().toISOString(),
              },
              ...s.tags,
            ],
          }));
        },
        removeTag: (id) =>
          set((s) => ({ tags: s.tags.filter((t) => t.id !== id) })),
      }),
      {
        name: "dsp.research.workspace.prefs",
        storage: createJSONStorage(() =>
          typeof window !== "undefined" ? window.localStorage : noopStorage,
        ),
      },
    ),
  );

export {
  downloadText,
  isPreviewFixtureResearchView,
  researchViewToCsv,
  researchViewToHtml,
  researchViewToJson,
};
export * from "./library";
export * from "./templates";
