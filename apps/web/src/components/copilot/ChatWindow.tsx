"use client";

import { FormEvent, useEffect, useRef } from "react";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import type { CopilotMessage } from "@/lib/copilot/types";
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
}: {
  messages: CopilotMessage[];
  typing: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: (text: string) => void;
  disabled?: boolean;
  ticker?: string | null;
}) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const hasUserQuestion = messages.some((message) => message.role === "user");

  useEffect(() => {
    if (hasUserQuestion || typing) endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [messages, typing, hasUserQuestion]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || disabled || typing) return;
    onSend(text);
  }

  return (
    <Card className="flex min-h-[28rem] flex-col">
      <CardHeader
        title="Research conversation"
        description="Existing DSP research engines • Evidence and limitations"
      />
      <CardBody className="flex flex-1 flex-col gap-4">
        {!hasUserQuestion && !typing ? (
          <ResearchPromptLibrary
            disabled={disabled}
            onChoose={(prompt) => {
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
          {typing ? (
            <div className="text-sm text-[var(--muted)]" role="status">
              Copilot is preparing an answer…
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
          {ticker ? <p className="text-xs text-[var(--muted)]">Loaded research context: {ticker}. Verify that your question refers to the intended security.</p> : null}
          <textarea
            ref={composerRef}
            rows={4}
            className="w-full resize-y rounded-lg bg-transparent p-2 text-sm text-[var(--fg)] placeholder:text-[var(--muted)] focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder="Ask about a company, compare securities, or investigate a financial metric…"
            aria-label="Copilot message"
            disabled={disabled || typing}
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--muted)]">Review the question before submitting.</span>
            <Button type="submit" disabled={disabled || typing || !draft.trim()}>
              Send
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
