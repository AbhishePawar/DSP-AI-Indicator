"use client";

import {
  ArrowRight,
  ArrowUp,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Copy,
  GitCompareArrows,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
import { buildAnalysisUrl } from "@/lib/analysis/intents";
import { api } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { extractCandidateSymbol } from "@/lib/copilot/researchModes";
import { upsertSavedReport } from "@/lib/reports/savedReportsLibrary";

type MessageRole = "user" | "assistant";

type ChatTurn = {
  id: string;
  role: MessageRole;
  content: string;
  mode: "simple" | "detailed";
  symbol: string | null;
  sources?: Array<{ engine: string; detail: string }>;
  suggestedQuestions?: Array<{ id: string; label: string }>;
  timestamp: string;
  saved?: boolean;
};

const STARTER_PROMPTS = [
  { label: "TCS Moat & Cash Flow", prompt: "Analyze TCS capital allocation, ROCE, and free cash flow conversion." },
  { label: "HDFC Bank Quality Check", prompt: "Review HDFCBANK asset quality, NIM durability, and valuation." },
  { label: "Infosys Risk Profile", prompt: "What are the key margin and attrition risks for INFY over 3 years?" },
];

export function StitchCopilotWorkspace() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const [mode, setMode] = useState<"simple" | "detailed">("simple");
  const [activeSymbol, setActiveSymbol] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const consumedHandoffRef = useRef(false);

  useEffect(() => {
    if (!loading) {
      setElapsedMs(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - started);
    }, 100);
    return () => window.clearInterval(timer);
  }, [loading]);

  const sendMessage = useCallback(
    async (promptText: string, overrideMode?: "simple" | "detailed", overrideSymbol?: string | null) => {
      const trimmed = promptText.trim();
      if (!trimmed) return;

      const effectiveMode = overrideMode ?? mode;
      const detectedSymbol =
        overrideSymbol ?? extractCandidateSymbol(trimmed) ?? activeSymbol ?? "TCS";
      setActiveSymbol(detectedSymbol);
      setError(null);

      const userTurn: ChatTurn = {
        id: `user-${Date.now()}`,
        role: "user",
        content: trimmed,
        mode: effectiveMode,
        symbol: detectedSymbol,
        timestamp: new Date().toISOString(),
      };
      setTurns((prev) => [...prev, userTurn]);
      setInput("");
      setLoading(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await api.copilotV2Chat(
          {
            symbol: detectedSymbol,
            message: trimmed,
            user_text: trimmed,
          },
          { signal: controller.signal },
        );

        const answer =
          res.result?.answer ||
          res.message ||
          "No analysis payload was returned by the backend for this query.";
        const sources = Array.isArray(res.result?.sources)
          ? res.result.sources.map((s) => ({
              engine: String(s.engine ?? "dsp_engine"),
              detail: String(s.detail ?? ""),
            }))
          : [];
        const suggestedQuestions = Array.isArray(res.result?.suggested_questions)
          ? res.result.suggested_questions.map((q) => ({
              id: String(q.id),
              label: String(q.label),
            }))
          : [];

        const assistantTurn: ChatTurn = {
          id: `asst-${Date.now()}`,
          role: "assistant",
          content: answer,
          mode: effectiveMode,
          symbol: detectedSymbol,
          sources,
          suggestedQuestions,
          timestamp: new Date().toISOString(),
        };
        setTurns((prev) => [...prev, assistantTurn]);
      } catch (err) {
        if (controller.signal.aborted) {
          setError("Research generation cancelled.");
        } else {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to complete research query.",
          );
        }
      } finally {
        setLoading(false);
        abortRef.current = null;
      }
    },
    [activeSymbol, mode],
  );

  // Consume handoff prompt from landing page, blog ("Run This Thesis"), or URL query params
  useEffect(() => {
    if (consumedHandoffRef.current) return;
    consumedHandoffRef.current = true;

    const urlSymbol = searchParams?.get("symbol");
    const urlPrompt = searchParams?.get("q") || searchParams?.get("prompt");
    const urlMode = searchParams?.get("mode");
    if (urlMode === "detailed" || urlMode === "full") setMode("detailed");
    if (urlSymbol) setActiveSymbol(urlSymbol.toUpperCase());

    if (urlPrompt) {
      void sendMessage(
        urlPrompt,
        urlMode === "detailed" || urlMode === "full" ? "detailed" : "simple",
        urlSymbol ? urlSymbol.toUpperCase() : null,
      );
      return;
    }

    try {
      const raw = window.sessionStorage.getItem(PENDING_FRONT_PAGE_PROMPT_KEY);
      if (raw) {
        window.sessionStorage.removeItem(PENDING_FRONT_PAGE_PROMPT_KEY);
        const parsed = JSON.parse(raw) as {
          prompt?: string;
          mode?: string;
          symbol?: string | null;
        };
        if (parsed.prompt) {
          const nextMode = parsed.mode === "quick" ? "simple" : "detailed";
          setMode(nextMode);
          void sendMessage(parsed.prompt, nextMode, parsed.symbol ?? null);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [searchParams, sendMessage]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void sendMessage(input);
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleCopy(turn: ChatTurn) {
    void navigator.clipboard?.writeText(turn.content);
    setCopiedId(turn.id);
    window.setTimeout(() => setCopiedId(null), 1600);
  }

  function handleSaveTurn(turn: ChatTurn) {
    const ticker = turn.symbol || "RESEARCH";
    upsertSavedReport({
      id: `copilot-${turn.id}`,
      title: `${ticker} — ${turn.mode === "detailed" ? "Detailed DSP Thesis" : "Simple Research Brief"}`,
      ticker,
      companyName: ticker,
      assetClass: "equity",
      mode: turn.mode,
      summary: turn.content.slice(0, 320),
      healthScore: null,
      verdictLabel: turn.mode === "detailed" ? "Detailed Brief" : "Simple Research",
      createdAt: turn.timestamp,
      updatedAt: new Date().toISOString(),
      calculationVersion: "DSP-Copilot-v2",
      tags: [ticker, turn.mode === "detailed" ? "Detailed DSP AI" : "Simple Search"],
      citations: (turn.sources ?? []).map((s) => `${s.engine}: ${s.detail}`),
      assumptions: ["Generated in AI Research Conversation Workspace."],
    });
    setTurns((prev) =>
      prev.map((item) => (item.id === turn.id ? { ...item, saved: true } : item)),
    );
  }

  function handleRetryLast() {
    const lastUser = [...turns].reverse().find((t) => t.role === "user");
    if (lastUser) {
      void sendMessage(lastUser.content, lastUser.mode, lastUser.symbol);
    }
  }

  return (
    <div
      data-testid="stitch-copilot-workspace"
      className="mx-auto flex min-h-[calc(100vh-8rem)] w-full max-w-[920px] flex-col px-4 py-6 sm:px-6"
    >
      {/* Header & Research Mode Strip */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
        <div>
          <p className="section-label">AI Research Conversation Workspace</p>
          <h1 className="font-display text-[26px] font-semibold leading-tight text-[var(--fg)]">
            {activeSymbol ? `Researching ${activeSymbol}` : "DSP Research Analyst"}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Workspace research mode"
            className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5"
          >
            <button
              type="button"
              data-testid="copilot-mode-simple"
              aria-pressed={mode === "simple"}
              onClick={() => setMode("simple")}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                mode === "simple"
                  ? "bg-[var(--secondary-brand)] text-[var(--on-secondary)]"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              <Zap className="size-3.5" aria-hidden />
              <span>Simple Search</span>
            </button>
            <button
              type="button"
              data-testid="copilot-mode-detailed"
              aria-pressed={mode === "detailed"}
              onClick={() => setMode("detailed")}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                mode === "detailed"
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "text-[var(--muted)] hover:text-[var(--fg)]"
              }`}
            >
              <ShieldCheck
                className={`size-3.5 ${mode === "detailed" ? "" : "text-[var(--dsp-gold-text)]"}`}
                aria-hidden
              />
              <span>Detailed DSP AI Analysis</span>
            </button>
          </div>

          {activeSymbol ? (
            <Link
              href={buildAnalysisUrl({ symbol: activeSymbol, mode: "full" })}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              <span>Open 17-Section Report</span>
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}
        </div>
      </header>

      {/* Conversation Thread */}
      <div className="flex-1 space-y-5 py-6">
        {turns.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <Sparkles className="mx-auto size-7 text-[var(--accent)]" aria-hidden />
            <h2 className="mt-3 font-display text-[22px] font-semibold text-[var(--fg)]">
              Ask any company, valuation, or forensic question
            </h2>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[var(--muted)]">
              Start in Simple Search for rapid insights or switch to Detailed DSP AI
              Analysis anytime. Every response can be saved to your Reports Library or
              expanded into a side-by-side comparison.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => void sendMessage(item.prompt)}
                  className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <article
              key={turn.id}
              data-testid={`copilot-turn-${turn.role}`}
              className={`rounded-[12px] border p-5 ${
                turn.role === "user"
                  ? "border-[var(--border)] bg-[var(--surface-2)]"
                  : "border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[var(--fg)]">
                    {turn.role === "user" ? user?.displayName || "You" : "DSP Research Analyst"}
                  </span>
                  {turn.symbol ? (
                    <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                      {turn.symbol}
                    </span>
                  ) : null}
                  <span className="font-mono text-[10px] text-[var(--muted)]">
                    {turn.mode === "detailed" ? "Detailed DSP AI" : "Simple Search"}
                  </span>
                </div>

                {turn.role === "assistant" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopy(turn)}
                      className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--fg)]"
                    >
                      {copiedId === turn.id ? (
                        <Check className="size-3 text-[var(--success-fg)]" aria-hidden />
                      ) : (
                        <Copy className="size-3" aria-hidden />
                      )}
                      <span>{copiedId === turn.id ? "Copied" : "Copy"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveTurn(turn)}
                      className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--fg)]"
                    >
                      {turn.saved ? (
                        <BookmarkCheck className="size-3 text-[var(--success-fg)]" aria-hidden />
                      ) : (
                        <BookmarkPlus className="size-3" aria-hidden />
                      )}
                      <span>{turn.saved ? "Saved" : "Save Report"}</span>
                    </button>
                    {turn.symbol ? (
                      <Link
                        href={`/analysis/compare?tickers=${encodeURIComponent(turn.symbol)}`}
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--fg)]"
                      >
                        <GitCompareArrows className="size-3" aria-hidden />
                        <span>Compare</span>
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--fg)]">
                {turn.content}
              </div>

              {turn.sources && turn.sources.length > 0 ? (
                <div className="mt-4 border-t border-[var(--border)] pt-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                    Provenance &amp; Evidence Sources
                  </p>
                  <ul className="mt-1.5 space-y-1 text-xs text-[var(--muted)]">
                    {turn.sources.map((src, i) => (
                      <li key={i} className="font-mono text-[11px]">
                        [{src.engine}] {src.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {turn.suggestedQuestions && turn.suggestedQuestions.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {turn.suggestedQuestions.map((sq) => (
                    <button
                      key={sq.id}
                      type="button"
                      onClick={() => void sendMessage(sq.label, turn.mode, turn.symbol)}
                      className="rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 text-xs font-medium text-[var(--fg)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {sq.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </article>
          ))
        )}

        {loading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-5 py-4 text-xs text-[var(--on-surface-variant)]"
          >
            <div className="flex items-center gap-2.5">
              <span
                className="size-2 animate-pulse rounded-full bg-[var(--secondary-brand)]"
                aria-hidden
              />
              <span>
                Running {mode === "detailed" ? "Detailed DSP AI Analysis" : "Simple Search"} via backend engine…
              </span>
              <span
                data-testid="copilot-elapsed-timer"
                className="rounded-full bg-[var(--surface-container-high)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--on-surface)]"
              >
                {(elapsedMs / 1000).toFixed(1)}s
              </span>
            </div>
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-[8px] border border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-3 text-xs font-semibold text-[var(--on-surface)] transition-colors duration-[120ms] ease-out hover:border-[var(--error)] hover:text-[var(--error)]"
            >
              <Square className="size-3 fill-current" aria-hidden />
              <span>Cancel</span>
            </button>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-fg)]"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={handleRetryLast}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--danger-border)] bg-[var(--surface)] px-2.5 py-1 font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out"
            >
              <RotateCcw className="size-3" aria-hidden />
              <span>Retry</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Sticky Composer */}
      <form
        onSubmit={handleSubmit}
        className="sticky bottom-3 mt-auto rounded-[16px] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-3 shadow-[var(--shadow-md)]"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            data-testid="copilot-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${activeSymbol || "any company"} — e.g. valuation, ROCE, balance sheet debt, or peer comparison…`}
            className="min-h-11 flex-1 bg-transparent px-2 text-sm text-[var(--fg)] outline-none placeholder:text-[var(--muted)]"
          />
          {loading ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label="Stop generation"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--error)] text-[var(--on-error)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
            >
              <Square className="size-3.5 fill-current" aria-hidden />
            </button>
          ) : (
            <button
              type="submit"
              data-testid="copilot-submit"
              disabled={!input.trim()}
              aria-label="Send research question"
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--primary)] text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 disabled:opacity-40"
            >
              <ArrowUp className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
