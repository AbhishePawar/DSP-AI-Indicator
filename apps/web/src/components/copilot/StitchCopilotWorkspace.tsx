"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Copy,
  FileSearch,
  History,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";

import { api } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { extractCandidateSymbol } from "@/lib/copilot/researchModes";
import { upsertSavedReport } from "@/lib/reports/savedReportsLibrary";

type CopilotMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  symbol?: string | null;
  citations?: string[];
  disclaimer?: string | null;
  attachmentName?: string | null;
};

type ConversationThread = {
  id: string;
  title: string;
  updatedAt: string;
  messages: CopilotMessage[];
};

const THREADS_KEY_PREFIX = "dsp.copilot.threads.v2.";

function threadKey(subject: string): string {
  return `${THREADS_KEY_PREFIX}${subject.replace(/[^a-zA-Z0-9._-]/g, "_") || "guest"}`;
}

function loadThreads(subject: string): ConversationThread[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(threadKey(subject));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConversationThread[]) : [];
  } catch {
    return [];
  }
}

function persistThreads(subject: string, threads: ConversationThread[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(threadKey(subject), JSON.stringify(threads.slice(0, 25)));
  } catch {
    // Ignore storage errors.
  }
}

const STARTER_PROMPTS = [
  "Analyze TCS cash conversion, ROE durability, and payout discipline",
  "Compare HDFCBANK and ICICIBANK NIM, CASA ratio, and GNPA trends",
  "What forensic red flags should I inspect in high-growth mid-cap NBFCs?",
  "Evaluate Embassy REIT distribution yield and debt maturity profile",
];

