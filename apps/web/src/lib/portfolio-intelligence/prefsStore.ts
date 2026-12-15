import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { PortfolioSectionId } from "./sections";

export type NamedPortfolioMeta = {
  id: string;
  name: string;
  favourite: boolean;
  lastOpenedAt: string;
};

export type PortfolioNote = {
  id: string;
  portfolioId: string;
  text: string;
  at: string;
};

export type PortfolioTag = {
  id: string;
  portfolioId: string;
  label: string;
  at: string;
};

export type WatchlistEntry = {
  symbol: string;
  addedAt: string;
};

type PortfolioIntelPrefsState = {
  activeSection: PortfolioSectionId;
  setActiveSection: (id: PortfolioSectionId) => void;
  leftOpen: boolean;
  rightOpen: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  portfolios: NamedPortfolioMeta[];
  activePortfolioId: string;
  setActivePortfolioId: (id: string) => void;
  touchPortfolio: (id: string) => void;
  toggleFavourite: (id: string) => void;
  watchlist: WatchlistEntry[];
  addWatchlistSymbol: (symbol: string) => void;
  removeWatchlistSymbol: (symbol: string) => void;
  notes: PortfolioNote[];
  addNote: (portfolioId: string, text: string) => void;
  removeNote: (id: string) => void;
  tags: PortfolioTag[];
  addTag: (portfolioId: string, label: string) => void;
  removeTag: (id: string) => void;
};

const noopStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

export const usePortfolioIntelPrefsStore = create<PortfolioIntelPrefsState>()(
  persist(
    (set) => ({
      activeSection: "summary",
      setActiveSection: (activeSection) => set({ activeSection }),
      leftOpen: true,
      rightOpen: true,
      toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
      toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
      setLeftOpen: (leftOpen) => set({ leftOpen }),
      setRightOpen: (rightOpen) => set({ rightOpen }),
      portfolios: [
        {
          id: "primary",
          name: "Primary session portfolio",
          favourite: false,
          lastOpenedAt: new Date(0).toISOString(),
        },
      ],
      activePortfolioId: "primary",
      setActivePortfolioId: (activePortfolioId) => set({ activePortfolioId }),
      touchPortfolio: (id) =>
        set((s) => ({
          portfolios: s.portfolios.map((p) =>
            p.id === id ? { ...p, lastOpenedAt: new Date().toISOString() } : p,
          ),
        })),
      toggleFavourite: (id) =>
        set((s) => ({
          portfolios: s.portfolios.map((p) =>
            p.id === id ? { ...p, favourite: !p.favourite } : p,
          ),
        })),
      watchlist: [],
      addWatchlistSymbol: (raw) => {
        const symbol = raw.trim().toUpperCase();
        if (!symbol) return;
        set((s) => {
          if (s.watchlist.some((w) => w.symbol === symbol)) return s;
          return {
            watchlist: [
              ...s.watchlist,
              { symbol, addedAt: new Date().toISOString() },
            ],
          };
        });
      },
      removeWatchlistSymbol: (raw) => {
        const symbol = raw.trim().toUpperCase();
        set((s) => ({
          watchlist: s.watchlist.filter((w) => w.symbol !== symbol),
        }));
      },
      notes: [],
      addNote: (portfolioId, raw) => {
        const text = raw.trim();
        if (!text) return;
        set((s) => ({
          notes: [
            {
              id: `pnote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              portfolioId,
              text,
              at: new Date().toISOString(),
            },
            ...s.notes,
          ],
        }));
      },
      removeNote: (id) =>
        set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
      tags: [],
      addTag: (portfolioId, raw) => {
        const label = raw.trim();
        if (!label) return;
        set((s) => ({
          tags: [
            {
              id: `ptag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              portfolioId,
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
      name: "dsp.portfolio.intel.prefs",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
      partialize: (s) => ({
        portfolios: s.portfolios,
        activePortfolioId: s.activePortfolioId,
        watchlist: s.watchlist,
        notes: s.notes,
        tags: s.tags,
      }),
    },
  ),
);
