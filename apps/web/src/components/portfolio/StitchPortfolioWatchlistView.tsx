"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Download,
  Eye,
  GitCompareArrows,
  PieChart,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";

import { api } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  computePortfolioDiagnostics,
  holdingsToCsv,
  loadUserHoldings,
  loadUserWatchlist,
  parseHoldingsCsv,
  saveUserHoldings,
  saveUserWatchlist,
  type PortfolioHoldingItem,
  type WatchlistItem,
} from "@/lib/portfolio/portfolioStorage";

type PortfolioTab = "holdings" | "watchlist" | "diagnostics";

export function StitchPortfolioWatchlistView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, session } = useAuth();
  const subject = user?.subject || session?.subject || "guest";

  const initialTab: PortfolioTab =
    searchParams?.get("tab") === "watchlist"
      ? "watchlist"
      : searchParams?.get("tab") === "diagnostics"
        ? "diagnostics"
        : "holdings";

  const [tab, setTab] = useState<PortfolioTab>(initialTab);
  const [holdings, setHoldings] = useState<PortfolioHoldingItem[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [refreshingQuotes, setRefreshingQuotes] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add Holding Form
  const [ticker, setTicker] = useState("");
  const [name, setName] = useState("");
  const [sector, setSector] = useState("IT Services");
  const [quantity, setQuantity] = useState("");
  const [avgCost, setAvgCost] = useState("");

  // Add Watchlist Form
  const [watchTicker, setWatchTicker] = useState("");
  const [watchNote, setWatchNote] = useState("");
  const [watchTarget, setWatchTarget] = useState("");

  const csvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHoldings(loadUserHoldings(subject));
    setWatchlist(loadUserWatchlist(subject));
  }, [subject]);

  useEffect(() => {
    const paramTab = searchParams?.get("tab");
    if (paramTab === "watchlist") setTab("watchlist");
    else if (paramTab === "diagnostics") setTab("diagnostics");
  }, [searchParams]);

  const diagnostics = useMemo(
    () => computePortfolioDiagnostics(holdings),
    [holdings],
  );

  function handleAddHolding(e: React.FormEvent) {
    e.preventDefault();
    const sym = ticker.trim().toUpperCase();
    const qty = Number(quantity);
    const cost = Number(avgCost);
    if (!sym || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost < 0) {
      setStatusNotice("Enter a valid ticker, positive quantity, and non-negative average cost.");
      return;
    }
    const item: PortfolioHoldingItem = {
      id: `h-${sym}-${Date.now()}`,
      ticker: sym,
      name: name.trim() || sym,
      exchange: "NSE",
      sector: sector.trim() || "Unclassified",
      assetClass: "Equity",
      quantity: qty,
      avgCost: cost,
      currentPrice: null,
      lastQuoteAt: null,
    };
    const next = [item, ...holdings];
    setHoldings(next);
    saveUserHoldings(subject, next);
    setTicker("");
    setName("");
    setQuantity("");
    setAvgCost("");
    setStatusNotice(`Added ${sym} (${qty} shares) to your portfolio.`);
  }

  function handleRemoveHolding(id: string) {
    const next = holdings.filter((h) => h.id !== id);
    setHoldings(next);
    saveUserHoldings(subject, next);
    setConfirmDeleteId(null);
  }

  function handleAddWatchlist(e: React.FormEvent) {
    e.preventDefault();
    const sym = watchTicker.trim().toUpperCase();
    if (!sym) return;
    const targetNum = watchTarget.trim() ? Number(watchTarget) : null;
    const item: WatchlistItem = {
      id: `w-${sym}-${Date.now()}`,
      ticker: sym,
      name: sym,
      exchange: "NSE",
      note: watchNote.trim() || "Tracking fundamentals & margin of safety",
      targetPrice: Number.isFinite(targetNum) ? targetNum : null,
      currentPrice: null,
      addedAt: new Date().toISOString(),
    };
    const next = [item, ...watchlist];
    setWatchlist(next);
    saveUserWatchlist(subject, next);
    setWatchTicker("");
    setWatchNote("");
    setWatchTarget("");
    setStatusNotice(`Added ${sym} to Watchlist.`);
  }

  function handleRemoveWatchlist(id: string) {
    const next = watchlist.filter((w) => w.id !== id);
    setWatchlist(next);
    saveUserWatchlist(subject, next);
  }

  async function handleRefreshQuotes() {
    const uniqueTickers = Array.from(
      new Set([
        ...holdings.map((h) => h.ticker),
        ...watchlist.map((w) => w.ticker),
      ]),
    );
    if (uniqueTickers.length === 0) {
      setStatusNotice("Add a holding or watchlist security before refreshing quotes.");
      return;
    }
    setRefreshingQuotes(true);
    setStatusNotice(null);
    const quoteMap = new Map<string, number>();

    await Promise.all(
      uniqueTickers.map(async (sym) => {
        try {
          const res = await api.marketQuote(sym);
          const price =
            (res as unknown as { price?: number; quote?: { price?: number } }).price ??
            (res as unknown as { quote?: { price?: number } }).quote?.price;
          if (typeof price === "number" && Number.isFinite(price)) {
            quoteMap.set(sym, price);
          }
        } catch {
          // Skip unavailable quotes cleanly
        }
      }),
    );

    const now = new Date().toISOString();
    const nextHoldings = holdings.map((h) =>
      quoteMap.has(h.ticker)
        ? { ...h, currentPrice: quoteMap.get(h.ticker)!, lastQuoteAt: now }
        : h,
    );
    const nextWatchlist = watchlist.map((w) =>
      quoteMap.has(w.ticker) ? { ...w, currentPrice: quoteMap.get(w.ticker)! } : w,
    );
    setHoldings(nextHoldings);
    setWatchlist(nextWatchlist);
    saveUserHoldings(subject, nextHoldings);
    saveUserWatchlist(subject, nextWatchlist);
    setRefreshingQuotes(false);
    setStatusNotice(
      `Refreshed quotes for ${quoteMap.size} of ${uniqueTickers.length} securities via /api/v1/market/quote.`,
    );
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { imported, skippedRows } = parseHoldingsCsv(text);
    if (imported.length === 0) {
      setStatusNotice(
        "No valid rows imported. Expected CSV format: Ticker,Quantity,AvgCost,Name,Sector,Exchange",
      );
    } else {
      const next = [...imported, ...holdings];
      setHoldings(next);
      saveUserHoldings(subject, next);
      setStatusNotice(
        `Imported ${imported.length} holding(s)${skippedRows ? ` (${skippedRows} invalid row(s) skipped)` : ""}.`,
      );
    }
    e.target.value = "";
  }

  function handleExportCsv() {
    const csv = holdingsToCsv(holdings);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "dsp-portfolio-holdings.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleAskDspPortfolioReview() {
    const tickers = holdings.slice(0, 6).map((h) => h.ticker);
    const query =
      tickers.length > 0
        ? `Review portfolio concentration, business quality, and balance-sheet risks across: ${tickers.join(", ")}`
        : "Explain how to evaluate portfolio concentration and margin of safety across equities and REITs";
    router.push(`/copilot?q=${encodeURIComponent(query)}`);
  }

  return (
    <div data-testid="stitch-portfolio-watchlist" className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
            USER-SCOPED PORTFOLIO &amp; WATCHLIST
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            Portfolio &amp; Watchlist Intelligence
          </h1>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            Track real positions, import/export CSVs, refresh quotes, and inspect
            concentration diagnostics without automated execution or fabricated holdings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefreshQuotes()}
            disabled={refreshingQuotes}
            data-testid="portfolio-refresh-quotes"
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-60"
          >
            <RefreshCw className={`size-3.5 ${refreshingQuotes ? "animate-spin" : ""}`} aria-hidden />
            Refresh Quotes
          </button>

          <button
            type="button"
            onClick={handleAskDspPortfolioReview}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-3.5 py-2 text-[12px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
          >
            <Sparkles className="size-3.5" aria-hidden />
            Ask DSP Read-Only Review
          </button>
        </div>
      </header>

      {/* Summary KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
            Total Invested Cost
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--fg)]">
            ₹{Math.round(diagnostics.totalInvested).toLocaleString("en-IN")}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
            {holdings.length} active position{holdings.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
            Quoted Market Value
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--accent)]">
            {diagnostics.totalMarketValue !== null
              ? `₹${Math.round(diagnostics.totalMarketValue).toLocaleString("en-IN")}`
              : "Click Refresh Quotes"}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
            {diagnostics.totalUnrealizedGain !== null
              ? `Unrealized: ${diagnostics.totalUnrealizedGain >= 0 ? "+" : ""}₹${Math.round(diagnostics.totalUnrealizedGain).toLocaleString("en-IN")}`
              : "No live quotes fetched yet"}
          </p>
        </div>

        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
            Largest Position Weight
          </p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--fg)]">
            {diagnostics.topHoldingWeightPct.toFixed(1)}%
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">
            Watchlist securities: {watchlist.length}
          </p>
        </div>
      </section>

      {statusNotice && (
        <div
          role="status"
          className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-low)] px-4 py-2.5 text-[13px] text-[var(--fg)]"
        >
          {statusNotice}
        </div>
      )}

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Portfolio sections"
        className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3"
      >
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "holdings", label: `Holdings (${holdings.length})`, icon: Briefcase },
              { id: "watchlist", label: `Watchlist (${watchlist.length})`, icon: Eye },
              { id: "diagnostics", label: "Diagnostics", icon: PieChart },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-bold transition-colors ${
                  active
                    ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                    : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                }`}
              >
                <Icon className="size-3.5" aria-hidden />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => void handleCsvUpload(e)}
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
          >
            <Upload className="size-3.5" aria-hidden />
            Import CSV
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={holdings.length === 0}
            className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-50"
          >
            <Download className="size-3.5" aria-hidden />
            Export CSV
          </button>
        </div>
      </div>

      {/* Tab 1: Holdings */}
      {tab === "holdings" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddHolding}
            className="grid gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 sm:grid-cols-6"
          >
            <input
              type="text"
              value={ticker}
              onChange={(e) => setTicker(e.target.value)}
              placeholder="Ticker (e.g. TCS)"
              aria-label="Holding ticker"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] uppercase text-[var(--fg)]"
            />
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Company name"
              aria-label="Company name"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
            />
            <input
              type="text"
              value={sector}
              onChange={(e) => setSector(e.target.value)}
              placeholder="Sector"
              aria-label="Sector"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
            />
            <input
              type="number"
              min="0.001"
              step="any"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Quantity"
              aria-label="Quantity"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-[13px] text-[var(--fg)]"
            />
            <input
              type="number"
              min="0"
              step="any"
              value={avgCost}
              onChange={(e) => setAvgCost(e.target.value)}
              placeholder="Avg Cost (₹)"
              aria-label="Average cost"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-[13px] text-[var(--fg)]"
            />
            <button
              type="submit"
              data-testid="portfolio-add-holding-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#14243B] px-3 py-2 text-[13px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              <Plus className="size-4" aria-hidden />
              Add Position
            </button>
          </form>

          <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-low)] font-mono text-[11px] uppercase text-[var(--muted-foreground)]">
                  <th className="px-4 py-2.5">Security</th>
                  <th className="px-4 py-2.5">Sector</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Avg Cost</th>
                  <th className="px-4 py-2.5 text-right">Quote</th>
                  <th className="px-4 py-2.5 text-right">Invested</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {holdings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-[var(--muted-foreground)]">
                      Your portfolio is currently empty. Add a holding above or import a CSV file.
                    </td>
                  </tr>
                ) : (
                  holdings.map((h) => (
                    <tr key={h.id} className="hover:bg-[var(--surface-low)]/60">
                      <td className="px-4 py-3">
                        <p className="font-bold text-[var(--fg)]">{h.ticker}</p>
                        <p className="text-[11px] text-[var(--muted-foreground)]">{h.name}</p>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[var(--muted-foreground)]">
                        {h.sector}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{h.quantity}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        ₹{h.avgCost.toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[var(--accent)]">
                        {h.currentPrice !== null
                          ? `₹${h.currentPrice.toLocaleString("en-IN")}`
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                        ₹{Math.round(h.quantity * h.avgCost).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(h.ticker)}`}
                            className="text-[12px] font-bold text-[var(--accent)] hover:underline"
                          >
                            Research
                          </Link>
                          {confirmDeleteId === h.id ? (
                            <button
                              type="button"
                              onClick={() => handleRemoveHolding(h.id)}
                              className="rounded bg-[var(--danger-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--danger-fg)]"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(h.id)}
                              aria-label={`Remove ${h.ticker}`}
                              className="text-[var(--muted-foreground)] hover:text-[var(--danger-fg)]"
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Watchlist */}
      {tab === "watchlist" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddWatchlist}
            className="grid gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4 sm:grid-cols-4"
          >
            <input
              type="text"
              value={watchTicker}
              onChange={(e) => setWatchTicker(e.target.value)}
              placeholder="Ticker (e.g. HDFCBANK)"
              aria-label="Watchlist ticker"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] uppercase text-[var(--fg)]"
            />
            <input
              type="text"
              value={watchNote}
              onChange={(e) => setWatchNote(e.target.value)}
              placeholder="Thesis note (optional)"
              aria-label="Thesis note"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
            />
            <input
              type="number"
              step="any"
              value={watchTarget}
              onChange={(e) => setWatchTarget(e.target.value)}
              placeholder="Watch price (₹)"
              aria-label="Watch price"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-[13px] text-[var(--fg)]"
            />
            <button
              type="submit"
              data-testid="watchlist-add-btn"
              className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-[#14243B] px-3 py-2 text-[13px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              <Plus className="size-4" aria-hidden />
              Add to Watchlist
            </button>
          </form>

          {watchlist.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-10 text-center text-[13px] text-[var(--muted-foreground)]">
              No securities in your Watchlist yet. Add tickers to track quotes and launch Detailed DSP AI Analysis in one click.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {watchlist.map((w) => (
                <article
                  key={w.id}
                  className="flex flex-col justify-between rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-base font-bold text-[var(--fg)]">
                        {w.exchange}: {w.ticker}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[var(--muted-foreground)]">
                        {w.note}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveWatchlist(w.id)}
                      aria-label={`Remove ${w.ticker} from watchlist`}
                      className="text-[var(--muted-foreground)] hover:text-[var(--danger-fg)]"
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                    <span className="font-mono text-[12px] text-[var(--muted-foreground)]">
                      Quote:{" "}
                      <strong className="text-[var(--fg)]">
                        {w.currentPrice !== null
                          ? `₹${w.currentPrice.toLocaleString("en-IN")}`
                          : "Unrefreshed"}
                      </strong>
                      {w.targetPrice !== null
                        ? ` · Watch: ₹${w.targetPrice.toLocaleString("en-IN")}`
                        : ""}
                    </span>
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/analysis/compare?tickers=${encodeURIComponent(w.ticker)}`}
                        className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                      >
                        <GitCompareArrows className="size-3.5" aria-hidden />
                        Compare
                      </Link>
                      <Link
                        href={`/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(w.ticker)}`}
                        className="inline-flex items-center gap-1 rounded-[6px] bg-[#14243B] px-2.5 py-1 text-[11px] font-bold text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                      >
                        Analyze <ArrowRight className="size-3" aria-hidden />
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Diagnostics */}
      {tab === "diagnostics" && (
        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-4">
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            Sector Exposure &amp; Concentration Diagnostics
          </h2>

          {diagnostics.concentrationWarning && (
            <div className="flex items-start gap-2.5 rounded-[10px] border border-[var(--warning-border)] bg-[var(--warning-bg)] p-3.5 text-[13px] text-[var(--warning-fg)]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{diagnostics.concentrationWarning}</span>
            </div>
          )}

          {diagnostics.sectorWeights.length === 0 ? (
            <p className="text-[13px] text-[var(--muted-foreground)]">
              Add holdings to view sector allocation breakdown and concentration metrics.
            </p>
          ) : (
            <div className="space-y-3">
              {diagnostics.sectorWeights.map((row) => (
                <div key={row.sector} className="space-y-1">
                  <div className="flex justify-between text-[13px]">
                    <span className="font-bold text-[var(--fg)]">{row.sector}</span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--accent)]">
                      {row.weightPct.toFixed(1)}% (₹{Math.round(row.value).toLocaleString("en-IN")})
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-low)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${Math.min(100, row.weightPct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