export function StitchCopilotWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, session } = useAuth();
  const userSubject = user?.subject || session?.subject || "guest";

  const [threads, setThreads] = useState<ConversationThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [input, setInput] = useState("");
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stageLabel, setStageLabel] = useState("Validating evidence sources…");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedThreadIds, setSavedThreadIds] = useState<Record<string, boolean>>({});

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialQueryConsumedRef = useRef(false);

  useEffect(() => {
    const loaded = loadThreads(userSubject);
    setThreads(loaded);
    if (loaded.length > 0) {
      setActiveThreadId(loaded[0]!.id);
    }
  }, [userSubject]);

  useEffect(() => {
    if (!running) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      const sec = Math.floor((Date.now() - started) / 1000);
      setElapsedSec(sec);
      if (sec < 2) setStageLabel("Parsing issuer & financial query…");
      else if (sec < 5) setStageLabel("Querying verified DSP research engine…");
      else setStageLabel("Synthesizing cited financial brief…");
    }, 500);
    return () => window.clearInterval(id);
  }, [running]);

  const activeThread =
    threads.find((t) => t.id === activeThreadId) ?? null;

  const submitPrompt = useCallback(
    async (promptText: string, fileOverride?: File | null) => {
      const cleaned = promptText.trim();
      const fileToUse = fileOverride !== undefined ? fileOverride : attachedFile;
      if (!cleaned && !fileToUse) return;

      setErrorMsg(null);
      setRunning(true);
      const controller = new AbortController();
      abortRef.current = controller;

      const candidateSymbol = extractCandidateSymbol(cleaned);
      const userMsg: CopilotMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: cleaned || `Analyze attached document: ${fileToUse?.name ?? "Document"}`,
        createdAt: new Date().toISOString(),
        symbol: candidateSymbol,
        attachmentName: fileToUse?.name ?? null,
      };

      const targetThreadId = activeThreadId ?? `thread-${Date.now()}`;
      setThreads((prev) => {
        const exists = prev.some((t) => t.id === targetThreadId);
        const updated: ConversationThread[] = exists
          ? prev.map((t) =>
              t.id === targetThreadId
                ? {
                    ...t,
                    updatedAt: userMsg.createdAt,
                    messages: [...t.messages, userMsg],
                  }
                : t,
            )
          : [
              {
                id: targetThreadId,
                title: userMsg.content.slice(0, 64),
                updatedAt: userMsg.createdAt,
                messages: [userMsg],
              },
              ...prev,
            ];
        persistThreads(userSubject, updated);
        return updated;
      });
      setActiveThreadId(targetThreadId);
      setInput("");
      setAttachedFile(null);

      try {
        let answerText = "";
        let citations: string[] = [];
        let disclaimer: string | null =
          "Educational financial research only. Verify primary filings before making investment decisions.";

        if (fileToUse) {
          const formData = new FormData();
          formData.append("file", fileToUse);
          formData.append("prompt", cleaned || "Summarize key financial metrics, risks, and governance items.");
          const uploadRes = await fetch("/api/gemini/analyze-file", {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });
          const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
            ok?: boolean;
            analysis?: string;
            text?: string;
            error?: string;
          };
          if (!uploadRes.ok) {
            throw new Error(
              uploadJson.error || `Document analysis returned HTTP ${uploadRes.status}.`,
            );
          }
          answerText =
            uploadJson.analysis ||
            uploadJson.text ||
            "Document processed, but no structured summary was returned.";
          citations = [`Uploaded filing: ${fileToUse.name}`];
        } else {
          const response = await api.copilotV2Chat(
            {
              query: cleaned,
              symbol: candidateSymbol || undefined,
              mode: "company_research",
            },
            { signal: controller.signal },
          );
          const payload = response as unknown as {
            answer?: string;
            summary?: string;
            response?: string;
            citations?: Array<string | { title?: string; source?: string }>;
            disclaimer?: string;
          };
          answerText =
            payload.answer ||
            payload.summary ||
            payload.response ||
            "The research backend returned an empty response. Try running Detailed DSP AI Analysis for full filing tables.";
          if (Array.isArray(payload.citations)) {
            citations = payload.citations.map((c) =>
              typeof c === "string"
                ? c
                : [c.title, c.source].filter(Boolean).join(" — "),
            );
          }
          if (payload.disclaimer) disclaimer = payload.disclaimer;
        }

        const assistantMsg: CopilotMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: answerText,
          createdAt: new Date().toISOString(),
          symbol: candidateSymbol,
          citations,
          disclaimer,
        };

        setThreads((prev) => {
          const updated = prev.map((t) =>
            t.id === targetThreadId
              ? {
                  ...t,
                  updatedAt: assistantMsg.createdAt,
                  messages: [...t.messages, assistantMsg],
                }
              : t,
          );
          persistThreads(userSubject, updated);
          return updated;
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setErrorMsg("Research request cancelled.");
        } else {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : "Unable to complete research request.",
          );
        }
      } finally {
        setRunning(false);
        abortRef.current = null;
      }
    },
    [activeThreadId, attachedFile, userSubject],
  );

  useEffect(() => {
    const initialQ = searchParams?.get("q")?.trim();
    if (initialQ && !initialQueryConsumedRef.current) {
      initialQueryConsumedRef.current = true;
      void submitPrompt(initialQ, null);
    }
  }, [searchParams, submitPrompt]);

  function handleCancel() {
    abortRef.current?.abort();
  }

  function handleNewConversation() {
    setActiveThreadId(null);
    setInput("");
    setAttachedFile(null);
    setErrorMsg(null);
    setHistoryOpen(false);
  }

  function handleDeleteThread(id: string) {
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      persistThreads(userSubject, next);
      if (activeThreadId === id) {
        setActiveThreadId(next[0]?.id ?? null);
      }
      return next;
    });
  }

  async function handleCopyMessage(msg: CopilotMessage) {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleSaveThreadToReports(thread: ConversationThread) {
    const lastAssistant = [...thread.messages]
      .reverse()
      .find((m) => m.role === "assistant");
    const sym =
      lastAssistant?.symbol ||
      thread.messages.find((m) => m.symbol)?.symbol ||
      "RESEARCH";
    upsertSavedReport(userSubject, {
      id: `simple-${thread.id}`,
      kind: "simple",
      title: thread.title,
      symbol: sym,
      symbols: [sym],
      exchange: "NSE",
      assetClass: "Equity",
      summary: (lastAssistant?.content || thread.title).slice(0, 280),
      healthScore: null,
      filingTag: "Simple Search Brief",
      calculationVersion: "DSP-Copilot-V2",
      createdAt: thread.updatedAt,
      updatedAt: new Date().toISOString(),
      keyMetrics: [
        { label: "Mode", value: "Simple Search" },
        { label: "Turns", value: String(thread.messages.length) },
      ],
      citations: (lastAssistant?.citations ?? []).map((c) => ({
        title: c,
        source: "DSP Copilot",
      })),
      resumeHref: `/copilot?q=${encodeURIComponent(thread.title)}`,
      share: null,
    });
    setSavedThreadIds((prev) => ({ ...prev, [thread.id]: true }));
  }

  const lastSymbol =
    activeThread?.messages
      .slice()
      .reverse()
      .find((m) => m.symbol)?.symbol ?? null;

  return (
    <div
      data-testid="stitch-copilot-workspace"
      className="mx-auto flex max-w-[1160px] flex-col gap-4 lg:flex-row"
    >
      {/* Collapsible History Drawer / Sidebar */}
      <aside
        aria-label="Research conversation history"
        className={`${
          historyOpen ? "block" : "hidden"
        } w-full shrink-0 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-3 lg:block lg:w-[260px]`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
            Conversations ({threads.length})
          </span>
          <button
            type="button"
            onClick={handleNewConversation}
            data-testid="copilot-new-thread"
            className="inline-flex items-center gap-1 rounded-[6px] bg-[#14243B] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
          >
            <MessageSquarePlus className="size-3.5" aria-hidden />
            New
          </button>
        </div>

        <div className="mt-2 max-h-[540px] space-y-1 overflow-y-auto">
          {threads.length === 0 ? (
            <p className="px-2 py-6 text-center text-[12px] text-[var(--muted-foreground)]">
              No saved threads yet. Ask a financial question to begin.
            </p>
          ) : (
            threads.map((t) => {
              const active = t.id === activeThreadId;
              return (
                <div
                  key={t.id}
                  className={`group flex items-center justify-between gap-1 rounded-[8px] px-2.5 py-2 text-[12px] transition-colors ${
                    active
                      ? "bg-[var(--surface-low)] font-bold text-[var(--fg)] ring-1 ring-[var(--border)]"
                      : "text-[var(--muted-foreground)] hover:bg-[var(--surface-low)] hover:text-[var(--fg)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveThreadId(t.id);
                      setHistoryOpen(false);
                    }}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {t.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteThread(t.id)}
                    aria-label={`Delete conversation ${t.title}`}
                    className="opacity-60 hover:text-[var(--danger-fg)] hover:opacity-100"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Conversational Column (max-w-920px readable width) */}
      <section className="flex min-w-0 flex-1 flex-col rounded-[12px] border border-[var(--border)] bg-[var(--card)]">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] px-2.5 py-1.5 text-[12px] font-bold text-[var(--fg)] lg:hidden"
            >
              <History className="size-3.5" aria-hidden />
              History
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-low)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--accent)]">
              <Sparkles className="size-3.5" aria-hidden />
              Simple Search · Conversational Copilot
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeThread && (
              <button
                type="button"
                onClick={() => handleSaveThreadToReports(activeThread)}
                data-testid="copilot-save-report"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3 py-1.5 text-[12px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
              >
                {savedThreadIds[activeThread.id] ? (
                  <>
                    <BookmarkCheck className="size-3.5 text-[var(--accent)]" aria-hidden />
                    Saved to Reports
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="size-3.5" aria-hidden />
                    Save Brief
                  </>
                )}
              </button>
            )}

            <Link
              href={
                lastSymbol
                  ? `/analysis?mode=full&intent=dsp_indicator&symbol=${encodeURIComponent(lastSymbol)}`
                  : "/analysis?mode=full&intent=dsp_indicator"
              }
              data-testid="copilot-escalate-detailed"
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
            >
              <FileSearch className="size-3.5" aria-hidden />
              Escalate to Detailed DSP AI Analysis
              <ArrowRight className="size-3" aria-hidden />
            </Link>
          </div>
        </div>

        {/* Messages Stream */}
        <div className="min-h-[420px] flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6">
          {!activeThread || activeThread.messages.length === 0 ? (
            <div className="mx-auto max-w-[680px] py-8 text-center">
              <h1 className="font-display text-2xl font-bold text-[var(--fg)] sm:text-3xl">
                Evidence-Backed Simple Search
              </h1>
              <p className="mt-2 text-[14px] text-[var(--muted-foreground)]">
                Ask about financial health, moat durability, banking asset quality, or
                upload a quarterly PDF filing for structured analysis.
              </p>

              <div className="mt-6 grid gap-2.5 text-left sm:grid-cols-2">
                {STARTER_PROMPTS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => void submitPrompt(starter, null)}
                    className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-low)] p-3.5 text-[13px] font-bold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeThread.messages.map((msg) => (
              <article
                key={msg.id}
                className={`rounded-[12px] border p-4 ${
                  msg.role === "user"
                    ? "ml-auto max-w-[82%] border-[var(--border)] bg-[var(--surface-low)]"
                    : "border-[var(--border)] bg-[var(--bg)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted-foreground)]">
                  <span className="font-mono font-semibold uppercase tracking-wider">
                    {msg.role === "user" ? "Your Query" : "DSP AI Research Brief"}
                    {msg.symbol ? ` · ${msg.symbol}` : ""}
                  </span>
                  {msg.role === "assistant" && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyMessage(msg)}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-[var(--surface-low)] hover:text-[var(--fg)]"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="size-3 text-[var(--accent)]" aria-hidden />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="size-3" aria-hidden />
                            Copy
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const prevUser = activeThread.messages
                            .slice(0, activeThread.messages.indexOf(msg))
                            .reverse()
                            .find((m) => m.role === "user");
                          if (prevUser) void submitPrompt(prevUser.content, null);
                        }}
                        className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-[var(--surface-low)] hover:text-[var(--fg)]"
                      >
                        <RefreshCw className="size-3" aria-hidden />
                        Regenerate
                      </button>
                    </div>
                  )}
                </div>

                {msg.attachmentName && (
                  <p className="mt-1 font-mono text-[11px] text-[var(--accent)]">
                    Attached: {msg.attachmentName}
                  </p>
                )}

                <div className="mt-2 whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--fg)]">
                  {msg.content}
                </div>

                {msg.citations && msg.citations.length > 0 && (
                  <div className="mt-3 border-t border-[var(--border)] pt-2.5">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                      Citations &amp; Sources
                    </p>
                    <ul className="mt-1 space-y-1 text-[12px] text-[var(--muted-foreground)]">
                      {msg.citations.map((c, idx) => (
                        <li key={idx}>• {c}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {msg.disclaimer && (
                  <p className="mt-3 font-mono text-[10px] text-[var(--muted-foreground)]">
                    {msg.disclaimer}
                  </p>
                )}
              </article>
            ))
          )}

          {running && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--accent)]/40 bg-[var(--success-bg)] px-4 py-3 text-[13px] text-[var(--success-fg)]"
            >
              <div className="flex items-center gap-2.5">
                <span className="size-2 animate-pulse rounded-full bg-[var(--accent)]" />
                <span className="font-bold">{stageLabel}</span>
                <span className="font-mono text-[11px] tabular-nums">
                  {elapsedSec}s
                </span>
              </div>
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-bold text-[var(--fg)]"
              >
                <Square className="size-3" aria-hidden />
                Cancel
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-[13px] text-[var(--danger-fg)]"
            >
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Dismiss error"
              >
                <X className="size-4" />
              </button>
            </div>
          )}
        </div>

        {/* Sticky Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPrompt(input);
          }}
          className="border-t border-[var(--border)] bg-[var(--bg)] p-3 sm:p-4"
        >
          {attachedFile && (
            <div className="mb-2 flex items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-[12px]">
              <span className="truncate font-mono text-[var(--fg)]">
                Attachment: {attachedFile.name} (
                {Math.max(1, Math.round(attachedFile.size / 1024))} KB)
              </span>
              <button
                type="button"
                onClick={() => setAttachedFile(null)}
                aria-label="Remove attached file"
                className="text-[var(--muted-foreground)] hover:text-[var(--danger-fg)]"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-2 focus-within:border-[var(--accent)]">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.csv,.md"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setAttachedFile(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach filing PDF / TXT / CSV"
              aria-label="Attach document"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--border)] text-[var(--muted-foreground)] hover:border-[var(--accent)] hover:text-[var(--fg)]"
            >
              <Paperclip className="size-4" aria-hidden />
            </button>

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitPrompt(input);
                }
              }}
              placeholder="Ask a financial question or paste a ticker (e.g., TCS ROE & DCF sensitivity)…"
              aria-label="Copilot research message"
              className="max-h-32 flex-1 resize-none bg-transparent py-1.5 text-[14px] text-[var(--fg)] placeholder:text-[var(--muted-foreground)] focus:outline-none"
            />

            <button
              type="submit"
              disabled={running || (!input.trim() && !attachedFile)}
              data-testid="copilot-send-btn"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] bg-[#14243B] text-white transition-colors hover:bg-[#1e3454] disabled:opacity-50 dark:bg-[#B7C7E5] dark:text-[#031427]"
              aria-label="Send research query"
            >
              <Send className="size-4" aria-hidden />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
