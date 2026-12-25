"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "accent"
  | "ghost"
  | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--primary)] text-[var(--on-primary)] border border-transparent hover:opacity-92 focus-visible:ring-[var(--primary)]",
  accent:
    "bg-[var(--secondary-brand)] text-[var(--on-secondary)] border border-transparent hover:opacity-92 focus-visible:ring-[var(--secondary-brand)]",
  secondary:
    "border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] focus-visible:ring-[var(--secondary-brand)]",
  ghost:
    "border border-transparent text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-low)] hover:text-[var(--on-surface)] focus-visible:ring-[var(--secondary-brand)]",
  danger:
    "bg-[var(--error-container)] text-[var(--on-error-container)] border border-[var(--error)]/30 hover:opacity-92 focus-visible:ring-[var(--error)]",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 py-1.5 text-xs",
  md: "min-h-10 px-4 py-2 text-sm",
  lg: "min-h-11 px-5 py-2.5 text-sm",
};

const ICON_SIZES: Record<ButtonSize, string> = {
  sm: "size-9",
  md: "size-10",
  lg: "size-11",
};

/**
 * Canonical `button-primary` & `button-with-icon` primitive.
 * Enforces 8px corner radius, 120ms ease-out transitions, and accessible focus rings.
 */
export function Button({
  variant = "primary",
  size = "md",
  icon,
  iconRight,
  className = "",
  children,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  iconRight?: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      data-primitive={icon || iconRight ? "button-with-icon" : "button-primary"}
      className={`inline-flex items-center justify-center gap-2 rounded-[8px] font-medium transition-all duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...props}
      type={type}
    >
      {icon ? <span className="inline-flex shrink-0">{icon}</span> : null}
      <span>{children}</span>
      {iconRight ? <span className="inline-flex shrink-0">{iconRight}</span> : null}
    </button>
  );
}

/**
 * Canonical `button-icon` primitive for icon-only toolbar and navigation actions.
 * Always requires an accessible `aria-label`.
 */
export function IconButton({
  variant = "secondary",
  size = "md",
  className = "",
  children,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  "aria-label": string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}) {
  return (
    <button
      data-primitive="button-icon"
      className={`inline-flex shrink-0 items-center justify-center rounded-[8px] transition-all duration-[120ms] ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--background)] disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${ICON_SIZES[size]} ${className}`}
      {...props}
      type={type}
    >
      {children}
    </button>
  );
}
