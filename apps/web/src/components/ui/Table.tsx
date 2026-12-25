import type { HTMLAttributes, ReactNode, TdHTMLAttributes } from "react";

export type TableVariant = "standard" | "interactive" | "selectable";

/**
 * Canonical DSP Financial Table primitive covering `table-standard`,
 * `table-interactive`, and `table-selectable` with 1px hairline borders,
 * uppercase tracking headers, and Source Code Pro tabular numerals for numeric cells.
 */
export function Table({
  headers,
  numericColumns,
  children,
  caption,
  variant = "standard",
  className = "",
}: {
  headers: string[];
  numericColumns?: number[];
  children: ReactNode;
  caption?: string;
  variant?: TableVariant;
  className?: string;
}) {
  const numericSet = new Set(numericColumns ?? []);
  return (
    <div
      data-primitive={`table-${variant}`}
      className={`overflow-x-auto rounded-[12px] border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] ${className}`}
    >
      <table className="w-full min-w-[20rem] border-collapse text-left text-sm">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr className="border-b border-[var(--outline-variant)] bg-[var(--surface-container-low)] text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--on-surface-variant)]">
            {headers.map((h, idx) => (
              <th
                key={`${h}-${idx}`}
                scope="col"
                className={`px-3.5 py-2.5 font-semibold whitespace-nowrap ${
                  numericSet.has(idx) ? "text-right" : "text-left"
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--outline-variant)]/70">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function Tr({
  children,
  interactive = false,
  selected = false,
  className = "",
  ...props
}: HTMLAttributes<HTMLTableRowElement> & {
  children: ReactNode;
  interactive?: boolean;
  selected?: boolean;
}) {
  return (
    <tr
      aria-selected={selected ? true : undefined}
      className={`border-b border-[var(--outline-variant)]/70 last:border-0 transition-colors duration-[120ms] ease-out ${
        selected
          ? "bg-[var(--secondary-container)]/35"
          : interactive
            ? "hover:bg-[var(--surface-container-low)] cursor-pointer"
            : ""
      } ${className}`}
      {...props}
    >
      {children}
    </tr>
  );
}

export function Td({
  children,
  numeric = false,
  className = "",
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & {
  children: ReactNode;
  numeric?: boolean;
}) {
  return (
    <td
      className={`px-3.5 py-2.5 align-middle text-[var(--on-surface)] ${
        numeric ? "font-mono text-right tabular-nums whitespace-nowrap" : ""
      } ${className}`}
      {...props}
    >
      {children}
    </td>
  );
}

/** Semantic tabular-nums cell for INR values, ratios, percentages, and deltas. */
export function FinancialCell({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: "default" | "positive" | "negative" | "muted";
  className?: string;
}) {
  const toneClass =
    tone === "positive"
      ? "text-[var(--secondary-brand)] font-semibold"
      : tone === "negative"
        ? "text-[var(--error)] font-semibold"
        : tone === "muted"
          ? "text-[var(--on-surface-variant)]"
          : "text-[var(--on-surface)]";
  return (
    <td
      className={`px-3.5 py-2.5 align-middle font-mono text-right text-[13px] tabular-nums whitespace-nowrap ${toneClass} ${className}`}
    >
      {children}
    </td>
  );
}
