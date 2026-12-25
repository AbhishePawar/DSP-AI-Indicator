"use client";

import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Paperclip,
  Search,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { ResearchProgress } from "@/components/research/ResearchProgress";
import { ConversationalWorkspaceShell } from "@/components/shell/ConversationalWorkspaceShell";
import { buildAnalysisUrl, type ResearchMode } from "@/lib/analysis/intents";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  COMPANY_CATALOGUE,
  searchCatalogue,
  type CompanyEntry,
} from "@/lib/companies/catalogue";
import { extractCandidateSymbol } from "@/lib/copilot/researchModes";
import { useDashboardPrefsStore } from "@/lib/dashboard";
import { env } from "@/lib/env";
import {
  deriveConversationTitle,
  useResearchConversationStore,
  type StoredResearchConversation,
} from "@/lib/research/conversationHistoryStore";
import {
  articlesToSuggestionCards,
  buildFallbackResearchSuggestions,
  formatPublicationDate,
  SUGGESTION_CATEGORIES,
  type PublishedResearchArticle,
  type ResearchSuggestionCard,
  type ResearchSuggestionCategory,
} from "@/lib/research/publishedSuggestions";
import {
  buildSimpleSearchStages,
  type ResearchProgressStatus,
} from "@/lib/research/researchProgress";

import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/lib/research/frontPagePromptKey";
export { PENDING_FRONT_PAGE_PROMPT_KEY };
const RESEARCH_TIMEOUT_MS = 45_000;

interface CitationLink {
  title: string;
  url: string;
}

interface InlineThreadMessage {
  id: string;
  role: "user" | "model";
  content: string;
  modelLabel?: string;
  usedSearch?: boolean;
  fileName?: string;
  citations?: CitationLink[];
}

const ACCEPTED_FILES =
  ".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.json,.png,.jpg,.jpeg,.webp";

const COMPARISON_ROWS = [
  {
    feature: "Authoritative Analytical Structure",
    dsp: "Multi-stage DSP AI Indicator protocol: business quality, governance, risk, cash conversion, and intrinsic valuation ranges.",
    generic: "Unstructured prose summaries without standardized analytical stages or valuation eligibility gates.",
  },
  {
    feature: "Evidence & Data Transparency",
    dsp: "Explicitly separates verified filings, calculated ratios, estimates, and unavailable inputs without inventing figures.",
    generic: "Blends assumptions with estimates and frequently fills missing financial inputs silently.",
  },
  {
    feature: "Asset-Class Appropriate Models",
    dsp: "Applies banking/NBFC metrics (NIM, GNPA, CAR, P/B) separately from industrial cash-flow models.",
    generic: "Applies generic ratios or industrial DCF formulas uniformly across incompatible sectors.",
  },
  {
    feature: "Simple Search + Full DSP Depth",
    dsp: "Switch cleanly between Simple Search for quick snapshots and Detailed DSP AI Analysis for full institutional depth.",
    generic: "No controlled escalation from conversational queries into a reproducible analytical report.",
  },
] as const;

function getClientGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function subscribeNoop() {
  return () => {};
}

function matchCatalogueExact(raw: string): CompanyEntry | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  return (
    COMPANY_CATALOGUE.find(
      (entry) =>
        entry.ticker.toLowerCase() === cleaned ||
        entry.name.toLowerCase() === cleaned,
    ) ?? null
  );
}

/**
 * Resolve a company symbol conservatively without turning arbitrary English words
 * into ticker symbols (G05D V4.0 Section 7).
 */
function resolveSafeSymbol(raw: string): string | null {
  const exact = matchCatalogueExact(raw);
  if (exact) return exact.ticker;

  const lower = raw.toLowerCase();
  const mentionedCompany = COMPANY_CATALOGUE.find(
    (entry) =>
      lower.includes(entry.name.toLowerCase()) ||
      new RegExp(`\\b${entry.ticker}\\b`, "i").test(raw),
  );
  if (mentionedCompany) return mentionedCompany.ticker;

  return extractCandidateSymbol(raw);
}

