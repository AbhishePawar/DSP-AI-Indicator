"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "@/lib/auth/AuthProvider";
import type { CopilotConversation } from "@/lib/copilot/types";
import {
  DEFAULT_PREFERENCES,
  createEmptyUserData,
  createSavedAnalysisId,
  portfolioViewFromUserPortfolio,
  readUserData,
  sortSavedAnalyses,
  toSavedConversation,
  userPortfolioFromView,
  writeUserData,
  type SavedAnalysis,
  type SyncStatus,
  type UserDataBundle,
  type UserPreference,
} from "@/lib/persistence";
import type { PortfolioView } from "@/lib/portfolio/model";
import { saveResearchSession } from "@/lib/research/sessionStore";

type SaveAnalysisInput = Omit<SavedAnalysis, "id" | "savedAt"> & {
  id?: string;
  savedAt?: string;
};

type PersistenceContextValue = {
  bundle: UserDataBundle | null;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  preferences: UserPreference;
  savedAnalyses: SavedAnalysis[];
  updatePreferences: (patch: Partial<UserPreference>) => void;
  saveAnalysis: (input: SaveAnalysisInput) => SavedAnalysis | null;
  deleteSavedAnalysis: (id: string) => void;
  reopenSavedAnalysis: (id: string) => boolean;
  persistPortfolio: (view: PortfolioView) => void;
  loadPersistedPortfolio: () => PortfolioView | null;
  persistCopilotConversations: (conversations: CopilotConversation[]) => void;
  syncNow: () => Promise<void>;
};

const PersistenceContext = createContext<PersistenceContextValue | null>(null);

export function PersistenceProvider({ children }: { children: ReactNode }) {
  const { status, user, session } = useAuth();
  const subject =
    status === "authenticated"
      ? user?.subject || session?.subject || user?.username || null
      : null;

  const [bundle, setBundle] = useState<UserDataBundle | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  useEffect(() => {
    if (!subject) {
      setBundle(null);
      setSyncStatus("idle");
      setLastSyncedAt(null);
      setLastError(null);
      return;
    }
    setSyncStatus("loading");
    try {
      const existing = readUserData(subject) ?? createEmptyUserData(subject);
      setBundle(existing);
      setLastSyncedAt(existing.updatedAt);
      setSyncStatus("saved");
      setLastError(null);
    } catch (err) {
      setLastError(
        err instanceof Error ? err.message : "Unable to load persisted data.",
      );
      setSyncStatus("error");
    }
  }, [subject]);

  const commitBundle = useCallback(
    (updater: (current: UserDataBundle) => UserDataBundle): UserDataBundle | null => {
      if (!subject) return null;
      setSyncStatus("saving");
      try {
        const base = bundle ?? readUserData(subject) ?? createEmptyUserData(subject);
        const now = new Date().toISOString();
        const next: UserDataBundle = {
          ...updater(base),
          subject,
          updatedAt: now,
        };
        writeUserData(next);
        setBundle(next);
        setLastSyncedAt(now);
        setSyncStatus("saved");
        setLastError(null);
        return next;
      } catch (err) {
        setLastError(
          err instanceof Error ? err.message : "Unable to save user data.",
        );
        setSyncStatus("error");
        return null;
      }
    },
    [bundle, subject],
  );

  const updatePreferences = useCallback(
    (patch: Partial<UserPreference>) => {
      commitBundle((current) => ({
        ...current,
        preferences: {
          ...current.preferences,
          ...patch,
        },
      }));
    },
    [commitBundle],
  );

  const saveAnalysis = useCallback(
    (input: SaveAnalysisInput): SavedAnalysis | null => {
      const record: SavedAnalysis = {
        ...input,
        id: input.id ?? createSavedAnalysisId(),
        savedAt: input.savedAt ?? new Date().toISOString(),
      };
      const updated = commitBundle((current) => ({
        ...current,
        savedAnalyses: sortSavedAnalyses([
          record,
          ...current.savedAnalyses.filter((a) => a.id !== record.id),
        ]),
      }));
      return updated ? record : null;
    },
    [commitBundle],
  );

  const deleteSavedAnalysis = useCallback(
    (id: string) => {
      commitBundle((current) => ({
        ...current,
        savedAnalyses: current.savedAnalyses.filter((a) => a.id !== id),
      }));
    },
    [commitBundle],
  );

  const reopenSavedAnalysis = useCallback(
    (id: string): boolean => {
      const match = bundle?.savedAnalyses.find((a) => a.id === id);
      if (!match?.request || !match?.response) return false;
      saveResearchSession({
        ticker: match.ticker,
        exchange: match.exchange || null,
        company: match.company || null,
        analysedAt: match.analysedAt,
        request: match.request,
        response: match.response,
      });
      return true;
    },
    [bundle],
  );

  const persistPortfolio = useCallback(
    (view: PortfolioView) => {
      commitBundle((current) => ({
        ...current,
        portfolio: userPortfolioFromView(view, current.portfolio),
      }));
    },
    [commitBundle],
  );

  const loadPersistedPortfolio = useCallback((): PortfolioView | null => {
    if (!bundle?.portfolio) return null;
    return portfolioViewFromUserPortfolio(bundle.portfolio);
  }, [bundle]);

  const persistCopilotConversations = useCallback(
    (conversations: CopilotConversation[]) => {
      commitBundle((current) => ({
        ...current,
        copilotConversations: conversations.map(toSavedConversation),
      }));
    },
    [commitBundle],
  );

  const syncNow = useCallback(async () => {
    if (!subject) return;
    commitBundle((current) => current);
  }, [commitBundle, subject]);

  const preferences = bundle?.preferences ?? DEFAULT_PREFERENCES;
  const savedAnalyses = useMemo(
    () => (bundle ? sortSavedAnalyses(bundle.savedAnalyses) : []),
    [bundle],
  );

  const value = useMemo<PersistenceContextValue>(
    () => ({
      bundle,
      syncStatus,
      lastSyncedAt,
      lastError,
      preferences,
      savedAnalyses,
      updatePreferences,
      saveAnalysis,
      deleteSavedAnalysis,
      reopenSavedAnalysis,
      persistPortfolio,
      loadPersistedPortfolio,
      persistCopilotConversations,
      syncNow,
    }),
    [
      bundle,
      syncStatus,
      lastSyncedAt,
      lastError,
      preferences,
      savedAnalyses,
      updatePreferences,
      saveAnalysis,
      deleteSavedAnalysis,
      reopenSavedAnalysis,
      persistPortfolio,
      loadPersistedPortfolio,
      persistCopilotConversations,
      syncNow,
    ],
  );

  return (
    <PersistenceContext.Provider value={value}>
      {children}
    </PersistenceContext.Provider>
  );
}

export function usePersistence(): PersistenceContextValue {
  const ctx = useContext(PersistenceContext);
  if (!ctx) {
    return {
      bundle: null,
      syncStatus: "idle",
      lastSyncedAt: null,
      lastError: null,
      preferences: DEFAULT_PREFERENCES,
      savedAnalyses: [],
      updatePreferences: () => {},
      saveAnalysis: () => null,
      deleteSavedAnalysis: () => {},
      reopenSavedAnalysis: () => false,
      persistPortfolio: () => {},
      loadPersistedPortfolio: () => null,
      persistCopilotConversations: () => {},
      syncNow: async () => {},
    };
  }
  return ctx;
}
