"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type ShellPageEntry = {
  path: string;
  title: string;
  visitedAt?: string;
};

type UiStoreState = {
  sidebarCollapsed: boolean;
  mobileDrawerOpen: boolean;
  commandPaletteOpen: boolean;
  recentPages: ShellPageEntry[];
  favouritePages: ShellPageEntry[];
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setMobileDrawerOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  recordRecentPage: (path: string, title: string) => void;
  toggleFavourite: (path: string, title: string) => void;
};

const noopStorage: Storage = {
  length: 0,
  clear: () => {},
  getItem: () => null,
  key: () => null,
  removeItem: () => {},
  setItem: () => {},
};

export const useUiStore = create<UiStoreState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      mobileDrawerOpen: false,
      commandPaletteOpen: false,
      recentPages: [],
      favouritePages: [],
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebarCollapsed: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setMobileDrawerOpen: (mobileDrawerOpen) => set({ mobileDrawerOpen }),
      setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
      recordRecentPage: (path, title) =>
        set((state) => {
          const cleanPath = path.trim();
          if (!cleanPath) return state;
          const nextEntry: ShellPageEntry = {
            path: cleanPath,
            title: title.trim() || cleanPath,
            visitedAt: new Date().toISOString(),
          };
          const filtered = state.recentPages.filter((p) => p.path !== cleanPath);
          return { recentPages: [nextEntry, ...filtered].slice(0, 10) };
        }),
      toggleFavourite: (path, title) =>
        set((state) => {
          const cleanPath = path.trim();
          if (!cleanPath) return state;
          const exists = state.favouritePages.some((p) => p.path === cleanPath);
          if (exists) {
            return {
              favouritePages: state.favouritePages.filter(
                (p) => p.path !== cleanPath,
              ),
            };
          }
          return {
            favouritePages: [
              { path: cleanPath, title: title.trim() || cleanPath },
              ...state.favouritePages,
            ].slice(0, 12),
          };
        }),
    }),
    {
      name: "dsp.shell.ui.v1",
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
      partialize: (state) => ({
        sidebarCollapsed: state.sidebarCollapsed,
        recentPages: state.recentPages,
        favouritePages: state.favouritePages,
      }),
    },
  ),
);
