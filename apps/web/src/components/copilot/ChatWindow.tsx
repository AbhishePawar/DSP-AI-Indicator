"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, RotateCcw, Send, X } from "lucide-react";

import { ResearchProgress } from "@/components/research/ResearchProgress";
import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import type { CopilotMessage } from "@/lib/copilot/types";
import {
  extractCandidateSymbol,
  resolveCompleteDspUrl,
  type ResearchModeId,
  type ResolvedResearchMode,
} from "@/lib/copilot/researchModes";
import { buildSimpleSearchStages } from "@/lib/research/researchProgress";
import { MessageBubble } from "./MessageBubble";
import { ResearchPromptLibrary } from "./ResearchPromptLibrary";

export function ChatWindow({
  messages,
  typing,
  draft,
  onDraftChange,
  onSend,
  disabled,
  ticker,
  modes,
  selectedMode,
  onSelectMode,
  onClearContext,
  errorMessage,
  onRetry,
  progressSlot,
}: {
  messages: CopilotMessage[];
  typing: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text: string) => void;
  disabled?: boolean;
  ticker?: string | null;
  modes?: readonly ResolvedResearchMode[];
  selectedMode?: ResearchModeId;
  onSelectMode?: (mode: ResearchModeId) => void;
  onClearContext?: () => void;
  errorMessage?: string | null;
  onRetry?: () => void;
  progressSlot?: ReactNode;
}) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const hasUserQuestion = messages.some((message) => message.role === "user");

  useEffect(() => {
    if (hasUserQuestion || typing) {
      endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
    }
  }, [messages, typing, hasUserQuestion]);

  const candidateSymbol = ticker?.trim() || extractCandidateSymbol(draft);
  const completeDspHref = resolveCompleteDspUrl(candidateSymbol);
  const activeModeObj = modes?.find((m) => m.id === selectedMode);

  function submitCurrentDraft() {
    const text = draft.trim();
    if (!text || disabled || typing) return;
    onSend(text);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    submitCurrentDraft();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      submitCurrentDraft();
    }
  }

  return (
    <Card className="flex min-h-[28rem] flex-col">
      <CardHeader
        title="Research conversation"
        description="Existing DSP research engines · Evidence and limitations"
      />
      <CardBody className="flex flex-1 flex-col gap-4">
        {!hasUserQuestion && !typing ? (
          <ResearchPromptLibrary
            disabled={disabled}
            activeTicker={ticker}
            onChoose={(prompt, suggestedMode) => {
              if (suggestedMode && onSelectMode) {
                onSelectMode(suggestedMode);
              }
              onDraftChange(prompt);
              composerRef.current?.focus();
            }}
          />
        ) : null}

        <div
          className="max-h-[min(65vh,48rem)] flex-1 space-y-3 overflow-y-auto pr-1"
          aria-live="polite"
          aria-label="Copilot messages"
        >
          {messages.map((message) => (
            <MessageBubble key={message.id} message={message} ticker={ticker} />
          ))}
          {progressSlot ? (
            progressSlot
          ) : typing ? (
            <ResearchProgress
              mode="simple"
              status="running"
              currentActivity="Retrieving grounded evidence from DSP research engines…"
              subjectLabel={ticker}
              stages={buildSimpleSearchStages({
                status: "running",
                hasSymbol: Boolean(ticker),
              })}
              testId="copilot-research-progress"
            />
          ) : null}
          {errorMessage ? (
            <div
              role="alert"
              data-testid="copilot-error-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-fg)]"
            >
              <span>{errorMessage}</span>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={disabled || typing}
                  className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-[var(--danger-border)] bg-transparent px-2.5 py-1 text-xs font-medium text-[var(--danger-fg)] hover:bg-black/10 focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              ) : null}
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          data-testid="research-composer-form"
          className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4"
        >
          {/* Strict two-mode execution bar (G05D) + collapsible specialized lenses */}
          {modes && modes.length > 0 ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Research execution mode"
                  className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-1"
                >
                  <button
                    type="button"
                    data-testid="copilot-mode-simple-search"
                    aria-pressed={selectedMode !== "complete_dsp"}
                    onClick={() => {
                      if (onSelectMode) onSelectMode("custom");
                    }}
                    className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-sm)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  >
                    <span>Simple Search</span>
                  </button>
                  <Link
                    href={completeDspHref}
                    data-testid="composer-mode-complete-dsp"
                    title="Authoritative full DSP AI Indicator Analysis Protocol across all pillars."
                    className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold text-[var(--fg)] transition-colors hover:text-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  >
                    <span>Detailed DSP AI Analysis</span>
                    <ArrowRight className="size-3 text-[var(--dsp-gold-text)]" aria-hidden="true" />
                  </Link>
                </div>

                {activeModeObj && activeModeObj.id !== "custom" ? (
                  <span
                    data-testid="active-mode-description"
                    className="text-[11px] text-[var(--muted)]"
                  >
                    Focus lens: {activeModeObj.label}
                  </span>
                ) : null}
              </div>

              <details className="rounded-lg border border-[var(--border)]/70 bg-[var(--surface-2)]/40 px-2.5 py-1.5">
                <summary className="cursor-pointer select-none text-[11px] font-medium text-[var(--muted)] hover:text-[var(--fg)]">
                  Specialized analytical lenses (optional)
                </summary>
                <div
                  role="group"
                  aria-label="Research modes"
                  className="mt-2 flex flex-wrap items-center gap-1.5"
                >
                  {modes
                    .filter((m) => m.kind !== "navigate_analysis")
                    .map((mode) => {
                      const isSelected = selectedMode === mode.id;
                      const isDisabled = disabled || typing || !mode.available;

                      return (
                        <button
                          key={mode.id}
                          type="button"
                          data-testid={`composer-mode-${mode.id}`}
                          aria-pressed={mode.available ? isSelected : undefined}
                          aria-disabled={!mode.available ? "true" : undefined}
                          disabled={isDisabled}
                          title={mode.available ? mode.description : mode.unavailableReason}
                          onClick={() => {
                            if (mode.available && onSelectMode) {
                              onSelectMode(mode.id);
                            }
                          }}
                          className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 ${
                            !mode.available
                              ? "cursor-not-allowed border-[var(--border)]/60 bg-transparent text-[var(--muted)]/60"
                              : isSelected
                                ? "border-[#c8a24a]/70 bg-[var(--surface-2)] text-[var(--fg)]"
                                : "border-[var(--border)] bg-transparent text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg)]"
                          }`}
                        >
                          <span>{mode.shortLabel}</span>
                          {mode.statusLabel ? (
                            <span className="text-[10px] font-normal text-[var(--muted)]">
                              · {mode.statusLabel}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                </div>
              </details>
            </div>
          ) : null}

          {/* Loaded security context strip */}
          {ticker ? (
            <div
              data-testid="composer-security-context"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)]/60 px-3 py-1.5 text-xs"
            >
              <span className="text-[var(--muted)]">
                Loaded research context:{" "}
                <strong className="font-mono text-[var(--fg)]">{ticker}</strong>. Verify
                that your question refers to the intended security.
              </span>
              <div className="flex items-center gap-2">
                <Link
                  href={resolveCompleteDspUrl(ticker)}
                  className="whitespace-nowrap font-medium text-[#c8a24a] hover:underline"
                >
                  Open Complete DSP
                </Link>
                {onClearContext ? (
                  <button
                    type="button"
                    onClick={onClearContext}
                    disabled={disabled || typing}
                    aria-label="Clear security context"
                    className="inline-flex min-h-7 items-center gap-1 whitespace-nowrap rounded border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--muted)] hover:text-[var(--fg)] focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
                  >
                    <X className="size-3" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          <textarea
            ref={composerRef}
            rows={hasUserQuestion ? 3 : 4}
            className="w-full resize-y rounded-lg bg-transparent p-2 text-sm leading-relaxed text-[var(--fg)] placeholder:text-[var(--muted)] focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask about a company, compare securities, or investigate a financial metric…"
            aria-label="Copilot message"
            disabled={disabled || typing}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)]/70 pt-2.5">
            <span className="text-xs text-[var(--muted)]">
              Evidence guardrails applied automatically · Enter to send, Shift+Enter for new line
            </span>
            <Button
              type="submit"
              disabled={disabled || typing || !draft.trim()}
              className="min-h-10 gap-1.5 whitespace-nowrap"
            >
              <Send className="size-3.5" aria-hidden="true" />
              <span>Send</span>
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
