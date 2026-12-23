"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { ResearchMode } from "@/lib/analysis/intents";

export interface StoredCitationLink {
  title: string;
  url: string;
}

export interface StoredResearchMessage {
  id: string;
  role: "user" | "model";
  content: string;
  modelLabel?: string;
  usedSearch?: boolean;
  fileName?: string;
  citations?: StoredCitationLink[];
}

export interface StoredResearchConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned?: boolean;
  mode: ResearchMode;
  symbol?: string | null;
  messages: StoredResearchMessage[];
}

export type DateGroupKey =
  | "pinned"
  | "today"
  | "yesterday"
  | "previous7Days"
  | "older";

export interface ConversationDateGroup<T> {
  key: DateGroupKey;
  label: string;
  items: T[];
}

const MAX_CONVERSATIONS = 40;

/**
 * Pure date-grouping helper shared by the global collapsible workspace sidebar
 * and Copilot ConversationHistory.
 */
export function groupConversationsByDate<
  T extends { id: string; updatedAt: string; pinned?: boolean },
>(items: readonly T[], nowInput?: Date): ConversationDateGroup<T>[] {
  const now = nowInput ?? new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const msPerDay = 24 * 60 * 60 * 1000;
  const startOfYesterday = startOfToday - msPerDay;
  const startOfLast7Days = startOfToday - 7 * msPerDay;

  const sorted = [...items].sort((a, b) => {
    const tA = Date.parse(a.updatedAt) || 0;
    const tB = Date.parse(b.updatedAt) || 0;
    return tB - tA;
  });

  const buckets: Record<DateGroupKey, T[]> = {
    pinned: [],
    today: [],
    yesterday: [],
    previous7Days: [],
    older: [],
  };

  for (const item of sorted) {
    if (item.pinned) {
      buckets.pinned.push(item);
      continue;
    }
    const ts = Date.parse(item.updatedAt);
    if (!Number.isFinite(ts) || ts >= startOfToday) {
      buckets.today.push(item);
    } else if (ts >= startOfYesterday) {
      buckets.yesterday.push(item);
    } else if (ts >= startOfLast7Days) {
      buckets.previous7Days.push(item);
    } else {
      buckets.older.push(item);
    }
  }

  const orderedDefs: { key: DateGroupKey; label: string }[] = [
    { key: "pinned", label: "Pinned" },
    { key: "today", label: "Today" },
    { key: "yesterday", label: "Yesterday" },
    { key: "previous7Days", label: "Previous 7 Days" },
    { key: "older", label: "Older" },
  ];

  return orderedDefs
    .filter((def) => buckets[def.key].length > 0)
    .map((def) => ({
      key: def.key,
      label: def.label,
      items: buckets[def.key],
    }));
}

export function deriveConversationTitle(firstPrompt: string): string {
  const cleaned = firstPrompt.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New DSP research";
  return cleaned.length > 64 ? `${cleaned.slice(0, 61)}…` : cleaned;
}

interface ResearchConversationState {
  conversations: StoredResearchConversation[];
  upsertConversation: (entry: StoredResearchConversation) => void;
  togglePinConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => void;
  deleteConversation: (id: string) => void;
  clearConversations: () => void;
}

export const useResearchConversationStore = create<ResearchConversationState>()(
  persist(
    (set) => ({
      conversations: [],
      upsertConversation: (entry) =>
        set((state) => {
          const existing = state.conversations.find((c) => c.id === entry.id);
          const merged: StoredResearchConversation = existing
            ? {
                ...existing,
                ...entry,
                pinned: entry.pinned ?? existing.pinned ?? false,
                // Keep user's custom title once renamed unless existing was default
                title:
                  existing.title && existing.title !== "New DSP research"
                    ? existing.title
                    : entry.title,
              }
            : entry;
          const rest = state.conversations.filter((c) => c.id !== entry.id);
          return {
            conversations: [merged, ...rest].slice(0, MAX_CONVERSATIONS),
          };
        }),
      togglePinConversation: (id) =>
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.id === id ? { ...c, pinned: !c.pinned } : c,
          ),
        })),
      renameConversation: (id, title) =>
        set((state) => {
          const cleaned = title.trim();
          if (!cleaned) return state;
          return {
            conversations: state.conversations.map((c) =>
              c.id === id
                ? { ...c, title: cleaned.slice(0, 120) }
                : c,
            ),
          };
        }),
      deleteConversation: (id) =>
        set((state) => ({
          conversations: state.conversations.filter((c) => c.id !== id),
        })),
      clearConversations: () => set({ conversations: [] }),
    }),
    {
      name: "dsp.research.conversations.v1",
      partialize: (state) => ({ conversations: state.conversations }),
    },
  ),
);
