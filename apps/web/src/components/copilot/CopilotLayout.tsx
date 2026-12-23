"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { PageHeader } from "@/components/layout/PageHeader";
import { ResearchProgress } from "@/components/research/ResearchProgress";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ds";
import { ChatWindow } from "@/components/copilot/ChatWindow";
import { ComparisonPanel } from "@/components/copilot/ComparisonPanel";
import { ConversationHistory } from "@/components/copilot/ConversationHistory";
import { ResearchContextPanel } from "@/components/copilot/ResearchContextPanel";
import { SuggestedQuestions } from "@/components/copilot/SuggestedQuestions";
import type {
  AnalyseRequest,
  AnalyseResponse,
  CapabilitiesResponse,
} from "@/lib/api/compositionTypes";
import { api } from "@/lib/api/client";
import { ApiClientError } from "@/lib/api/types";
import {
  buildDetailedDspStages,
  buildSimpleSearchStages,
  type ResearchProgressStatus,
} from "@/lib/research/researchProgress";
import {
  appendExchange,
  conversationToMarkdown,
  createConversation,
} from "@/lib/copilot/conversation";
import { buildCopilotContext } from "@/lib/copilot/contextBuilder";
import { modeForQuestion } from "@/lib/copilot/modeMap";
import { SUGGESTED_QUESTIONS } from "@/lib/copilot/questions";
import {
  getResearchMode,
  resolveCompleteDspUrl,
  resolveResearchModes,
  type ResearchModeId,
} from "@/lib/copilot/researchModes";
import { appendEvidenceGuardrails } from "@/lib/copilot/researchRecipes";
import {
  archiveResearchSession,
  listArchivedSessions,
} from "@/lib/copilot/sessionArchive";
import type {
  CopilotConversation,
  CopilotIntent,
  CopilotResearchContext,
  ResearchCitationId,
  SuggestedQuestion,
} from "@/lib/copilot/types";
import { useAuth } from "@/lib/auth/AuthProvider";
import { usePersistence } from "@/providers/PersistenceProvider";
import { loadResearchSession } from "@/lib/research/sessionStore";

function asIntent(value: string | undefined): CopilotIntent {
  if (!value) return "unknown";
  const known: CopilotIntent[] = [
    "explain_valuation",
    "explain_recommendation",
    "explain_moat",
    "explain_management",
    "summarise_strengths",
    "summarise_weaknesses",
    "explain_committee",
    "explain_financial_strength",
    "explain_earnings_quality",
    "explain_growth_quality",
    "explain_margin_of_safety",
    "compare_companies",
    "explain_risk",
    "analyze_portfolio",
    "document_qa",
    "investment_memo",
    "buffett",
    "unknown",
  ];
  return known.includes(value as CopilotIntent) ? (value as CopilotIntent) : "unknown";
}

