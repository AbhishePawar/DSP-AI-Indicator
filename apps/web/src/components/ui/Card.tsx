import type { HTMLAttributes, ReactNode } from "react";

export type CardVariant =
  | "default"
  | "elevated"
  | "action"
  | "interactive"
  | "interactive-2";

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default:
    "border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]",
  elevated:
    "border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] shadow-[var(--shadow-md)]",
  action:
    "border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] shadow-[var(--shadow-sm)]",
  interactive:
    "border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] transition-all duration-[120ms] ease-out hover:border-[var(--secondary-brand)]/50 hover:shadow-[var(--shadow-md)] cursor-pointer",
  "interactive-2":
    "border border-[var(--outline-variant)] bg-[var(--surface-container-low)] transition-all duration-[120ms] ease-out hover:border-[var(--primary)]/40 hover:bg-[var(--surface-container-lowest)] cursor-pointer",
};

/**
 * Canonical DSP Card primitive covering `card-elevated`, `card-action`,
 * `card-interactive`, and `card-interactive-2` with 12px corner radius and 1px hairline borders.
 */
export function Card({
  children,
  variant = "default",
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  variant?: CardVariant;
}) {
  return (
    <div
      data-primitive={variant === "default" ? "card-elevated" : `card-${variant}`}
      className={`rounded-[12px] ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  className = "",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex items-start justify-between gap-3 border-b border-[var(--outline-variant)] px-5 py-4 ${className}`}
    >
      <div className="min-w-0">
        <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight text-[var(--on-surface)]">
          {title}
        </h3>
        {description ? (
          <p className="mt-0.5 text-sm text-[var(--on-surface-variant)]">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function CardBody({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`px-5 py-4 ${className}`}>{children}</div>;
}

export function CardFooter({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 border-t border-[var(--outline-variant)] bg-[var(--surface-container-low)]/50 px-5 py-3 rounded-b-[12px] ${className}`}
    >
      {children}
    </div>
  );
}
