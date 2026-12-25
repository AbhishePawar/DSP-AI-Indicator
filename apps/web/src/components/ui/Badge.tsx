import type { ReactNode } from "react";

export type BadgeTone =
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "accent"
  | "primary"
  | "gold";

const TONES: Record<BadgeTone, string> = {
  neutral:
    "bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] border border-[var(--outline-variant)]",
  success:
    "bg-[var(--secondary-container)] text-[var(--on-secondary-container)] border border-[var(--secondary-brand)]/20",
  warning:
    "bg-[var(--tertiary-container)] text-[var(--on-tertiary-container)] border border-[var(--tertiary)]/25",
  danger:
    "bg-[var(--error-container)] text-[var(--on-error-container)] border border-[var(--error)]/25",
  accent:
    "bg-[var(--secondary-container)] text-[var(--on-secondary-container)] border border-[var(--secondary-brand)]/20",
  primary:
    "bg-[var(--primary)] text-[var(--on-primary)] border border-transparent",
  gold:
    "bg-[var(--tertiary-container)] text-[var(--on-tertiary-container)] border border-[var(--tertiary)]/30",
};

const DOT_COLORS: Record<BadgeTone, string> = {
  neutral: "bg-[var(--outline)]",
  success: "bg-[var(--secondary-brand)]",
  warning: "bg-[var(--tertiary)]",
  danger: "bg-[var(--error)]",
  accent: "bg-[var(--secondary-brand)]",
  primary: "bg-[var(--on-primary)]",
  gold: "bg-[var(--tertiary)]",
};

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 text-xs font-medium tracking-[0.02em] transition-colors duration-[120ms] ease-out ${TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * Canonical `badge-numeric` primitive for counts, Health Scores, and metric chips.
 * Uses Source Code Pro (`font-mono`) with `tabular-nums` and full pill radius.
 */
export function BadgeNumeric({
  value,
  tone = "accent",
  prefix,
  suffix,
  className = "",
}: {
  value: number | string;
  tone?: BadgeTone;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  return (
    <span
      data-primitive="badge-numeric"
      className={`inline-flex items-center justify-center rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums leading-none transition-colors duration-[120ms] ease-out ${TONES[tone]} ${className}`}
    >
      {prefix ? <span className="mr-0.5">{prefix}</span> : null}
      {value}
      {suffix ? <span className="ml-0.5 opacity-80">{suffix}</span> : null}
    </span>
  );
}

/**
 * Canonical `badge-dot` primitive for verification/status indicators (e.g. Verified Evidence Only).
 */
export function BadgeDot({
  label,
  tone = "success",
  pulse = false,
  className = "",
}: {
  label?: ReactNode;
  tone?: BadgeTone;
  pulse?: boolean;
  className?: string;
}) {
  if (!label) {
    return (
      <span
        data-primitive="badge-dot"
        className={`inline-block size-2 rounded-full ${DOT_COLORS[tone]} ${pulse ? "animate-pulse" : ""} ${className}`}
        aria-hidden="true"
      />
    );
  }
  return (
    <span
      data-primitive="badge-dot"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium leading-none transition-colors duration-[120ms] ease-out ${TONES[tone]} ${className}`}
    >
      <span
        className={`size-1.5 shrink-0 rounded-full ${DOT_COLORS[tone]} ${pulse ? "animate-pulse" : ""}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
