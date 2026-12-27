"use client";

import {
  ArrowDown,
  ArrowUp,
  BarChart2,
  BarChart3,
  Search,
  ShieldCheck,
  Square,
  Zap,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
import { ResearchProgress } from "@/components/research/ResearchProgress";
import { StitchDetailedDspReport } from "@/components/stitch/StitchDetailedDspReport";
import { useAuth } from "@/lib/auth/AuthProvider";
import { COMPANY_CATALOGUE } from "@/lib/companies/catalogue";
import { extractCandidateSymbol } from "@/lib/copilot/researchModes";
import type {
  FinancialStatementsPayload,
  MarketQuotePayload,
} from "@/lib/institutional-dashboard/mapInstitutionalDashboard";
import type { ResearchView } from "@/lib/research/mapResearchView";
import {
  buildDetailedDspStages,
  buildSimpleSearchStages,
  type ResearchProgressStatus,
} from "@/lib/research/researchProgress";

const QUICK_PICK_COMPANIES = [
  { ticker: "INFY", name: "Infosys" },
  { ticker: "TCS", name: "TCS" },
  { ticker: "RELIANCE", name: "Reliance Industries" },
  { ticker: "HDFCBANK", name: "HDFC Bank" },
  { ticker: "TATAMOTORS", name: "Tata Motors" },
  { ticker: "ICICIBANK", name: "ICICI Bank" },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "IN";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function ModernAnalysisResult({
  symbol,
  query,
  setQuery,
  onAnalyze,
  onCancelAnalysis,
  onSelectSymbol,
  analyzing,
  analyseStartedAt = null,
  analyseErrorKind = null,
  companyName = null,
  exchange = null,
  sector = null,
  view,
  error,
  disclaimerGate,
  simpleMode = false,
  onModeChange,
  marketQuote,
  financialStatements,
}: {
  symbol: string;
  query: string;
  setQuery: (value: string) => void;
  onAnalyze: () => void;
  onCancelAnalysis?: () => void;
  onSelectSymbol?: (nextSymbol: string) => void;
  onNewResearch?: () => void;
  analyzing: boolean;
  analyseStartedAt?: number | null;
  analyseErrorKind?: "error" | "timeout" | "cancelled" | null;
  companyName?: string | null;
  exchange?: string | null;
  sector?: string | null;
  view: ResearchView | null;
  error?: string | null;
  disclaimerGate: ReactNode;
  navigation?: ReactNode;
  activeSection?: string;
  detail?: ReactNode;
  simpleMode?: boolean;
  onModeChange?: () => void;
  marketQuote?: MarketQuotePayload | null;
  financialStatements?: FinancialStatementsPayload | null;
  analyseRequest?: unknown;
  analyseResponse?: unknown;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const displayName = user?.displayName?.trim() || "Investor";

  const [horizon, setHorizon] = useState<"short" | "medium" | "long">("medium");
  const [composerText, setComposerText] = useState("");
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const pickerInputRef = useRef<HTMLInputElement | null>(null);

  const hasResult = Boolean(view);

  useEffect(() => {
    if (!hasResult) return;
    const onScroll = () => {
      const remaining =
        document.documentElement.scrollHeight -
        window.scrollY -
        window.innerHeight;
      setShowScrollDown(remaining > 320);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [hasResult]);

  const catalogueSuggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return COMPANY_CATALOGUE.filter(
      (c) =>
        c.ticker.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    ).slice(0, 6);
  }, [query]);

  function handlePickerSubmit(event: FormEvent) {
    event.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    const exactMatch = COMPANY_CATALOGUE.find(
      (c) =>
        c.ticker.toLowerCase() === cleaned.toLowerCase() ||
        c.name.toLowerCase() === cleaned.toLowerCase(),
    );
    if (exactMatch && onSelectSymbol) {
      onSelectSymbol(exactMatch.ticker);
      return;
    }
    onAnalyze();
  }

  function handleSelectTicker(ticker: string) {
    setQuery(ticker);
    setSearchFocused(false);
    if (onSelectSymbol) {
      onSelectSymbol(ticker);
    } else {
      onAnalyze();
    }
  }

  function handleFollowUpToCopilot(promptText: string) {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    const detected = extractCandidateSymbol(trimmed) ?? (view?.ticker || symbol || null);
    try {
      window.sessionStorage.setItem(
        PENDING_FRONT_PAGE_PROMPT_KEY,
        JSON.stringify({
          prompt: trimmed,
          mode: simpleMode ? "quick" : "buffett",
          symbol: detected,
        }),
      );
    } catch {
      // Ignore restricted storage
    }
    router.push("/copilot");
  }

  function handleComposerSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = composerText.trim();
    if (!trimmed) return;

    const exactCompany = COMPANY_CATALOGUE.find(
      (c) =>
        c.ticker.toLowerCase() === trimmed.toLowerCase() ||
        c.name.toLowerCase() === trimmed.toLowerCase(),
    );
    const looksLikeTicker =
      Boolean(exactCompany) || /^[A-Za-z0-9&._-]{2,15}$/.test(trimmed);

    if (looksLikeTicker) {
      const nextTicker = exactCompany?.ticker ?? trimmed.toUpperCase();
      setComposerText("");
      handleSelectTicker(nextTicker);
      return;
    }

    setComposerText("");
    handleFollowUpToCopilot(trimmed);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const native = event.nativeEvent as globalThis.KeyboardEvent & {
      isComposing?: boolean;
      keyCode?: number;
    };
    if (native.isComposing || native.keyCode === 229) {
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleComposerSubmit(event as unknown as FormEvent);
    }
  }

  const activeProgressStatus: ResearchProgressStatus | null = analyzing
    ? "running"
    : analyseErrorKind === "cancelled"
      ? "cancelled"
      : analyseErrorKind === "timeout"
        ? "timeout"
        : error
          ? "error"
          : null;

  const progressStages = useMemo(() => {
    if (!activeProgressStatus) return [];
    if (simpleMode) {
      return buildSimpleSearchStages({
        status: activeProgressStatus,
        hasSymbol: Boolean(symbol || query),
      });
    }
    return buildDetailedDspStages({
      status: activeProgressStatus,
      symbol: symbol || query || null,
      companyName,
      exchange,
      sector,
      marketQuoteLoaded: Boolean(marketQuote),
      statementsLoaded: Boolean(financialStatements),
    });
  }, [
    activeProgressStatus,
    simpleMode,
    symbol,
    query,
    companyName,
    exchange,
    sector,
    marketQuote,
    financialStatements,
  ]);

  return (
    <div data-testid="company-analysis" className="min-h-full bg-[var(--bg)] text-[var(--fg)]">
      {disclaimerGate}

      {error ? (
        <div className="mx-auto max-w-[920px] px-4 pt-4 sm:px-6">
          <div
            data-testid="analysis-error"
            role="alert"
            className="rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-5 py-3.5 text-sm text-[var(--danger-fg)]"
          >
            {error}
          </div>
        </div>
      ) : null}

      {!analyzing &&
      !hasResult &&
      (analyseErrorKind === "cancelled" ||
        analyseErrorKind === "timeout" ||
        Boolean(error)) &&
      symbol ? (
        <div className="mx-auto max-w-[920px] px-4 pt-4 sm:px-6">
          <ResearchProgress
            mode={simpleMode ? "simple" : "detailed"}
            status={
              analyseErrorKind === "cancelled"
                ? "cancelled"
                : analyseErrorKind === "timeout"
                  ? "timeout"
                  : "error"
            }
            currentActivity={
              analyseErrorKind === "cancelled"
                ? `Stopped waiting for ${symbol} analysis`
                : analyseErrorKind === "timeout"
                  ? `${symbol} analysis timed out`
                  : `${symbol} analysis could not be completed`
            }
            subjectLabel={companyName ? `${companyName} (${symbol})` : symbol}
            startedAt={analyseStartedAt}
            completedSteps={null}
            totalSteps={null}
            stages={progressStages}
            cancellationNote="Client stopped waiting and aborted the browser request; server-side analysis already started may complete on the backend."
            errorMessage={error}
            onRetry={onAnalyze}
            testId="analysis-research-progress"
          />
        </div>
      ) : null}

      {analyzing ? (
        <section
          data-testid="analysis-loading"
          className="mx-auto w-full max-w-[820px] px-4 pb-44 pt-6 sm:px-6"
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-[var(--dsp-gold)]/50 bg-[#14243B] text-xs font-semibold text-white"
            >
              {getInitials(displayName)}
            </span>
            <div>
              <p className="text-[14px] font-semibold text-[var(--fg)]">{displayName}</p>
              <p className="mt-0.5 text-[16px] text-[var(--fg)]/85">
                {companyName ? `${companyName} (${symbol || query})` : symbol || query}
              </p>
            </div>
          </div>

          <div className="mt-6 flex items-center gap-2">
            <span
              aria-hidden="true"
              className="grid size-6 place-items-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]"
            >
              <BarChart3 className="size-3.5" />
            </span>
            <span className="text-[14px] font-semibold text-[var(--fg)]">
              DSP Research Analyst
            </span>
          </div>

          <div className="mt-4">
            <ResearchProgress
              mode={simpleMode ? "simple" : "detailed"}
              status="running"
              currentActivity={
                simpleMode
                  ? `Running Simple Search snapshot for ${symbol || query}…`
                  : `Running authoritative Detailed DSP AI Analysis for ${symbol || query}…`
              }
              subjectLabel={
                companyName && (symbol || query)
                  ? `${companyName} · ${symbol || query}`
                  : symbol || query || null
              }
              startedAt={analyseStartedAt}
              completedSteps={null}
              totalSteps={null}
              stages={progressStages}
              defaultExpanded={!simpleMode}
              onCancel={onCancelAnalysis}
              cancelLabel="Stop waiting"
              cancellationNote="Awaiting single-response payload from /api/v1/analyse."
              testId="analysis-research-progress"
            />
          </div>
        </section>
      ) : !hasResult ? (
        <section
          role="region"
          aria-label="Main analysis area"
          data-testid="analysis-detail-content"
          className="mx-auto w-full max-w-[920px] px-4 pb-16 pt-8 sm:px-8"
        >
          <header data-testid="page-header">
            <p className="section-label">DSP Fundamental Engine</p>
            <h1
              data-testid="analysis-title"
              className="font-display text-[32px] font-semibold tracking-tight text-[var(--fg)]"
            >
              Detailed DSP AI Analysis
            </h1>
            <p className="mt-1.5 text-sm text-[var(--muted)]">
              Search a company for a complete 17-section institutional research report.
            </p>
          </header>

          <form
            onSubmit={handlePickerSubmit}
            data-testid="analysis-search-form"
            className="mt-6 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)]"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]"
                  aria-hidden="true"
                />
                <label className="sr-only" htmlFor="analysis-symbol">
                  Company ticker
                </label>
                <input
                  ref={pickerInputRef}
                  data-testid="analysis-symbol"
                  id="analysis-symbol"
                  aria-label="Company ticker"
                  value={query}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() =>
                    window.setTimeout(() => setSearchFocused(false), 150)
                  }
                  onChange={(event) => setQuery(event.target.value.toUpperCase())}
                  placeholder="Search a company, e.g. Reliance, Infosys or TCS..."
                  autoComplete="off"
                  required
                  className="min-h-11 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-10 pr-4 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent)]"
                />

                {searchFocused && catalogueSuggestions.length > 0 ? (
                  <ul className="absolute left-0 right-0 top-[calc(100%+6px)] z-20 overflow-hidden rounded-[10px] border border-[var(--border)] bg-[var(--surface)] shadow-lg">
                    {catalogueSuggestions.map((item) => (
                      <li key={item.ticker}>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectTicker(item.ticker);
                          }}
                          className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition-colors hover:bg-[var(--surface-2)]"
                        >
                          <span className="font-medium text-[var(--fg)]">{item.name}</span>
                          <span className="font-mono text-xs text-[var(--accent)]">
                            {item.ticker}
                            {item.exchange ? ` · ${item.exchange}` : ""}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="analysis-horizon" className="text-xs font-medium text-[var(--muted)]">
                  Horizon
                </label>
                <select
                  id="analysis-horizon"
                  aria-label="Investment horizon"
                  value={horizon}
                  onChange={(e) =>
                    setHorizon(e.target.value as "short" | "medium" | "long")
                  }
                  className="min-h-11 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-xs font-semibold text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="short">Short-term (1–3M)</option>
                  <option value="medium">Medium-term (3–12M)</option>
                  <option value="long">Long-term (1–3Y+)</option>
                </select>
              </div>

              {onModeChange ? (
                <button
                  type="button"
                  data-testid="analysis-switch-mode"
                  onClick={onModeChange}
                  className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--accent)]"
                >
                  {simpleMode ? "Simple Search" : "Detailed DSP AI Analysis"}
                </button>
              ) : null}

              <button
                data-testid="analysis-submit"
                type="submit"
                disabled={!query.trim()}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <BarChart2 className="size-4" aria-hidden="true" />
                <span>Analyze</span>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span>Authoritative DSP Buffett, factor scorecard, valuation &amp; forensic evidence.</span>
              <span>Zero fabricated metrics</span>
            </div>
          </form>

          <div
            data-testid="analysis-empty"
            className="mt-6 rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center"
          >
            <BarChart2 className="mx-auto size-7 text-[var(--accent)]" aria-hidden="true" />
            <h2 className="mt-3 font-display text-[22px] font-semibold text-[var(--fg)]">
              Pick a company to begin
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[var(--muted)]">
              Generate a full 17-section report covering executive thesis, Financial
              Health Score, moat, forensic checks, DCF sensitivity, and governance.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              {QUICK_PICK_COMPANIES.map((item) => (
                <button
                  key={item.ticker}
                  type="button"
                  onClick={() => handleSelectTicker(item.ticker)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <span>{item.name}</span>
                  <span className="font-mono text-[11px] text-[var(--muted)]">{item.ticker}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <div role="region" aria-label="Main analysis area">
          <StitchDetailedDspReport
            view={view!}
            analyzing={analyzing}
            onRefresh={onAnalyze}
            onFollowUpPrompt={handleFollowUpToCopilot}
            marketQuote={marketQuote}
            financialStatements={financialStatements}
            simpleMode={simpleMode}
          />
        </div>
      )}

      {hasResult || analyzing ? (
        <div className="print:hidden pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center px-4 md:pl-[260px]">
          {showScrollDown ? (
            <button
              type="button"
              onClick={() =>
                window.scrollTo({
                  top: document.documentElement.scrollHeight,
                  behavior: "smooth",
                })
              }
              aria-label="Scroll to bottom"
              className="pointer-events-auto mb-2.5 inline-flex size-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] shadow-md hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <ArrowDown className="size-4" aria-hidden="true" />
            </button>
          ) : null}

          <form
            onSubmit={handleComposerSubmit}
            data-testid="analysis-search-form"
            className="pointer-events-auto w-full max-w-[780px] rounded-[16px] border border-[var(--border)] bg-[var(--surface)]/95 px-4 py-3 shadow-[var(--shadow-lg)] backdrop-blur-md"
          >
            <label className="sr-only" htmlFor="analysis-symbol">
              Company ticker
            </label>
            <input
              ref={composerInputRef}
              id="analysis-symbol"
              data-testid="analysis-symbol"
              aria-label="Company ticker"
              value={composerText}
              onChange={(event) => {
                setComposerText(event.target.value);
                setQuery(event.target.value.toUpperCase());
              }}
              onKeyDown={handleComposerKeyDown}
              placeholder={`Ask a follow-up about ${view?.company || symbol || "this stock"} or enter another ticker…`}
              autoComplete="off"
              className="w-full bg-transparent text-sm text-[var(--fg)] outline-none placeholder:text-[var(--muted)]"
            />

            <div className="mt-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {onModeChange ? (
                  <div
                    role="group"
                    aria-label="Research depth"
                    className="inline-flex items-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={simpleMode}
                      onClick={() => {
                        if (!simpleMode) onModeChange();
                      }}
                      className={`inline-flex min-h-8 items-center gap-1.5 rounded-[8px] px-3 py-1 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                        simpleMode
                          ? "bg-[var(--secondary-brand)] text-[var(--on-secondary)]"
                          : "text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]"
                      }`}
                    >
                      <Zap className="size-3.5" aria-hidden="true" />
                      <span>Simple Search</span>
                    </button>
                    <button
                      type="button"
                      data-testid="analysis-switch-mode"
                      aria-pressed={!simpleMode}
                      onClick={() => {
                        if (simpleMode) onModeChange();
                      }}
                      className={`inline-flex min-h-8 items-center gap-1.5 rounded-[8px] px-3 py-1 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                        !simpleMode
                          ? "bg-[var(--primary)] text-[var(--on-primary)]"
                          : "text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]"
                      }`}
                    >
                      <ShieldCheck
                        className={`size-3.5 ${!simpleMode ? "" : "text-[var(--dsp-gold-text)]"}`}
                        aria-hidden="true"
                      />
                      <span>Detailed DSP AI Analysis</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {analyzing && onCancelAnalysis ? (
                <button
                  type="button"
                  data-testid="analysis-stop"
                  onClick={onCancelAnalysis}
                  aria-label="Stop waiting for analysis"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--error)] text-[var(--on-error)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
                >
                  <Square className="size-3.5 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  data-testid="analysis-submit"
                  aria-label="Submit research query"
                  disabled={analyzing || !composerText.trim()}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--primary)] text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 disabled:opacity-40"
                >
                  <ArrowUp className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
