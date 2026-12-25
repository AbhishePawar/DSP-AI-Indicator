"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export type SettingsSectionId =
  | "profile"
  | "appearance"
  | "dashboard"
  | "workspace"
  | "notifications"
  | "security"
  | "accessibility"
  | "about";

export type SettingsSectionMeta = {
  id: SettingsSectionId;
  label: string;
  shortcut: string;
};

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  { id: "profile", label: "Profile", shortcut: "1" },
  { id: "appearance", label: "Appearance", shortcut: "2" },
  { id: "dashboard", label: "Dashboard", shortcut: "3" },
  { id: "workspace", label: "Workspace", shortcut: "4" },
  { id: "notifications", label: "Notifications", shortcut: "5" },
  { id: "security", label: "Security", shortcut: "6" },
  { id: "accessibility", label: "Accessibility", shortcut: "7" },
  { id: "about", label: "About", shortcut: "8" },
];

export const LANDING_PAGE_OPTIONS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/analysis", label: "Company Analysis" },
  { href: "/research", label: "Research Workspace" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/companies", label: "Companies" },
] as const;

export function isSettingsSectionId(
  value: string | null | undefined,
): value is SettingsSectionId {
  return SETTINGS_SECTIONS.some((section) => section.id === value);
}

export type DensityPreference = "comfortable" | "compact";
export type FontSizePreference = "sm" | "md" | "lg";
export type MotionPreference = "system" | "full" | "reduce";
export type ContrastPreference = "system" | "more";

export type SettingsNote = {
  id: string;
  text: string;
  at: string;
};

export function applyAppearanceToDocument(opts: {
  density: DensityPreference;
  fontSize: FontSizePreference;
  motionPreference: MotionPreference;
  contrastPreference: ContrastPreference;
  focusVisible: boolean;
}): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.density = opts.density;
  root.dataset.fontSize = opts.fontSize;
  root.dataset.motion = opts.motionPreference;
  root.dataset.contrast = opts.contrastPreference;
  root.dataset.focusVisible = opts.focusVisible ? "on" : "off";
}

type SettingsPrefsState = {
  activeSection: SettingsSectionId;
  leftOpen: boolean;
  rightOpen: boolean;
  density: DensityPreference;
  fontSize: FontSizePreference;
  motionPreference: MotionPreference;
  contrastPreference: ContrastPreference;
  focusVisible: boolean;
  defaultWorkspace: string;
  recentItemsLimit: number;
  searchHistoryEnabled: boolean;
  toastEnabled: boolean;
  toastDurationMs: number;
  soundEnabled: boolean;
  notes: SettingsNote[];
  setActiveSection: (id: SettingsSectionId) => void;
  setLeftOpen: (open: boolean) => void;
  setRightOpen: (open: boolean) => void;
  toggleLeft: () => void;
  toggleRight: () => void;
  setDensity: (density: DensityPreference) => void;
  setFontSize: (fontSize: FontSizePreference) => void;
  setMotionPreference: (motion: MotionPreference) => void;
  setContrastPreference: (contrast: ContrastPreference) => void;
  setFocusVisible: (focusVisible: boolean) => void;
  resetAppearance: () => void;
  setDefaultWorkspace: (path: string) => void;
  setRecentItemsLimit: (limit: number) => void;
  setSearchHistoryEnabled: (enabled: boolean) => void;
  setToastEnabled: (enabled: boolean) => void;
  setToastDurationMs: (ms: number) => void;
  setSoundEnabled: (enabled: boolean) => void;
  addNote: (text: string) => void;
  removeNote: (id: string) => void;
};

const noopStorage: Storage = {
  length: 0,
  clear: () => {},
  getItem: () => null,
  key: () => null,
  removeItem: () => {},
  setItem: () => {},
};

export const useSettingsPrefsStore = create<SettingsPrefsState>()(
  persist(
    (set) => ({
      activeSection: "profile",
      leftOpen: true,
      rightOpen: true,
      density: "comfortable",
      fontSize: "md",
      motionPreference: "system",
      contrastPreference: "system",
      focusVisible: true,
      defaultWorkspace: "/dashboard",
      recentItemsLimit: 10,
      searchHistoryEnabled: true,
      toastEnabled: true,
      toastDurationMs: 4500,
      soundEnabled: false,
      notes: [],
      setActiveSection: (activeSection) => set({ activeSection }),
      setLeftOpen: (leftOpen) => set({ leftOpen }),
      setRightOpen: (rightOpen) => set({ rightOpen }),
      toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
      toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
      setDensity: (density) => set({ density }),
      setFontSize: (fontSize) => set({ fontSize }),
      setMotionPreference: (motionPreference) => set({ motionPreference }),
      setContrastPreference: (contrastPreference) => set({ contrastPreference }),
      setFocusVisible: (focusVisible) => set({ focusVisible }),
      resetAppearance: () =>
        set({
          density: "comfortable",
          fontSize: "md",
          motionPreference: "system",
          contrastPreference: "system",
          focusVisible: true,
        }),
      setDefaultWorkspace: (defaultWorkspace) => set({ defaultWorkspace }),
      setRecentItemsLimit: (recentItemsLimit) => set({ recentItemsLimit }),
      setSearchHistoryEnabled: (searchHistoryEnabled) =>
        set({ searchHistoryEnabled }),
      setToastEnabled: (toastEnabled) => set({ toastEnabled }),
      setToastDurationMs: (toastDurationMs) => set({ toastDurationMs }),
      setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
      addNote: (text) =>
        set((state) => {
          const clean = text.trim();
          if (!clean) return state;
          const note: SettingsNote = {
            id: `sn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            text: clean,
            at: new Date().toISOString(),
          };
          return { notes: [note, ...state.notes].slice(0, 20) };
        }),
      removeNote: (id) =>
        set((state) => ({
          notes: state.notes.filter((n) => n.id !== id),
        })),
    }),
    {
      name: "dsp.settings.prefs.v1",
      skipHydration: true,
      storage: createJSONStorage(() =>
        typeof window !== "undefined" ? window.localStorage : noopStorage,
      ),
    },
  ),
);
