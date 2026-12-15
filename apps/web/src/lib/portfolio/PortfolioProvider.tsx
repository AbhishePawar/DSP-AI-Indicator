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

import { usePersistence } from "@/providers/PersistenceProvider";
import { buildPortfolioView, getDemoPortfolio, getEmptyPortfolio } from "./data";
import type {
  AddHoldingInput,
  PortfolioActivity,
  PortfolioHolding,
  PortfolioView,
} from "./model";

type PortfolioContextValue = {
  view: PortfolioView;
  holdings: PortfolioHolding[];
  activities: PortfolioActivity[];
  isEmpty: boolean;
  addHolding: (input: AddHoldingInput) => void;
  removeHolding: (ticker: string) => void;
  clearPortfolio: () => void;
  clearHoldings: () => void;
  loadDemo: () => void;
  hasTicker: (ticker: string) => boolean;
  recordResearchOpened: (ticker: string) => void;
};

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export function PortfolioProvider({ children }: { children: ReactNode }) {
  const { bundle, loadPersistedPortfolio, persistPortfolio } = usePersistence();
  const [view, setView] = useState<PortfolioView>(() => getEmptyPortfolio());

  useEffect(() => {
    const restored = loadPersistedPortfolio();
    if (restored) {
      setView(restored);
    }
  }, [bundle?.portfolio, loadPersistedPortfolio]);

  const commit = useCallback(
    (next: PortfolioView) => {
      setView(next);
      persistPortfolio(next);
    },
    [persistPortfolio],
  );

  const addHolding = useCallback(
    (input: AddHoldingInput) => {
      const normalizedTicker = input.ticker.trim().toUpperCase();
      if (!normalizedTicker) return;

      setView((prev) => {
        if (
          prev.holdings.some(
            (h) => h.ticker.toUpperCase() === normalizedTicker,
          )
        ) {
          return prev;
        }
        const now = new Date().toISOString();
        const nextHoldings: PortfolioHolding[] = [
          ...prev.holdings,
          {
            id: `holding-${normalizedTicker.toLowerCase()}`,
            company: input.company || normalizedTicker,
            ticker: normalizedTicker,
            sector: input.sector || "Unspecified",
            allocationPercent: 0,
            recommendation: input.recommendation || "Hold",
            researchAvailable: input.researchAvailable ?? true,
            addedAt: now,
          },
        ].map((h, _, arr) => ({
          ...h,
          allocationPercent: Number((100 / arr.length).toFixed(2)),
        }));
        const nextActivities: PortfolioActivity[] = [
          {
            id: `add-${normalizedTicker}-${Date.now()}`,
            label: `Added ${normalizedTicker} (${input.company || normalizedTicker})`,
            timestamp: now,
          },
          ...prev.activities,
        ];
        const next = buildPortfolioView(nextHoldings, nextActivities);
        persistPortfolio(next);
        return next;
      });
    },
    [persistPortfolio],
  );

  const removeHolding = useCallback(
    (ticker: string) => {
      const normalizedTicker = ticker.trim().toUpperCase();
      setView((prev) => {
        const remaining = prev.holdings
          .filter((h) => h.ticker.toUpperCase() !== normalizedTicker)
          .map((h, _, arr) => ({
            ...h,
            allocationPercent:
              arr.length > 0 ? Number((100 / arr.length).toFixed(2)) : 0,
          }));
        const now = new Date().toISOString();
        const nextActivities: PortfolioActivity[] = [
          {
            id: `remove-${normalizedTicker}-${Date.now()}`,
            label: `Removed ${normalizedTicker}`,
            timestamp: now,
          },
          ...prev.activities,
        ];
        const next = buildPortfolioView(remaining, nextActivities);
        persistPortfolio(next);
        return next;
      });
    },
    [persistPortfolio],
  );

  const clearPortfolio = useCallback(() => {
    commit(getEmptyPortfolio());
  }, [commit]);

  const loadDemo = useCallback(() => {
    commit(getDemoPortfolio());
  }, [commit]);

  const hasTicker = useCallback(
    (ticker: string) => {
      const sym = ticker.trim().toUpperCase();
      return view.holdings.some((h) => h.ticker.toUpperCase() === sym);
    },
    [view.holdings],
  );

  const recordResearchOpened = useCallback(
    (ticker: string) => {
      const sym = ticker.trim().toUpperCase();
      if (!sym) return;
      setView((prev) => {
        const nextHoldings = prev.holdings.map((h) =>
          h.ticker.toUpperCase() === sym
            ? { ...h, researchAvailable: true }
            : h,
        );
        const nextActivities: PortfolioActivity[] = [
          {
            id: `research-${sym}-${Date.now()}`,
            label: `Opened research for ${sym}`,
            timestamp: new Date().toISOString(),
          },
          ...prev.activities,
        ];
        const next = buildPortfolioView(nextHoldings, nextActivities);
        persistPortfolio(next);
        return next;
      });
    },
    [persistPortfolio],
  );

  const value = useMemo<PortfolioContextValue>(
    () => ({
      view,
      holdings: view.holdings,
      activities: view.activities,
      isEmpty: view.holdings.length === 0,
      addHolding,
      removeHolding,
      clearPortfolio,
      clearHoldings: clearPortfolio,
      loadDemo,
      hasTicker,
      recordResearchOpened,
    }),
    [
      addHolding,
      clearPortfolio,
      hasTicker,
      loadDemo,
      recordResearchOpened,
      removeHolding,
      view,
    ],
  );

  return (
    <PortfolioContext.Provider value={value}>
      {children}
    </PortfolioContext.Provider>
  );
}

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) {
    throw new Error("usePortfolio must be used inside PortfolioProvider");
  }
  return ctx;
}