function sanitizeConversationFilename(title: string): string {
  const cleaned = title
    .replace(/[\u0000-\u001F\u007F\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${cleaned || "dsp-research-conversation"}.md`;
}

export function CopilotLayout() {
  const { status: authStatus, session } = useAuth();
  const { persistCopilotConversations } = usePersistence();
  const [conversations, setConversations] = useState<CopilotConversation[]>(() => [
    createConversation("Research Copilot"),
  ]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [serverIds, setServerIds] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [streamingHint, setStreamingHint] = useState<string | null>(null);
  const [progressStatus, setProgressStatus] =
    useState<ResearchProgressStatus | null>(null);
  const [progressStartedAt, setProgressStartedAt] = useState<number | null>(
    null,
  );
  const [progressPartialNote, setProgressPartialNote] = useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedAttempt, setLastFailedAttempt] = useState<{
    text: string;
    questionId: SuggestedQuestion["id"] | "freeform";
  } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const userCancelledRef = useRef(false);
  const [selectedMode, setSelectedMode] = useState<ResearchModeId>("custom");
  const [capabilities, setCapabilities] = useState<CapabilitiesResponse | null>(null);
  const [context, setContext] = useState<CopilotResearchContext>({
    ticker: null,
    company: null,
    exchange: null,
    hasSession: false,
    comparableTickers: [],
    canCompare: false,
  });
  const [request, setRequest] = useState<AnalyseRequest | null>(null);
  const [response, setResponse] = useState<AnalyseResponse | null>(null);
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [secondaryRequest, setSecondaryRequest] = useState<AnalyseRequest | null>(null);
  const [secondaryResponse, setSecondaryResponse] = useState<AnalyseResponse | null>(
    null,
  );
  const [latestCitations, setLatestCitations] = useState<
    ResearchCitationId[] | undefined
  >(undefined);
  const [memoryNote, setMemoryNote] = useState<string | null>(null);

  useEffect(() => {
    const sessionRow = loadResearchSession();
    if (sessionRow) {
      archiveResearchSession(sessionRow);
    }
    const archive = listArchivedSessions();
    const secondary =
      archive.find(
        (item) =>
          sessionRow && item.ticker.toUpperCase() !== sessionRow.ticker.toUpperCase(),
      ) ?? null;

    if (sessionRow) {
      const comparableTickers = archive
        .map((item) => item.ticker)
        .filter(
          (ticker, index, all) =>
            all.findIndex((t) => t.toUpperCase() === ticker.toUpperCase()) === index,
        );
      setContext({
        ticker: sessionRow.ticker,
        company: sessionRow.company,
        exchange: sessionRow.exchange,
        hasSession: true,
        comparableTickers,
        canCompare: comparableTickers.length >= 2,
      });
      setRequest(sessionRow.request);
      setResponse(sessionRow.response);
      setAnalysisId(sessionRow.response?.analysis_id ?? null);
    }

    if (secondary) {
      setSecondaryRequest(secondary.request);
      setSecondaryResponse(secondary.response);
    }

    setActiveId((current) => current ?? conversations[0]?.id ?? null);

    try {
      const pendingRaw = window.sessionStorage.getItem(
        "dsp.pendingFrontPagePrompt",
      );
      if (pendingRaw) {
        window.sessionStorage.removeItem("dsp.pendingFrontPagePrompt");
        const parsed = JSON.parse(pendingRaw) as {
          prompt?: unknown;
          mode?: unknown;
        };
        if (typeof parsed.prompt === "string" && parsed.prompt.trim()) {
          setDraft(parsed.prompt.trim());
        }
        if (
          parsed.mode === "quick" ||
          parsed.mode === "deep" ||
          parsed.mode === "buffett" ||
          parsed.mode === "dcf" ||
          parsed.mode === "compare" ||
          parsed.mode === "custom"
        ) {
          setSelectedMode(parsed.mode);
        }
      }
    } catch {
      // Ignore storage parsing errors in restricted browsing modes.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bootstrap once
  }, []);

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    if (typeof api.copilotHistoryList === "function") {
      void api
        .copilotHistoryList({ token: session?.accessToken })
        .then((payload) => {
          const count = payload.conversations?.length ?? 0;
          setMemoryNote(
            count > 0
              ? `Server memory: ${count} conversation(s) retained.`
              : "Server memory ready — conversations persist for this API process.",
          );
        })
        .catch(() => {
          setMemoryNote("Server memory unavailable — local conversation retained.");
        });
    }
    if (typeof api.capabilities === "function") {
      void api
        .capabilities({ token: session?.accessToken })
        .then((caps) => {
          setCapabilities(caps);
        })
        .catch(() => {
          setCapabilities(null);
        });
    }
  }, [authStatus, session?.accessToken]);

  const resolvedModes = useMemo(
    () => resolveResearchModes(capabilities),
    [capabilities],
  );

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? conversations[0] ?? null,
    [conversations, activeId],
  );

  const serverConversationId = active ? serverIds[active.id] ?? null : null;
  const busy = typing || deleting;

  const primaryContext = useMemo(
    () => buildCopilotContext(request, response),
    [request, response],
  );
  const secondaryContext = useMemo(
    () => buildCopilotContext(secondaryRequest, secondaryResponse),
    [secondaryRequest, secondaryResponse],
  );

  const latestAssistant = useMemo(() => {
    if (!active) return null;
    const assistants = active.messages.filter((m) => m.role === "assistant");
    return assistants.at(-1) ?? null;
  }, [active]);

  const visibleQuestions = useMemo(() => {
    if (context.canCompare) return SUGGESTED_QUESTIONS;
    return SUGGESTED_QUESTIONS.filter((q) => q.id !== "compare_companies");
  }, [context.canCompare]);

  const completeDspHref = resolveCompleteDspUrl(context.ticker);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleCancelRequest = useCallback(() => {
    if (!abortControllerRef.current) return;
    userCancelledRef.current = true;
    abortControllerRef.current.abort();
  }, []);

  const respond = useCallback(
    (userText: string, questionId: SuggestedQuestion["id"] | "freeform") => {
      const displayQuestion = userText.trim();
      if (!active || busy || !displayQuestion) return;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      userCancelledRef.current = false;

      const modeConfig = getResearchMode(selectedMode);
      const resolvedMode =
        questionId === "freeform"
          ? modeConfig.copilotMode
          : modeForQuestion(questionId) ?? modeConfig.copilotMode;
      const useBuffettMode =
        questionId === "buffett" ||
        (questionId === "freeform" && Boolean(modeConfig.buffettMode));

      setTyping(true);
      setDraft("");
      setErrorMessage(null);
      setProgressPartialNote(null);
      setLastFailedAttempt(null);
      setProgressStatus("running");
      setProgressStartedAt(Date.now());
      setStreamingHint(`Running ${modeConfig.label} via DSP engines…`);

      const analysePayload =
        response && typeof response === "object"
          ? ((response as { payload?: Record<string, unknown> }).payload ??
            (response as unknown as Record<string, unknown>))
          : null;
      const secondaryPayload =
        secondaryResponse && typeof secondaryResponse === "object"
          ? ((secondaryResponse as { payload?: Record<string, unknown> }).payload ??
            (secondaryResponse as unknown as Record<string, unknown>))
          : null;

      // Keep the displayed user message concise while preserving DSP evidence
      // guardrails on outbound requests without introducing new API fields.
      const outboundMessage = appendEvidenceGuardrails(displayQuestion);

      void api
        .copilotV2Chat(
          {
            message: outboundMessage,
            mode: resolvedMode,
            conversation_id: serverConversationId,
            symbol: context.ticker,
            analysis_id: analysisId ?? response?.analysis_id ?? null,
            symbols: context.ticker
              ? [
                  context.ticker,
                  ...context.comparableTickers.filter(
                    (t) => t.toUpperCase() !== context.ticker?.toUpperCase(),
                  ),
                ]
              : undefined,
            analyse_response: analysePayload,
            secondary_analyse_response: secondaryPayload,
            workspace: "company_workspace",
            buffett_mode: useBuffettMode,
          },
          { token: session?.accessToken, signal: controller.signal },
        )
        .then((payload) => {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          const result = payload.result;
          const answer = result?.answer || "Data unavailable.";
          setStreamingHint(null);
          setLatestCitations(undefined);
          if (result?.conversation_id) {
            const serverId = result.conversation_id;
            setServerIds((current) => ({ ...current, [serverId]: serverId }));
          }
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === active.id
                ? appendExchange(conversation, displayQuestion, answer, {
                    intent: asIntent(result?.intent),
                    ticker: context.ticker,
                    sources: result?.sources,
                    markdown: true,
                    serverConversationId: result?.conversation_id,
                  })
                : conversation,
            ),
          );
          if (result?.conversation_id) {
            setActiveId((id) => (id === active.id ? result.conversation_id! : id));
          }
          if (result?.unavailable) {
            setProgressStatus("partial");
            setProgressPartialNote(
              "Some DSP evidence engines were unavailable for this query. Missing metrics were not fabricated.",
            );
            setLastFailedAttempt({ text: displayQuestion, questionId });
          } else {
            setProgressStatus("completed");
          }
          setTyping(false);
        })
        .catch((err) => {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          setStreamingHint(null);
          setLastFailedAttempt({ text: displayQuestion, questionId });

          if (userCancelledRef.current) {
            setProgressStatus("cancelled");
            setErrorMessage(null);
            setTyping(false);
            return;
          }

          const isTimeout =
            err instanceof ApiClientError &&
            (err.status === 408 || err.status === 504);

          setProgressStatus(isTimeout ? "timeout" : "error");
          setErrorMessage(
            isTimeout
              ? "The DSP research request timed out before returning a response. Your question was preserved — retry when ready."
              : "Unable to reach the DSP research service. Your question was preserved — retry when ready.",
          );
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === active.id
                ? appendExchange(conversation, displayQuestion, "Data unavailable.", {
                    intent: "unknown",
                    ticker: context.ticker,
                    markdown: true,
                  })
                : conversation,
            ),
          );
          setTyping(false);
        });
    },
    [
      active,
      analysisId,
      busy,
      context.comparableTickers,
      context.ticker,
      response,
      secondaryResponse,
      selectedMode,
      serverConversationId,
      session?.accessToken,
    ],
  );

  function handleSuggested(question: SuggestedQuestion) {
    respond(question.label, question.id);
  }

  function handleSend(text: string) {
    respond(text, "freeform");
  }

  function handleCompare() {
    setSelectedMode("compare");
    respond("Compare companies.", "compare_companies");
  }

  function handleRetry() {
    if (!lastFailedAttempt || busy) return;
    respond(lastFailedAttempt.text, lastFailedAttempt.questionId);
  }

  function handleNew() {
    if (busy) return;
    const next = createConversation();
    setConversations((current) => [next, ...current]);
    setActiveId(next.id);
    setDraft("");
    setErrorMessage(null);
    setProgressStatus(null);
    setProgressPartialNote(null);
    setLastFailedAttempt(null);
    setLatestCitations(undefined);
  }

  function handlePinConversation(id: string) {
    setConversations((current) =>
      current.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)),
    );
  }

  function handleRenameConversation(id: string, title: string) {
    const cleaned = title.trim();
    if (!cleaned) return;
    setConversations((current) =>
      current.map((c) => (c.id === id ? { ...c, title: cleaned } : c)),
    );
  }

  async function handleDeleteById(id: string) {
    if (busy) return;
    setDeleting(true);
    const srvId = serverIds[id];
    if (srvId) {
      try {
        await api.copilotHistoryDelete(srvId, {
          token: session?.accessToken,
        });
      } catch {
        // local delete still proceeds
      }
    }
    setConversations((current) => {
      const next = current.filter((c) => c.id !== id);
      return next.length ? next : [createConversation()];
    });
    if (active?.id === id) {
      setActiveId(null);
      setDraft("");
      setErrorMessage(null);
      setProgressStatus(null);
      setProgressPartialNote(null);
      setLastFailedAttempt(null);
      setLatestCitations(undefined);
    }
    setDeleting(false);
  }

  async function handleDeleteActive() {
    if (!active || busy) return;
    await handleDeleteById(active.id);
  }

  function clearResearchContext() {
    if (busy) return;
    setContext({
      ticker: null,
      company: null,
      exchange: null,
      hasSession: false,
      comparableTickers: [],
      canCompare: false,
    });
    setRequest(null);
    setResponse(null);
    setAnalysisId(null);
    setSecondaryRequest(null);
    setSecondaryResponse(null);
    setLatestCitations(undefined);
  }

  function handleExport() {
    if (!active) return;
    const markdown = conversationToMarkdown(active);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = sanitizeConversationFilename(active.title);
      anchor.click();
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  useEffect(() => {
    if (authStatus !== "authenticated") return;
    persistCopilotConversations(conversations);
  }, [conversations, authStatus, persistCopilotConversations]);

  return (
    <div className="mx-auto max-w-[96rem] space-y-5" data-testid="copilot-v2-layout">
      <PageHeader
        title="DSP Research"
        description="Research companies, compare securities, and explore verified financial evidence in one workspace."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={completeDspHref}
              data-testid="header-complete-dsp-analysis"
              className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#c8a24a]/60 bg-[#0f172a] px-3 py-1.5 text-xs font-semibold text-[#f8fafc] transition-colors hover:border-[#c8a24a] hover:bg-[#1e293b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c8a24a]"
            >
              <ShieldCheck className="size-3.5 text-[#c8a24a]" aria-hidden="true" />
              <span>Complete DSP Analysis</span>
            </Link>
            <Button size="sm" variant="secondary" onClick={handleNew} disabled={busy}>
              New research
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleExport}
              disabled={busy || !active}
            >
              Export conversation
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={handleDeleteActive}
              disabled={busy || !active}
            >
              Delete
            </Button>
          </div>
        }
      />

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(13rem,17rem)_minmax(0,1fr)]">
        <aside className="min-w-0 space-y-3" aria-label="Research history and follow-ups">
          <ConversationHistory
            conversations={conversations}
            activeId={active?.id ?? null}
            onSelect={(id) => {
              if (busy) return;
              setActiveId(id);
              setDraft("");
              setErrorMessage(null);
              setProgressStatus(null);
              setProgressPartialNote(null);
              setLastFailedAttempt(null);
              setLatestCitations(undefined);
            }}
            onNew={handleNew}
            onPin={handlePinConversation}
            onRename={handleRenameConversation}
            onDelete={(id) => void handleDeleteById(id)}
          />
          <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <summary className="cursor-pointer text-sm font-medium text-[var(--fg)]">
              Research follow-up ideas
            </summary>
            <div className="mt-3">
              <SuggestedQuestions
                questions={visibleQuestions}
                onSelect={handleSuggested}
                disabled={busy}
              />
            </div>
          </details>
          {memoryNote ? (
            <p className="px-1 text-xs text-[var(--muted)]" data-testid="copilot-memory-note">
              {memoryNote}
            </p>
          ) : null}
        </aside>

        <div className="min-w-0 space-y-4">
          {context.hasSession ? (
            <Alert tone="info" title="Loaded research context">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {context.company ?? context.ticker} ({context.ticker}) — use only for
                  questions about this research session.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={completeDspHref}
                    className="inline-flex min-h-8 items-center rounded-md border border-[#c8a24a]/60 bg-[#0f172a] px-2.5 py-1 text-xs font-medium text-[#f8fafc] hover:border-[#c8a24a]"
                  >
                    Open Complete DSP Analysis
                  </Link>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={clearResearchContext}
                  >
                    Clear context
                  </Button>
                </div>
              </div>
            </Alert>
          ) : null}

          <ChatWindow
            messages={active?.messages ?? []}
            typing={typing}
            draft={draft}
            onDraftChange={setDraft}
            onSend={handleSend}
            disabled={busy}
            ticker={context.ticker}
            modes={resolvedModes}
            selectedMode={selectedMode}
            onSelectMode={setSelectedMode}
            onClearContext={context.hasSession ? clearResearchContext : undefined}
            errorMessage={errorMessage}
            onRetry={lastFailedAttempt ? handleRetry : undefined}
            progressSlot={
              typing ||
              progressStatus === "cancelled" ||
              progressStatus === "partial" ? (
                <ResearchProgress
                  mode={
                    selectedMode === "deep" ||
                    selectedMode === "buffett" ||
                    selectedMode === "dcf"
                      ? "detailed"
                      : "simple"
                  }
                  status={progressStatus ?? "running"}
                  currentActivity={
                    progressStatus === "cancelled"
                      ? "Stopped waiting for DSP Copilot response"
                      : progressStatus === "partial"
                        ? "Partial DSP evidence returned"
                        : streamingHint ?? "Retrieving evidence from DSP engines…"
                  }
                  subjectLabel={context.ticker}
                  startedAt={progressStartedAt}
                  completedSteps={null}
                  totalSteps={null}
                  stages={
                    selectedMode === "deep" ||
                    selectedMode === "buffett" ||
                    selectedMode === "dcf"
                      ? buildDetailedDspStages({
                          status: progressStatus ?? "running",
                          symbol: context.ticker,
                          companyName: context.company,
                          exchange: context.exchange,
                        })
                      : buildSimpleSearchStages({
                          status: progressStatus ?? "running",
                          hasSymbol: Boolean(context.ticker),
                        })
                  }
                  onCancel={typing ? handleCancelRequest : undefined}
                  cancelLabel="Stop waiting"
                  cancellationNote={
                    progressStatus === "cancelled"
                      ? "Stopped waiting and aborted the browser request. Any backend compute already queued may still finish server-side."
                      : "Stops waiting and aborts the browser request."
                  }
                  partialDataNote={progressPartialNote}
                  onRetry={lastFailedAttempt ? handleRetry : undefined}
                  testId="copilot-research-progress"
                />
              ) : null
            }
          />

          <details className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <summary className="cursor-pointer text-sm font-medium text-[var(--fg)]">
              Research evidence and comparison context
            </summary>
            <div className="mt-4 space-y-4">
              {!context.hasSession ? (
                <p className="text-sm text-[var(--muted)]">
                  No saved analysis loaded. Freeform research can use the available backend
                  tools; detailed financial results depend on evidence and engine
                  availability.
                </p>
              ) : null}
              <ResearchContextPanel
                context={context}
                latestAnswer={latestAssistant?.content ?? null}
                latestCitations={latestAssistant?.citations ?? latestCitations}
                onCompare={handleCompare}
              />
              <ComparisonPanel
                primary={primaryContext}
                secondary={secondaryContext}
                available={context.canCompare}
              />
            </div>
          </details>

          <p className="text-xs leading-relaxed text-[var(--muted)]">
            Research and educational information only. Verify source dates, financial inputs,
            and limitations. Missing evidence must not be interpreted as zero or as a
            recommendation.
          </p>
        </div>
      </div>
    </div>
  );
}