export function MarketingLanding() {
  const router = useRouter();
  const { user } = useAuth();
  const recordSearch = useDashboardPrefsStore((s) => s.recordSearch);
  const storedConversations = useResearchConversationStore(
    (s) => s.conversations,
  );
  const upsertConversation = useResearchConversationStore(
    (s) => s.upsertConversation,
  );

  const greeting = useSyncExternalStore(
    subscribeNoop,
    getClientGreeting,
    () => "Welcome",
  );

  // G05D Section 5: EXACTLY TWO primary composer analysis modes
  const [researchMode, setResearchMode] = useState<ResearchMode>("simple");
  const [query, setQuery] = useState("");
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [messages, setMessages] = useState<InlineThreadMessage[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [progressStatus, setProgressStatus] =
    useState<ResearchProgressStatus | null>(null);
  const [progressStartedAt, setProgressStartedAt] = useState<number | null>(
    null,
  );
  const [progressActivity, setProgressActivity] = useState(
    "Retrieving verified market and financial context…",
  );
  const [progressHasDocument, setProgressHasDocument] = useState(false);
  const [progressSymbol, setProgressSymbol] = useState<string | null>(null);
  const [progressPartialNote, setProgressPartialNote] = useState<string | null>(
    null,
  );
  const [lastFailedSubmission, setLastFailedSubmission] = useState<{
    text: string;
    mode: ResearchMode;
    symbol: string | null;
    file: File | null;
  } | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);

  // G05D Section 8: Dynamic published-research suggestions
  const [activeCategory, setActiveCategory] =
    useState<ResearchSuggestionCategory>("All");
  const [publishedArticles, setPublishedArticles] = useState<
    PublishedResearchArticle[]
  >([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<"user" | "timeout" | null>(null);

  // Populate composer from URL ?q=...&mode=simple|full or ?thread=<id> without auto-executing
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const m = params.get("mode");
    const threadId = params.get("thread");
    if (threadId) {
      const found = storedConversations.find((c) => c.id === threadId);
      if (found) {
        setActiveConversationId(found.id);
        setMessages(found.messages);
        setResearchMode(found.mode);
      }
    }
    if (q && q.trim()) {
      setQuery(q.trim());
      composerRef.current?.focus();
    }
    if (m === "simple" || m === "full") {
      setResearchMode(m);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate URL params on initial mount
  }, []);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Fetch published public research articles dynamically from /api/publications
  useEffect(() => {
    let active = true;
    fetch("/api/publications?limit=12", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (data: { articles?: PublishedResearchArticle[] } | null) => {
          if (!active || !Array.isArray(data?.articles)) return;
          setPublishedArticles(data.articles);
        },
      )
      .catch(() => {
        // Gracefully falls back to generic researchRecipes.ts templates
      });
    return () => {
      active = false;
    };
  }, []);

  const suggestionCards: ResearchSuggestionCard[] = useMemo(() => {
    const fromPublished = articlesToSuggestionCards(publishedArticles, {
      category: activeCategory,
      limit: 6,
    });
    if (fromPublished.length > 0) return fromPublished;
    return buildFallbackResearchSuggestions(activeCategory, 6);
  }, [publishedArticles, activeCategory]);

  // Live security suggestions for disambiguation when user types a short company query
  const securityMatches = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length > 36 || trimmed.includes("?")) return [];
    return searchCatalogue(trimmed).slice(0, 5);
  }, [query]);

  const detectedSymbol = useMemo(() => resolveSafeSymbol(query), [query]);

  function navigateToCompanyAnalysis(symbol: string, mode: ResearchMode) {
    recordSearch(symbol);
    setShowDropdown(false);
    router.push(
      buildAnalysisUrl({
        symbol,
        mode,
        intent: mode === "full" ? "dsp_indicator" : "company",
      }),
    );
  }

  function persistThread(
    threadId: string,
    nextMessages: InlineThreadMessage[],
    mode: ResearchMode,
    symbol: string | null,
    firstPrompt: string,
  ) {
    const nowIso = new Date().toISOString();
    upsertConversation({
      id: threadId,
      title: deriveConversationTitle(firstPrompt),
      createdAt: nowIso,
      updatedAt: nowIso,
      mode,
      symbol,
      messages: nextMessages,
    });
  }

  function handleCancelResearch() {
    if (!abortControllerRef.current) return;
    abortReasonRef.current = "user";
    abortControllerRef.current.abort();
  }

  async function runConversationalGemini(
    trimmed: string,
    mode: ResearchMode,
    symbol: string | null,
    fileSnapshot: File | null,
  ) {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = null;

    const timeoutHandle = window.setTimeout(() => {
      abortReasonRef.current = "timeout";
      controller.abort();
    }, RESEARCH_TIMEOUT_MS);

    const threadId = activeConversationId ?? `conv-${Date.now()}`;
    setActiveConversationId(threadId);
    if (trimmed) {
      recordSearch(trimmed);
    }

    const userMsg: InlineThreadMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content:
        trimmed || `Analyze uploaded document: ${fileSnapshot?.name ?? "file"}`,
      fileName: fileSnapshot?.name,
    };

    const nextMessagesWithUser = [...messages, userMsg];
    setMessages(nextMessagesWithUser);
    persistThread(
      threadId,
      nextMessagesWithUser,
      mode,
      symbol,
      nextMessagesWithUser[0]?.content ?? userMsg.content,
    );

    setAiError(null);
    setProgressPartialNote(null);
    setLastFailedSubmission(null);
    setAiLoading(true);
    setProgressStatus("running");
    setProgressStartedAt(Date.now());
    setProgressHasDocument(Boolean(fileSnapshot));
    setProgressSymbol(symbol);
    setProgressActivity(
      fileSnapshot
        ? `Analyzing ${fileSnapshot.name} with DSP research context…`
        : symbol
          ? `Retrieving grounded financial research for ${symbol}…`
          : "Retrieving grounded financial research…",
    );
    setShowDropdown(false);
    setQuery("");
    setAttachedFile(null);

    try {
      if (fileSnapshot) {
        const formData = new FormData();
        formData.append("file", fileSnapshot);
        if (trimmed) formData.append("prompt", trimmed);
        if (symbol) formData.append("symbol", symbol);

        const res = await fetch("/api/gemini/analyze-file", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });
        const data = (await res.json()) as {
          text?: string;
          citations?: CitationLink[];
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Document analysis failed.");

        const modelMsg: InlineThreadMessage = {
          id: `m-${Date.now()}`,
          role: "model",
          content: data.text || "Document analyzed.",
          modelLabel: "DSP Document Analyst",
          fileName: fileSnapshot.name,
          citations: data.citations ?? [],
        };
        const updatedMessages = [...nextMessagesWithUser, modelMsg];
        setMessages(updatedMessages);
        persistThread(
          threadId,
          updatedMessages,
          mode,
          symbol,
          updatedMessages[0]?.content ?? userMsg.content,
        );
        setProgressStatus("completed");
        setProgressActivity("Document analysis ready");
        setAiLoading(false);
        return;
      }

      const historyPayload = messages
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("/api/gemini/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          model: "gemini-4-hydrogen",
          useGoogleSearch: true,
          symbol,
        }),
        signal: controller.signal,
      });
      const data = (await res.json()) as {
        text?: string;
        useGoogleSearch?: boolean;
        citations?: CitationLink[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Research request failed.");

      const responseText = data.text || "No response returned.";
      const isPartial =
        !data.text ||
        /data unavailable|insufficient data|could not verify/i.test(responseText);

      const modelMsg: InlineThreadMessage = {
        id: `m-${Date.now()}`,
        role: "model",
        content: responseText,
        modelLabel:
          mode === "full"
            ? "DSP Research Assistant"
            : "Simple Search · Search Grounded",
        usedSearch: Boolean(data.useGoogleSearch),
        citations: data.citations ?? [],
      };
      const updatedMessages = [...nextMessagesWithUser, modelMsg];
      setMessages(updatedMessages);
      persistThread(
        threadId,
        updatedMessages,
        mode,
        symbol,
        updatedMessages[0]?.content ?? userMsg.content,
      );

      if (isPartial) {
        setProgressStatus("partial");
        setProgressActivity("Partial research data returned");
        setProgressPartialNote(
          "Some underlying financial inputs were unavailable. Review limitations carefully or retry.",
        );
        setLastFailedSubmission({
          text: trimmed,
          mode,
          symbol,
          file: fileSnapshot,
        });
      } else {
        setProgressStatus("completed");
        setProgressActivity("Simple Search answer ready");
      }
      setAiLoading(false);
    } catch (err) {
      setAiLoading(false);
      setLastFailedSubmission({
        text: trimmed,
        mode,
        symbol,
        file: fileSnapshot,
      });

      const isAbort =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");

      if (isAbort && abortReasonRef.current === "user") {
        setProgressStatus("cancelled");
        setProgressActivity("Stopped waiting for research response");
        setAiError(null);
      } else if (isAbort && abortReasonRef.current === "timeout") {
        setProgressStatus("timeout");
        setProgressActivity("Research request timed out");
        setAiError(
          "The research request exceeded the wait limit before returning a verified answer. Retry when ready.",
        );
      } else {
        setProgressStatus("error");
        setProgressActivity("Research request could not be completed");
        setAiError(
          err instanceof Error
            ? err.message
            : "Unable to complete research request. Please retry.",
        );
      }
    } finally {
      window.clearTimeout(timeoutHandle);
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }

  function launchQuery(rawText: string, modeOverride?: ResearchMode) {
    const trimmed = rawText.trim();
    if (aiLoading) return;
    if (!trimmed && !attachedFile) return;

    const effectiveMode = modeOverride ?? researchMode;
    const exactCompany = matchCatalogueExact(trimmed);
    const resolvedSymbol = exactCompany?.ticker ?? resolveSafeSymbol(trimmed);

    // If user attached a document, run document analysis directly
    if (attachedFile) {
      void runConversationalGemini(
        trimmed,
        effectiveMode,
        resolvedSymbol,
        attachedFile,
      );
      return;
    }

    // If Detailed DSP AI Analysis is selected and a company/ticker is identified,
    // route directly into the authoritative original DSP AI Indicator Analysis workflow
    if (effectiveMode === "full" && resolvedSymbol) {
      navigateToCompanyAnalysis(resolvedSymbol, "full");
      return;
    }

    // If Simple Search is selected and the user typed an exact company name/ticker from the catalogue
    // (no multi-word natural language question), route directly to Simple Search analysis view
    if (effectiveMode === "simple" && exactCompany) {
      navigateToCompanyAnalysis(exactCompany.ticker, "simple");
      return;
    }

    // Natural-language question: run live grounded conversational research inline
    void runConversationalGemini(trimmed, effectiveMode, resolvedSymbol, null);
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    launchQuery(query);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // G05D Section 7: Protect Hindi/regional IME composition from accidental submit
    const native = event.nativeEvent as globalThis.KeyboardEvent & {
      isComposing?: boolean;
      keyCode?: number;
    };
    if (native.isComposing || native.keyCode === 229) {
      return;
    }

    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      event.preventDefault();
      launchQuery(query);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (file) {
      setAttachedFile(file);
      setAiError(null);
    }
    event.target.value = "";
  }

  // G05D Section 8: Clicking a suggestion card populates the editable composer
  // and selects the recommended mode WITHOUT auto-executing research.
  function handleSelectSuggestionCard(card: ResearchSuggestionCard) {
    setSelectedCardId(card.id);
    setQuery(card.suggestedQuestion);
    setResearchMode(card.recommendedMode);
    setShowDropdown(false);
    composerRef.current?.focus();
  }

  function handleNewResearch() {
    abortControllerRef.current?.abort();
    setActiveConversationId(null);
    setQuery("");
    setMessages([]);
    setAttachedFile(null);
    setAiError(null);
    setProgressStatus(null);
    setProgressPartialNote(null);
    setLastFailedSubmission(null);
    setSelectedCardId(null);
    setShowDropdown(false);
    composerRef.current?.focus();
  }

  function handleSelectConversation(conv: StoredResearchConversation) {
    abortControllerRef.current?.abort();
    setActiveConversationId(conv.id);
    setMessages(conv.messages);
    setResearchMode(conv.mode);
    setAiLoading(false);
    setAiError(null);
    setProgressStatus(null);
    setProgressPartialNote(null);
    setLastFailedSubmission(null);
  }

  function handleDeleteConversation(id: string) {
    if (activeConversationId === id) {
      handleNewResearch();
    }
  }

  function handleSelectSearchHistory(searchQuery: string) {
    setQuery(searchQuery);
    composerRef.current?.focus();
  }

  const authenticatedName = user?.displayName?.trim() || null;

  const progressStages = useMemo(() => {
    if (!progressStatus) return [];
    const lastModel = [...messages].reverse().find((m) => m.role === "model");
    return buildSimpleSearchStages({
      status: progressStatus,
      hasDocument: progressHasDocument,
      hasSymbol: Boolean(progressSymbol),
      hasCitations: Boolean(lastModel?.citations?.length),
    });
  }, [progressStatus, progressHasDocument, progressSymbol, messages]);

  const showProgressCard =
    progressStatus === "running" ||
    progressStatus === "cancelled" ||
    progressStatus === "error" ||
    progressStatus === "timeout" ||
    progressStatus === "partial";

  return (
    <div data-testid="figma-landing">
      <ConversationalWorkspaceShell
        activeNav="home"
        activeSymbol={detectedSymbol}
        activeConversationId={activeConversationId}
        onNewResearch={handleNewResearch}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        onSelectSearchQuery={handleSelectSearchHistory}
      >
        <main
          id="main-content"
          className="mx-auto flex w-full max-w-[1040px] flex-col items-center px-4 pb-16 pt-10 sm:px-6 sm:pt-14"
        >
          {/* Hero — Unified identity for public and authenticated visitors (G05D Sections 9 & 10) */}
          <section className="w-full max-w-[780px] text-center">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
              {env.tagline}
            </p>
            <h1
              data-testid="landing-title"
              className="mt-2.5 font-[family-name:var(--font-display)] text-[clamp(1.85rem,3.8vw,2.7rem)] font-bold tracking-tight text-[var(--fg)] [text-wrap:balance]"
            >
              {authenticatedName ? (
                <>
                  {greeting},{" "}
                  <span className="text-[var(--accent)]">
                    {authenticatedName}
                  </span>
                </>
              ) : (
                <>
                  Research any stock with{" "}
                  <span className="text-[var(--accent)]">
                    DSP AI Indicator
                  </span>
                </>
              )}
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted)] sm:text-base">
              Ask a quick question in{" "}
              <strong className="font-semibold text-[var(--fg)]">
                Simple Search
              </strong>{" "}
              or launch the full multi-stage{" "}
              <strong className="font-semibold text-[var(--fg)]">
                Detailed DSP AI Analysis
              </strong>{" "}
              framework backed by transparent evidence.
            </p>
            <p className="mt-1.5 text-xs text-[var(--muted)]">
              Supports English, हिन्दी, தமிழ், తెలుగు, ಕನ್ನಡ, മലയാളം &amp; more
            </p>
          </section>

          {/* Inline Conversational Thread */}
          {messages.length > 0 || showProgressCard || aiError ? (
            <section
              aria-label="DSP Research Conversation"
              className="mt-7 w-full max-w-[780px] space-y-4"
            >
              {messages.map((msg) => (
                <article
                  key={msg.id}
                  className={`flex ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed sm:max-w-[86%] ${
                      msg.role === "user"
                        ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)]"
                    }`}
                  >
                    {msg.role === "model" ? (
                      <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[var(--accent)]">
                        <span>{msg.modelLabel || "DSP Research"}</span>
                        {msg.usedSearch ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px]">
                            <Globe className="size-3" aria-hidden="true" />
                            Search grounded
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {msg.fileName ? (
                      <div className="mb-2 inline-flex items-center gap-1.5 rounded-lg bg-black/10 px-2.5 py-1 text-xs font-medium">
                        <FileText className="size-3.5" aria-hidden="true" />
                        <span>{msg.fileName}</span>
                      </div>
                    ) : null}

                    <div className="whitespace-pre-wrap break-words">
                      {msg.content}
                    </div>

                    {msg.citations && msg.citations.length > 0 ? (
                      <div className="mt-3 border-t border-[var(--border)] pt-2.5">
                        <p className="text-[11px] font-semibold text-[var(--muted)]">
                          Verified web sources ({msg.citations.length})
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {msg.citations.slice(0, 8).map((c) => (
                            <a
                              key={c.url}
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--accent)]"
                            >
                              <span className="max-w-[180px] truncate">
                                {c.title}
                              </span>
                              <ExternalLink
                                className="size-3 shrink-0"
                                aria-hidden="true"
                              />
                            </a>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </article>
              ))}

              {showProgressCard && progressStatus ? (
                <ResearchProgress
                  mode="simple"
                  status={progressStatus}
                  currentActivity={progressActivity}
                  subjectLabel={progressSymbol}
                  startedAt={progressStartedAt}
                  completedSteps={null}
                  totalSteps={null}
                  stages={progressStages}
                  onCancel={aiLoading ? handleCancelResearch : undefined}
                  cancelLabel="Stop waiting"
                  cancellationNote={
                    progressStatus === "cancelled"
                      ? "Stopped waiting and aborted the browser request. Any server-side work already started is discarded by this client."
                      : "Aborts the browser request immediately if you stop waiting."
                  }
                  errorMessage={aiError}
                  partialDataNote={progressPartialNote}
                  onRetry={
                    lastFailedSubmission
                      ? () =>
                          void runConversationalGemini(
                            lastFailedSubmission.text,
                            lastFailedSubmission.mode,
                            lastFailedSubmission.symbol,
                            lastFailedSubmission.file,
                          )
                      : undefined
                  }
                  testId="landing-research-progress"
                />
              ) : null}
            </section>
          ) : null}

          {/* Main Research Composer — G05D Section 5 Exact Two-Option Rule */}
          <section
            aria-label="Research composer"
            className="relative mt-7 w-full max-w-[780px]"
          >
            <form
              onSubmit={handleFormSubmit}
              data-testid="landing-search-form"
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 pb-4 pt-4 shadow-[var(--shadow-lg)] transition-colors focus-within:border-[var(--accent)] sm:px-6 sm:pt-5"
            >
              {attachedFile ? (
                <div className="mb-2.5 inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--accent)]">
                  <FileText className="size-3.5" aria-hidden="true" />
                  <span className="max-w-[260px] truncate">
                    {attachedFile.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachedFile(null)}
                    aria-label="Remove attached file"
                    className="rounded-full p-0.5 hover:bg-black/10"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </div>
              ) : null}

              <label htmlFor="frontpage-research-input" className="sr-only">
                Search a company or ask a stock research question
              </label>
              <textarea
                ref={composerRef}
                id="frontpage-research-input"
                data-testid="landing-company-search"
                rows={2}
                value={query}
                onFocus={() => setShowDropdown(true)}
                onBlur={() => {
                  setTimeout(() => setShowDropdown(false), 160);
                }}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setShowDropdown(true);
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  researchMode === "full"
                    ? "Enter a company or ticker (e.g. Infosys, HDFCBANK, TCS) for Detailed DSP AI Analysis..."
                    : "Ask any stock market question, search a company (e.g. Infosys), or attach a PDF/Excel filing..."
                }
                className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[var(--fg)] placeholder:text-[var(--muted)]/75 focus:outline-none sm:text-base"
              />

              {/* Live Security Disambiguation Dropdown (preserves selected Simple vs Detailed mode) */}
              {showDropdown && securityMatches.length > 0 ? (
                <div
                  role="listbox"
                  aria-label="Matching companies"
                  className="mt-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)]"
                >
                  <p className="border-b border-[var(--border)] px-3 py-1.5 text-[11px] font-semibold text-[var(--muted)]">
                    Open in{" "}
                    <span className="text-[var(--accent)]">
                      {researchMode === "full"
                        ? "Detailed DSP AI Analysis"
                        : "Simple Search"}
                    </span>
                  </p>
                  <ul>
                    {securityMatches.map((entry) => (
                      <li key={entry.ticker}>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() =>
                            navigateToCompanyAnalysis(entry.ticker, researchMode)
                          }
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--surface)]"
                        >
                          <span className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--accent)]">
                              {entry.ticker}
                            </span>
                            <span className="font-medium text-[var(--fg)]">
                              {entry.name}
                            </span>
                          </span>
                          <span className="text-[11px] text-[var(--muted)]">
                            {entry.exchange} · {entry.sector}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border)]/60 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {/* EXACTLY TWO Primary Analysis Options (G05D V4.0 Section 5) */}
                  <div
                    role="group"
                    aria-label="Analysis mode"
                    data-testid="composer-mode-toggle"
                    className="inline-flex items-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-1"
                  >
                    <button
                      type="button"
                      data-testid="landing-simple-research"
                      aria-pressed={researchMode === "simple"}
                      onClick={() => setResearchMode("simple")}
                      className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        researchMode === "simple"
                          ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-sm)]"
                          : "text-[var(--fg)] hover:text-[var(--accent)]"
                      }`}
                    >
                      <Search className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Simple Search</span>
                    </button>
                    <button
                      type="button"
                      data-testid="landing-buffett-analysis"
                      aria-pressed={researchMode === "full"}
                      onClick={() => setResearchMode("full")}
                      className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        researchMode === "full"
                          ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-sm)]"
                          : "text-[var(--fg)] hover:text-[var(--accent)]"
                      }`}
                    >
                      <ShieldCheck
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Detailed DSP AI Analysis</span>
                    </button>
                  </div>

                  {/* Direct contextual action when a valid company symbol is detected */}
                  {detectedSymbol ? (
                    <Link
                      href={buildAnalysisUrl({
                        symbol: detectedSymbol,
                        mode: researchMode,
                        intent:
                          researchMode === "full" ? "dsp_indicator" : "company",
                      })}
                      data-testid="landing-detected-symbol-cta"
                      className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[var(--accent)] hover:underline"
                    >
                      <span>
                        Open {detectedSymbol}{" "}
                        {researchMode === "full" ? "Full DSP" : "Snapshot"}
                      </span>
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  {/* Utility attachment icon (PDF/DOCX/XLSX/PPTX/CSV/Image) */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_FILES}
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach PDF, DOCX, XLSX, PPTX, CSV, TXT, or Image"
                    aria-label="Attach financial document"
                    className="grid size-9 shrink-0 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <Paperclip className="size-4" aria-hidden="true" />
                  </button>

                  {query.trim() || messages.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleNewResearch}
                      className="min-h-9 rounded-lg px-2 text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--fg)]"
                    >
                      Clear
                    </button>
                  ) : null}

                  <button
                    type="submit"
                    data-testid="landing-research-submit"
                    aria-label="Submit research question"
                    disabled={aiLoading || (!query.trim() && !attachedFile)}
                    className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 ${
                      !aiLoading && (query.trim() || attachedFile)
                        ? "bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-strong)]"
                        : "cursor-not-allowed bg-[var(--surface-2)] text-[var(--muted)]"
                    }`}
                  >
                    {aiLoading ? (
                      <Loader2
                        className="size-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ArrowUp className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </form>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11.5px] text-[var(--muted)]">
              <span>
                {researchMode === "full"
                  ? "Detailed DSP AI Analysis routes into the complete original DSP framework (quality, governance, valuation, and risk)."
                  : "Simple Search delivers quick company snapshots or grounded conversational answers."}
              </span>
              <Link
                href="/copilot"
                className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
              >
                <Sparkles className="size-3" aria-hidden="true" />
                <span>Open Copilot &amp; Deep Research</span>
              </Link>
            </div>
          </section>

          {/* G05D Section 8: Dynamic Published-Research Suggestion Cards */}
          <section
            aria-label="Published research suggestions"
            className="mt-12 w-full max-w-[980px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-[var(--fg)]">
                  Explore published DSP research
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Select a card to pre-fill an editable question in the composer,
                  or read the full publication.
                </p>
              </div>
              <Link
                href="/blog"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                <BookOpen className="size-3.5" aria-hidden="true" />
                <span>All publications</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div
              role="group"
              aria-label="Research publication categories"
              className="mt-4 flex flex-wrap items-center gap-2"
            >
              {SUGGESTION_CATEGORIES.map((category) => {
                const active = activeCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    data-testid={`frontpage-category-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                    aria-pressed={active}
                    onClick={() => setActiveCategory(category)}
                    className={`min-h-9 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:border-[var(--accent)]/60 hover:bg-[var(--surface-2)]"
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {suggestionCards.map((card) => {
                const isSelected = selectedCardId === card.id;
                return (
                  <article
                    key={card.id}
                    data-testid={`frontpage-card-${card.id}`}
                    className={`flex flex-col justify-between rounded-2xl border bg-[var(--surface)] p-5 transition-all duration-150 ${
                      isSelected
                        ? "border-[var(--accent)] shadow-[var(--shadow-md)]"
                        : "border-[var(--border)] hover:border-[var(--accent)]/70 hover:shadow-[var(--shadow-md)]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectSuggestionCard(card)}
                      className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                        <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
                          {card.category}
                        </span>
                        {card.publishedAt ? (
                          <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                            <Calendar className="size-3" aria-hidden="true" />
                            {formatPublicationDate(card.publishedAt)}
                          </span>
                        ) : (
                          <span className="text-[var(--muted)]">
                            Research guide
                          </span>
                        )}
                      </div>

                      <h3 className="mt-3 text-[15px] font-semibold leading-snug text-[var(--fg)]">
                        {card.title}
                      </h3>
                      <p className="mt-2 text-[13px] leading-relaxed text-[var(--muted)]">
                        {card.description}
                      </p>
                    </button>

                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-[var(--border)]/80 pt-3 text-xs">
                      <button
                        type="button"
                        onClick={() => handleSelectSuggestionCard(card)}
                        className="font-semibold text-[var(--accent)] hover:underline"
                      >
                        Load into composer
                      </button>

                      {card.canonicalUrl ? (
                        <Link
                          href={card.canonicalUrl}
                          className="inline-flex items-center gap-1 font-medium text-[var(--muted)] hover:text-[var(--fg)]"
                        >
                          <span>Read article</span>
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      ) : (
                        <span className="font-mono text-[10.5px] text-[var(--muted)]">
                          {card.recommendedMode === "full"
                            ? "Detailed DSP"
                            : "Simple Search"}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* Progressive Disclosure Comparison — DSP-Authentic Value Proposition (G05D Section 9) */}
          <section
            aria-label="Why DSP AI Indicator"
            className="mt-16 w-full max-w-[980px]"
          >
            <div className="text-center">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">
                Transparent Financial Research
              </p>
              <h2 className="mt-2 font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-[var(--fg)] sm:text-3xl">
                Conversation-first simplicity meets the DSP analytical protocol
              </h2>
            </div>

            <div className="mt-7 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="hidden grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)_minmax(0,1fr)] border-b border-[var(--border)] bg-[var(--surface-2)] px-5 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted)] md:grid">
                <span>Dimension</span>
                <span className="text-[var(--accent)]">DSP AI Indicator</span>
                <span>Generic AI Chatbots</span>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {COMPARISON_ROWS.map((row) => (
                  <div
                    key={row.feature}
                    className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)_minmax(0,1fr)] md:items-start"
                  >
                    <p className="text-sm font-semibold text-[var(--fg)]">
                      {row.feature}
                    </p>
                    <p className="flex items-start gap-2 text-sm leading-relaxed text-[var(--fg)]">
                      <CheckCircle2
                        className="mt-0.5 size-4 shrink-0 text-[var(--accent)]"
                        aria-hidden="true"
                      />
                      <span>{row.dsp}</span>
                    </p>
                    <p className="flex items-start gap-2 text-sm leading-relaxed text-[var(--muted)]">
                      <XCircle
                        className="mt-0.5 size-4 shrink-0 text-[var(--muted)]/80"
                        aria-hidden="true"
                      />
                      <span>{row.generic}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <footer className="mt-16 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-[var(--border)] pt-6 text-xs text-[var(--muted)]">
            <span>
              {env.appName} · {env.tagline} · Educational research only
            </span>
            <span aria-hidden="true">·</span>
            <Link
              href={buildAnalysisUrl({ mode: "full", intent: "dsp_indicator" })}
              className="hover:text-[var(--accent)]"
            >
              Detailed DSP Analysis
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/blog" className="hover:text-[var(--accent)]">
              Blog
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/about" className="hover:text-[var(--accent)]">
              About
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/pricing" className="hover:text-[var(--accent)]">
              Pricing
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/faq" className="hover:text-[var(--accent)]">
              FAQ
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/contact" className="hover:text-[var(--accent)]">
              Contact
            </Link>
          </footer>
        </main>
      </ConversationalWorkspaceShell>
    </div>
  );
}
