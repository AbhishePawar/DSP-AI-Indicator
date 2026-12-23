"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Search,
  Square,
  XCircle,
} from "lucide-react";
import { useEffect, useId, useState } from "react";

import type {
  ResearchProgressStage,
  ResearchProgressStatus,
  ResearchWorkflowMode,
} from "@/lib/research/researchProgress";

export interface ResearchProgressProps {
  mode: ResearchWorkflowMode;
  status: ResearchProgressStatus;
  currentActivity: string;
  /** Optional subject label (e.g. ticker or company name). */
  subjectLabel?: string | null;
  /** Timestamp (ms) when the active research request started. Used to render real elapsed seconds. */
  startedAt?: number | null;
  /** Optional externally controlled elapsed seconds (overrides internal wall-clock ticker when provided). */
  elapsedSeconds?: number;
  /**
   * Completed steps count ONLY when genuinely known from real execution events.
   * Leave null/undefined to display an honest indeterminate indicator.
   */
  completedSteps?: number | null;
  /**
   * Total steps count ONLY when genuinely known from real execution events.
   * Leave null/undefined to display an honest indeterminate indicator.
   */
  totalSteps?: number | null;
  /** Applicable research workflow stages for expandable inspection. */
  stages?: ResearchProgressStage[];
  /** Whether the activity details panel starts expanded. */
  defaultExpanded?: boolean;
  /** Cancel / stop waiting handler. */
  onCancel?: () => void;
  /** Label for the cancel / stop button (default: "Stop waiting"). */
  cancelLabel?: string;
  /** Truthful operation semantics shown when cancelling or while running. */
  cancellationNote?: string;
  /** Error or timeout message. */
  errorMessage?: string | null;
  /** Partial-data note shown when status === "partial". */
  partialDataNote?: string | null;
  /** Retry handler for error, timeout, cancelled, or partial states. */
  onRetry?: () => void;
  /** Optional test identifier. */
  testId?: string;
  /** Optional extra container classes. */
  className?: string;
}

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}m ${rem}s`;
}

export function ResearchProgress({
  mode,
  status,
  currentActivity,
  subjectLabel,
  startedAt,
  elapsedSeconds: controlledElapsed,
  completedSteps = null,
  totalSteps = null,
  stages = [],
  defaultExpanded = false,
  onCancel,
  cancelLabel = "Stop waiting",
  cancellationNote,
  errorMessage,
  partialDataNote,
  onRetry,
  testId = "research-progress",
  className = "",
}: ResearchProgressProps) {
  const detailsId = useId();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [measuredElapsed, setMeasuredElapsed] = useState(0);

  // Measure real wall-clock elapsed time only while actively running.
  // Never advances stages or fabricates completion percentages.
  useEffect(() => {
    if (typeof controlledElapsed === "number") return;
    if (status !== "running") return;

    const anchor = startedAt ?? Date.now();
    const update = () => {
      setMeasuredElapsed(Math.max(0, Math.floor((Date.now() - anchor) / 1000)));
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [status, startedAt, controlledElapsed]);

  const elapsed =
    typeof controlledElapsed === "number" ? controlledElapsed : measuredElapsed;

  const hasReliableTotal =
    typeof totalSteps === "number" &&
    Number.isFinite(totalSteps) &&
    totalSteps > 0 &&
    typeof completedSteps === "number" &&
    Number.isFinite(completedSteps) &&
    completedSteps >= 0;

  const determinatePercent = hasReliableTotal
    ? Math.max(0, Math.min(100, Math.round((completedSteps / totalSteps) * 100)))
    : null;

  const isRunning = status === "running";
  const isError = status === "error" || status === "timeout";
  const isPartial = status === "partial";
  const isCancelled = status === "cancelled";
  const isCompleted = status === "completed";

  const modeBadgeLabel =
    mode === "detailed" ? "Detailed DSP AI Analysis" : "Simple Search";

  const statusToneClasses = isError
    ? "border-[var(--danger-border)] bg-[var(--danger-bg)]/45"
    : isPartial
      ? "border-[var(--warning-border)] bg-[var(--warning-bg)]/45"
      : isCancelled
        ? "border-[var(--border)] bg-[var(--surface-2)]/70"
        : "border-[var(--border)] bg-[var(--surface)]";

  return (
    <section
      data-testid={testId}
      data-progress-status={status}
      data-progress-mode={mode}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      aria-atomic="false"
      className={`w-full rounded-2xl border p-4 shadow-[var(--shadow-sm)] transition-colors ${statusToneClasses} ${className}`}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                mode === "detailed"
                  ? "border border-[var(--dsp-gold)]/45 bg-[#14243B] text-white"
                  : "bg-[var(--accent-soft)] text-[var(--accent)]"
              }`}
            >
              {mode === "detailed" ? (
                <ShieldCheck
                  className="size-3 text-[var(--dsp-gold)]"
                  aria-hidden="true"
                />
              ) : (
                <Search className="size-3" aria-hidden="true" />
              )}
              <span>{modeBadgeLabel}</span>
            </span>

            {subjectLabel ? (
              <span className="truncate font-mono text-[11px] font-semibold text-[var(--fg)]">
                {subjectLabel}
              </span>
            ) : null}
          </div>

          <div className="mt-2 flex items-center gap-2">
            {isRunning ? (
              <Loader2
                className="size-4 shrink-0 animate-spin text-[var(--accent)]"
                aria-hidden="true"
              />
            ) : isCompleted ? (
              <CheckCircle2
                className="size-4 shrink-0 text-[var(--accent)]"
                aria-hidden="true"
              />
            ) : isPartial ? (
              <AlertTriangle
                className="size-4 shrink-0 text-[var(--warning-fg)]"
                aria-hidden="true"
              />
            ) : isError ? (
              <XCircle
                className="size-4 shrink-0 text-[var(--danger-fg)]"
                aria-hidden="true"
              />
            ) : (
              <Clock
                className="size-4 shrink-0 text-[var(--muted)]"
                aria-hidden="true"
              />
            )}

            <p
              data-testid={`${testId}-activity`}
              className="text-sm font-semibold text-[var(--fg)]"
            >
              {currentActivity}
            </p>
          </div>
        </div>

        {/* Right telemetry: real elapsed seconds + genuine step fraction when known */}
        <div className="flex shrink-0 items-center gap-2">
          <span
            data-testid={`${testId}-elapsed`}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 font-mono text-[11px] font-medium text-[var(--muted)]"
            aria-label={`Elapsed research time ${formatElapsed(elapsed)}`}
          >
            <Clock className="size-3" aria-hidden="true" />
            <span>{formatElapsed(elapsed)}</span>
          </span>

          {hasReliableTotal ? (
            <span
              data-testid={`${testId}-steps`}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 font-mono text-[11px] font-semibold text-[var(--accent)]"
            >
              {completedSteps}/{totalSteps} steps
            </span>
          ) : isRunning ? (
            <span
              data-testid={`${testId}-steps`}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 font-mono text-[11px] text-[var(--muted)]"
            >
              Live
            </span>
          ) : null}
        </div>
      </div>

      {/* Animated teal progress bar (indeterminate when total is unknown) */}
      <div className="mt-3">
        <div
          role="progressbar"
          aria-label={currentActivity}
          aria-valuemin={0}
          aria-valuemax={hasReliableTotal ? 100 : undefined}
          aria-valuenow={
            isCompleted
              ? 100
              : determinatePercent !== null
                ? determinatePercent
                : undefined
          }
          aria-valuetext={
            isRunning
              ? hasReliableTotal
                ? `${completedSteps} of ${totalSteps} steps completed (${formatElapsed(elapsed)} elapsed)`
                : `In progress (${formatElapsed(elapsed)} elapsed)`
              : status
          }
          data-testid={`${testId}-bar`}
          data-indeterminate={isRunning && !hasReliableTotal ? "true" : "false"}
          className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--surface-2)]"
        >
          {isRunning && !hasReliableTotal ? (
            <div
              className="dsp-progress-indeterminate h-full rounded-full bg-gradient-to-r from-[var(--accent)] via-[#2dd4bf] to-[var(--dsp-gold)]"
            />
          ) : isRunning && determinatePercent !== null ? (
            <div
              className="h-full rounded-full bg-gradient-to-r from-[var(--accent)] to-[#2dd4bf] transition-[width] duration-300 ease-out motion-reduce:transition-none"
              style={{ width: `${Math.max(4, determinatePercent)}%` }}
            />
          ) : isCompleted ? (
            <div className="h-full w-full rounded-full bg-[var(--accent)]" />
          ) : isPartial ? (
            <div className="h-full w-3/4 rounded-full bg-[var(--dsp-gold)]" />
          ) : isError ? (
            <div className="h-full w-full rounded-full bg-[var(--danger-fg)]/70" />
          ) : (
            <div className="h-full w-1/3 rounded-full bg-[var(--muted)]/45" />
          )}
        </div>
      </div>

      {/* Contextual error / partial-data / cancellation explanation */}
      {isError && errorMessage ? (
        <p
          data-testid={`${testId}-error`}
          className="mt-2.5 text-xs leading-relaxed text-[var(--danger-fg)]"
        >
          {errorMessage}
        </p>
      ) : null}

      {isPartial && partialDataNote ? (
        <p
          data-testid={`${testId}-partial`}
          className="mt-2.5 text-xs leading-relaxed text-[var(--warning-fg)]"
        >
          {partialDataNote}
        </p>
      ) : null}

      {cancellationNote && (isRunning || isCancelled) ? (
        <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--muted)]">
          {cancellationNote}
        </p>
      ) : null}

      {/* Action footer: expandable details toggle + truthful cancel / retry controls */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/70 pt-2.5">
        {stages.length > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            aria-controls={detailsId}
            data-testid={`${testId}-toggle`}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {expanded ? (
              <ChevronUp className="size-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="size-3.5" aria-hidden="true" />
            )}
            <span>
              {expanded ? "Hide research activity" : "View research activity"}
            </span>
          </button>
        ) : (
          <span className="text-[11px] text-[var(--muted)]">
            {isRunning && !hasReliableTotal
              ? "Awaiting verified server response"
              : null}
          </span>
        )}

        <div className="flex items-center gap-2">
          {isRunning && onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              data-testid={`${testId}-cancel`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-fg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <Square className="size-3 fill-current" aria-hidden="true" />
              <span>{cancelLabel}</span>
            </button>
          ) : null}

          {(isError || isCancelled || isPartial) && onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              data-testid={`${testId}-retry`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Expandable research activity details */}
      {expanded && stages.length > 0 ? (
        <div
          id={detailsId}
          data-testid={`${testId}-details`}
          className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/65 p-3"
        >
          <ol className="space-y-2">
            {stages.map((stage) => (
              <li
                key={stage.id}
                data-stage-id={stage.id}
                data-stage-status={stage.status}
                className="flex items-start gap-2.5 text-xs"
              >
                <span className="mt-0.5 shrink-0" aria-hidden="true">
                  {stage.status === "completed" ? (
                    <CheckCircle2 className="size-3.5 text-[var(--accent)]" />
                  ) : stage.status === "active" ? (
                    <Loader2 className="size-3.5 animate-spin text-[var(--accent)]" />
                  ) : stage.status === "error" ? (
                    <XCircle className="size-3.5 text-[var(--danger-fg)]" />
                  ) : (
                    <span className="mt-1 block size-2 rounded-full border border-[var(--muted)]/60" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`font-medium ${
                        stage.status === "completed" || stage.status === "active"
                          ? "text-[var(--fg)]"
                          : stage.status === "error"
                            ? "text-[var(--danger-fg)]"
                            : "text-[var(--muted)]"
                      }`}
                    >
                      {stage.label}
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--muted)]">
                      {stage.status === "completed"
                        ? "Done"
                        : stage.status === "active"
                          ? "Active"
                          : stage.status === "error"
                            ? "Blocked"
                            : stage.status === "skipped"
                              ? "Skipped"
                              : "Queued"}
                    </span>
                  </div>
                  {stage.detail ? (
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                      {stage.detail}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
