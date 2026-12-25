/** Classname merge helper for conditional Tailwind & token classes. */

type ClassValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Record<string, boolean | null | undefined>
  | ClassValue[];

export function cn(...inputs: ClassValue[]): string {
  const classes: string[] = [];

  const append = (value: ClassValue): void => {
    if (!value) return;
    if (typeof value === "string" || typeof value === "number") {
      const trimmed = String(value).trim();
      if (trimmed) classes.push(trimmed);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) append(item);
      return;
    }
    if (typeof value === "object") {
      for (const [key, enabled] of Object.entries(value)) {
        if (enabled && key.trim()) classes.push(key.trim());
      }
    }
  };

  for (const input of inputs) append(input);
  return classes.join(" ");
}

const IN_INT_FMT = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const IN_DEC_FMT = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format a numeric value using Indian numbering system (lakhs/crores grouping). */
export function formatIndianNumber(
  value: number | null | undefined,
  decimals = 0,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (decimals === 0) return IN_INT_FMT.format(value);
  if (decimals === 2) return IN_DEC_FMT.format(value);
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Format a rupee value in INR (`₹`) with Indian digit grouping. */
export function formatInr(
  value: number | null | undefined,
  decimals = 2,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  const sign = value < 0 ? "-" : "";
  return `${sign}₹${formatIndianNumber(Math.abs(value), decimals)}`;
}

/** Format a rupee value in Crores (`₹X,XX,XXX Cr`) with Indian digit grouping. */
export function formatInrCrores(
  valueInCrores: number | null | undefined,
  decimals = 0,
): string {
  if (
    valueInCrores === null ||
    valueInCrores === undefined ||
    !Number.isFinite(valueInCrores)
  ) {
    return "—";
  }
  const sign = valueInCrores < 0 ? "-" : "";
  return `${sign}₹${formatIndianNumber(Math.abs(valueInCrores), decimals)} Cr`;
}

