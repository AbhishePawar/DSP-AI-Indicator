import type { InputHTMLAttributes, ReactNode } from "react";

/**
 * Canonical `input-field-text` and `input-field-icon` primitive.
 * Enforces 8px corner radius, 1px hairline border, 120ms ease-out focus transitions,
 * and optional leading/trailing icons, label, helper text, and error messaging.
 */
export function Input({
  className = "",
  label,
  helperText,
  error,
  leftIcon,
  rightIcon,
  id,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}) {
  const hasIcons = Boolean(leftIcon || rightIcon);
  const inputElement = (
    <div className={hasIcons ? "relative flex items-center" : undefined}>
      {leftIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 inline-flex items-center text-[var(--on-surface-variant)]"
        >
          {leftIcon}
        </span>
      ) : null}
      <input
        id={id}
        data-primitive={hasIcons ? "input-field-icon" : "input-field-text"}
        aria-invalid={error ? true : undefined}
        className={`w-full min-h-10 rounded-[8px] border bg-[var(--surface-container-lowest)] py-2 text-sm text-[var(--on-surface)] outline-none transition-colors duration-[120ms] ease-out placeholder:text-[var(--on-surface-variant)]/75 focus-visible:border-[var(--secondary-brand)] focus-visible:ring-2 focus-visible:ring-[var(--secondary-brand)]/25 disabled:cursor-not-allowed disabled:opacity-50 ${
          error ? "border-[var(--error)]" : "border-[var(--outline-variant)]"
        } ${leftIcon ? "pl-9" : "px-3"} ${rightIcon ? "pr-9" : "px-3"} ${className}`}
        {...props}
      />
      {rightIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 inline-flex items-center text-[var(--on-surface-variant)]"
        >
          {rightIcon}
        </span>
      ) : null}
    </div>
  );

  if (!label && !helperText && !error) {
    return inputElement;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label
          htmlFor={id}
          className="text-xs font-medium tracking-[0.02em] text-[var(--on-surface)]"
        >
          {label}
        </label>
      ) : null}
      {inputElement}
      {error ? (
        <p className="text-xs text-[var(--error)]" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-xs text-[var(--on-surface-variant)]">{helperText}</p>
      ) : null}
    </div>
  );
}
