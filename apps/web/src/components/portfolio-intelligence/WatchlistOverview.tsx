"use client";

import {
  ArrowUpRight,
  BarChart2,
  Filter,
  Gauge,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Trophy,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { PortfolioIntelligenceWorkspace } from "@/components/portfolio-intelligence";
import { ConversationalWorkspaceShell } from "@/components/shell/ConversationalWorkspaceShell";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";

interface WatchlistItem {
  ticker: string;
  name: string;
  exchange: string;
  addedAt: string;
  thesis: string;
}

const WATCHLIST_STORAGE_KEY = "dsp.watchlist.v1";
const MAX_SLOTS = 10;

function loadStoredWatchlist(): WatchlistItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WATCHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WatchlistItem[]) : [];
  } catch {
    return [];
  }
}

function saveWatchlist(items: WatchlistItem[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore restricted storage mode.
  }
}

export function WatchlistOverview() {
  const [items, setItems] = useState<WatchlistItem[]>(() =>
    loadStoredWatchlist(),
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"active" | "intelligence">(
    "active",
  );

  const suggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const existing = new Set(items.map((item) => item.ticker));
    return COMPANY_CATALOGUE.filter(
      (entry) =>
        !existing.has(entry.ticker) &&
        (entry.ticker.toLowerCase().includes(q) ||
          entry.name.toLowerCase().includes(q)),
    ).slice(0, 6);
  }, [items, searchQuery]);

  function addCompany(ticker: string, name: string, exchange: string) {
    if (items.length >= MAX_SLOTS) return;
    if (items.some((item) => item.ticker === ticker)) return;
    const next: WatchlistItem[] = [
      {
        ticker,
        name,
        exchange,
        addedAt: new Date().toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        thesis: "Added for structured DSP quality & valuation monitoring.",
      },
      ...items,
    ];
    setItems(next);
    saveWatchlist(next);
    setSearchQuery("");
  }

  function removeCompany(ticker: string) {
    const next = items.filter((item) => item.ticker !== ticker);
    setItems(next);
    saveWatchlist(next);
  }

  const remainingSlots = Math.max(0, MAX_SLOTS - items.length);
  const capacityPct = Math.min(100, Math.round((items.length / MAX_SLOTS) * 100));

  return (
    <ConversationalWorkspaceShell activeNav="watchlist">
      <div className="mx-auto w-full max-w-[1040px] px-4 pb-16 pt-8 sm:px-8">
        {/* Top row matching Screenshot 4243 */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[30px] font-bold tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
              My watchlist
            </h1>
            <p className="mt-1 text-[14.5px] text-[#475569] dark:text-[#94a3b8]">
              Keep the reason. Track the outcome.
            </p>
          </div>

          <div className="relative w-full sm:w-[320px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[#526174] dark:text-[#94a3b8]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search a company to add..."
              aria-label="Search a company to add to watchlist"
              className="min-h-11 w-full rounded-xl border border-[#e2e8f0] bg-white pl-10 pr-4 text-sm text-[#0f172a] outline-none transition-colors placeholder:text-[#526174] focus:border-[#0f6b53] dark:border-[#1e2538] dark:bg-[#111520] dark:text-white dark:placeholder:text-[#94a3b8]"
            />

            {suggestions.length > 0 ? (
              <ul className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-lg dark:border-[#1e2538] dark:bg-[#111520]">
                {suggestions.map((company) => (
                  <li key={company.ticker}>
                    <button
                      type="button"
                      onClick={() =>
                        addCompany(
                          company.ticker,
                          company.name,
                          company.exchange,
                        )
                      }
                      className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition-colors hover:bg-[#f1f7f4] dark:hover:bg-[#181e2e]"
                    >
                      <span>
                        <span className="font-semibold text-[#0f172a] dark:text-white">
                          {company.name}
                        </span>
                        <span className="ml-2 font-mono text-xs text-[#526174] dark:text-[#94a3b8]">
                          {company.ticker}
                        </span>
                      </span>
                      <Plus
                        className="size-4 text-[#0f6b53] dark:text-[#34d399]"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        {/* 6 Crisp White KPI Cards matching Screenshot 4243 */}
        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-[#e5e7eb] bg-white p-5 dark:border-[#1e2538] dark:bg-[#111520]">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#cbd5e1]">
              <BarChart2 className="size-4 text-[#0f6b53] dark:text-[#34d399]" aria-hidden="true" />
              <span>Overall return</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-[#0f172a] dark:text-white">
              —
            </p>
            <p className="mt-2 text-xs text-[#526174] dark:text-[#94a3b8]">
              Awaiting first post-add market close
            </p>
          </div>

          <div className="rounded-2xl border border-[#e5e7eb] bg-white p-5 dark:border-[#1e2538] dark:bg-[#111520]">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#cbd5e1]">
              <Sparkles className="size-4 text-[#0f6b53] dark:text-[#34d399]" aria-hidden="true" />
              <span>Best screener return</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-[#0f172a] dark:text-white">
              —
            </p>
            <p className="mt-2 text-xs text-[#526174] dark:text-[#94a3b8]">
              Awaiting verified return series
            </p>
          </div>

          <div className="rounded-2xl border border-[#e5e7eb] bg-white p-5 dark:border-[#1e2538] dark:bg-[#111520]">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#cbd5e1]">
              <Gauge className="size-4 text-[#0f6b53] dark:text-[#34d399]" aria-hidden="true" />
              <span>Watchlist capacity</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-[#0f172a] dark:text-white">
              {items.length} / {MAX_SLOTS}
            </p>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e5ece9] dark:bg-[#1e2538]">
              <div
                className="h-full rounded-full bg-[#0f6b53] transition-all dark:bg-[#34d399]"
                style={{ width: `${capacityPct}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#526174] dark:text-[#94a3b8]">
              {remainingSlots} slot{remainingSlots === 1 ? "" : "s"} available
            </p>
          </div>

          <div className="rounded-2xl border border-[#e5e7eb] bg-white p-5 dark:border-[#1e2538] dark:bg-[#111520]">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#cbd5e1]">
              <TrendingUp className="size-4 text-[#0f6b53] dark:text-[#34d399]" aria-hidden="true" />
              <span>Stocks with gains</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-[#0f172a] dark:text-white">
              —
            </p>
            <p className="mt-2 text-xs text-[#526174] dark:text-[#94a3b8]">
              Awaiting first post-add close
            </p>
          </div>

          <div className="rounded-2xl border border-[#e5e7eb] bg-white p-5 dark:border-[#1e2538] dark:bg-[#111520]">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#cbd5e1]">
              <Trophy className="size-4 text-[#0f6b53] dark:text-[#34d399]" aria-hidden="true" />
              <span>Beating Nifty 50</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold text-[#0f172a] dark:text-white">
              —
            </p>
            <p className="mt-2 text-xs text-[#526174] dark:text-[#94a3b8]">
              Awaiting index comparison
            </p>
          </div>

          <div className="rounded-2xl border border-[#e5e7eb] bg-white p-5 dark:border-[#1e2538] dark:bg-[#111520]">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] dark:text-[#cbd5e1]">
              <Filter className="size-4 text-[#0f6b53] dark:text-[#34d399]" aria-hidden="true" />
              <span>Screeners tracked</span>
            </div>
            <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-[#0f172a] dark:text-white">
              0
            </p>
            <p className="mt-2 text-xs text-[#526174] dark:text-[#94a3b8]">
              Save a screen from research chat to track
            </p>
          </div>
        </div>

        {/* Underline Tabs */}
        <div
          role="tablist"
          aria-label="Watchlist views"
          className="mt-8 flex items-center gap-6 border-b border-[#e5e7eb] dark:border-[#1e2538]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "active"}
            onClick={() => setActiveTab("active")}
            className={`pb-3 text-sm font-semibold transition-colors ${
              activeTab === "active"
                ? "border-b-2 border-[#0f6b53] text-[#0f172a] dark:border-[#34d399] dark:text-white"
                : "text-[#64748b] hover:text-[#0f172a] dark:text-[#94a3b8]"
            }`}
          >
            Active ({items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "intelligence"}
            onClick={() => setActiveTab("intelligence")}
            className={`pb-3 text-sm font-semibold transition-colors ${
              activeTab === "intelligence"
                ? "border-b-2 border-[#0f6b53] text-[#0f172a] dark:border-[#34d399] dark:text-white"
                : "text-[#64748b] hover:text-[#0f172a] dark:text-[#94a3b8]"
            }`}
          >
            Institutional Intelligence
          </button>
        </div>

        {activeTab === "active" ? (
          items.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-[#e5e7eb] bg-white px-6 py-12 text-center dark:border-[#1e2538] dark:bg-[#111520]">
              <p className="text-sm text-[#475569] dark:text-[#94a3b8]">
                Your watchlist is empty. Search a company above or open Stock
                Analysis to start tracking your investment thesis.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {["INFY", "TCS", "HDFCBANK", "RELIANCE"].map((ticker) => {
                  const found = COMPANY_CATALOGUE.find(
                    (c) => c.ticker === ticker,
                  );
                  if (!found) return null;
                  return (
                    <button
                      key={ticker}
                      type="button"
                      onClick={() =>
                        addCompany(found.ticker, found.name, found.exchange)
                      }
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#dce8e3] bg-[#f1f7f4] px-3.5 text-xs font-semibold text-[#0f6b53] transition-colors hover:bg-[#0f6b53] hover:text-white dark:border-[#1f4a38] dark:bg-[#10261f] dark:text-[#34d399]"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{found.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <ul className="mt-6 divide-y divide-[#edf2f0] overflow-hidden rounded-2xl border border-[#e5e7eb] bg-white dark:divide-[#1e2538] dark:border-[#1e2538] dark:bg-[#111520]">
              {items.map((item) => (
                <li
                  key={item.ticker}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-bold text-[#0f172a] dark:text-white">
                        {item.name}
                      </span>
                      <span className="rounded-md bg-[#f1f7f4] px-2 py-0.5 font-mono text-xs font-semibold text-[#0f6b53] dark:bg-[#10261f] dark:text-[#34d399]">
                        {item.ticker}
                      </span>
                      <span className="text-xs text-[#94a3b8]">
                        {item.exchange} · Added {item.addedAt}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#64748b] dark:text-[#94a3b8]">
                      {item.thesis}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={buildAnalysisUrl({
                        symbol: item.ticker,
                        mode: "full",
                      })}
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[#dce8e3] bg-[#f1f7f4] px-3 text-xs font-semibold text-[#0f6b53] transition-colors hover:bg-[#0f6b53] hover:text-white dark:border-[#1f4a38] dark:bg-[#10261f] dark:text-[#34d399]"
                    >
                      <span>DSP Analysis</span>
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => removeCompany(item.ticker)}
                      aria-label={`Remove ${item.name} from watchlist`}
                      className="grid size-9 place-items-center rounded-xl border border-[#e5e7eb] text-[#526174] hover:border-[#fecaca] hover:bg-[#fef2f2] hover:text-[#dc2626] dark:border-[#1e2538] dark:text-[#94a3b8] dark:hover:border-[#7f1d1d] dark:hover:bg-[#2a1215] dark:hover:text-[#fb7185]"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="mt-6">
            <PortfolioIntelligenceWorkspace />
          </div>
        )}
      </div>
    </ConversationalWorkspaceShell>
  );
}
