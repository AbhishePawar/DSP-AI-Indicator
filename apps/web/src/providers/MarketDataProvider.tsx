"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_MARKET_CONFIG,
  fetchMarketQuote,
  fetchMarketQuotes,
  readCachedQuote,
  type MarketDataConfig,
  type MarketDataStatus,
  type MarketQuote,
} from "@/lib/market";

type MarketDataContextValue = {
  config: MarketDataConfig;
};

const MarketDataContext = createContext<MarketDataContextValue>({
  config: DEFAULT_MARKET_CONFIG,
});

export function MarketDataProvider({
  children,
  config,
}: {
  children: ReactNode;
  config?: Partial<MarketDataConfig>;
}) {
  const merged = useMemo<MarketDataConfig>(
    () => ({
      cacheTtlMs: config?.cacheTtlMs ?? DEFAULT_MARKET_CONFIG.cacheTtlMs,
      autoRefreshMs:
        config?.autoRefreshMs ?? DEFAULT_MARKET_CONFIG.autoRefreshMs,
    }),
    [config?.autoRefreshMs, config?.cacheTtlMs],
  );

  return (
    <MarketDataContext.Provider value={{ config: merged }}>
      {children}
    </MarketDataContext.Provider>
  );
}

export function useMarketQuote(ticker: string): {
  quote: MarketQuote | null;
  status: MarketDataStatus;
  refresh: () => Promise<void>;
  isRefreshing: boolean;
} {
  const { config } = useContext(MarketDataContext);
  const normalized = ticker.trim().toUpperCase();
  const [quote, setQuote] = useState<MarketQuote | null>(() => {
    if (!normalized) return null;
    return readCachedQuote(normalized, config.cacheTtlMs)?.quote ?? null;
  });
  const [status, setStatus] = useState<MarketDataStatus>(() => {
    if (!normalized) return "idle";
    const cached = readCachedQuote(normalized, config.cacheTtlMs);
    if (!cached) return "idle";
    return cached.stale ? "stale" : "success";
  });
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    if (!normalized) return;
    setIsRefreshing(true);
    setStatus((prev) => (prev === "idle" ? "loading" : prev));
    try {
      const next = await fetchMarketQuote(normalized);
      setQuote(next);
      setStatus("success");
    } catch {
      const cached = readCachedQuote(normalized, config.cacheTtlMs);
      if (cached) {
        setQuote(cached.quote);
        setStatus(cached.stale ? "stale" : "success");
      } else {
        setStatus("error");
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [config.cacheTtlMs, normalized]);

  useEffect(() => {
    if (!normalized) {
      setQuote(null);
      setStatus("idle");
      return;
    }
    const cached = readCachedQuote(normalized, config.cacheTtlMs);
    if (cached && !cached.stale) {
      setQuote(cached.quote);
      setStatus("success");
      return;
    }
    if (cached) {
      setQuote(cached.quote);
      setStatus("stale");
    }
    void refresh();
  }, [config.cacheTtlMs, normalized, refresh]);

  return { quote, status, refresh, isRefreshing };
}

export function useMarketQuotes(tickers: string[]): {
  quotes: Record<string, MarketQuote | null>;
  status: MarketDataStatus;
  refresh: () => Promise<void>;
  isRefreshing: boolean;
  lastUpdated: string | null;
} {
  const { config } = useContext(MarketDataContext);
  const key = useMemo(
    () =>
      [...new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))]
        .sort()
        .join(","),
    [tickers],
  );
  const normalizedTickers = useMemo(
    () => (key ? key.split(",") : []),
    [key],
  );

  const [quotes, setQuotes] = useState<Record<string, MarketQuote | null>>({});
  const [status, setStatus] = useState<MarketDataStatus>("idle");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (normalizedTickers.length === 0) {
      setQuotes({});
      setStatus("idle");
      return;
    }
    setIsRefreshing(true);
    setStatus((prev) => (prev === "idle" ? "loading" : prev));
    try {
      const fetched = await fetchMarketQuotes(normalizedTickers);
      if (!mountedRef.current) return;
      const next: Record<string, MarketQuote | null> = {};
      let latest: string | null = null;
      let anySuccess = false;
      for (const sym of normalizedTickers) {
        const q =
          fetched[sym] ??
          readCachedQuote(sym, config.cacheTtlMs)?.quote ??
          null;
        next[sym] = q;
        if (q) {
          anySuccess = true;
          if (!latest || q.lastUpdated > latest) {
            latest = q.lastUpdated;
          }
        }
      }
      setQuotes(next);
      if (latest) setLastUpdated(latest);
      setStatus(anySuccess ? "success" : "error");
    } catch {
      if (!mountedRef.current) return;
      setStatus("error");
    } finally {
      if (mountedRef.current) setIsRefreshing(false);
    }
  }, [config.cacheTtlMs, normalizedTickers]);

  useEffect(() => {
    if (normalizedTickers.length === 0) {
      setQuotes({});
      setStatus("idle");
      setLastUpdated(null);
      return;
    }
    const seedFromCache: Record<string, MarketQuote | null> = {};
    let hasStaleOrMissing = false;
    let latest: string | null = null;
    for (const sym of normalizedTickers) {
      const cached = readCachedQuote(sym, config.cacheTtlMs);
      seedFromCache[sym] = cached?.quote ?? null;
      if (!cached || cached.stale) hasStaleOrMissing = true;
      if (cached?.quote && (!latest || cached.quote.lastUpdated > latest)) {
        latest = cached.quote.lastUpdated;
      }
    }
    setQuotes(seedFromCache);
    if (latest) setLastUpdated(latest);
    if (hasStaleOrMissing) {
      void refresh();
    } else {
      setStatus("success");
    }
  }, [config.cacheTtlMs, normalizedTickers, refresh]);

  return { quotes, status, refresh, isRefreshing, lastUpdated };
}
