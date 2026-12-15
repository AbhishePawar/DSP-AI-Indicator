export const DATA_UNAVAILABLE = "Data unavailable.";

export type RiSectionId =
  | "performance"
  | "timeline"
  | "calibration"
  | "insights";

export type RiWindowMonths = 6 | 12 | 24 | 36;

export const RI_SECTIONS: Array<{
  id: RiSectionId;
  label: string;
  description: string;
}> = [
  {
    id: "performance",
    label: "Performance",
    description: "Recommendation & IV accuracy over holding horizon",
  },
  {
    id: "timeline",
    label: "Timeline",
    description: "Immutable snapshot ledger & evolution",
  },
  {
    id: "calibration",
    label: "Calibration",
    description: "Confidence bucket accuracy & drift",
  },
  {
    id: "insights",
    label: "Insights",
    description: "Best/worst performers, coverage gaps, sector stats",
  },
];

export const RI_WINDOWS: RiWindowMonths[] = [6, 12, 24, 36];

const VALID_SECTIONS = new Set<string>(RI_SECTIONS.map((s) => s.id));
const VALID_WINDOWS = new Set<number>(RI_WINDOWS);

export function asRiSectionId(
  value: string | null | undefined,
): RiSectionId {
  return typeof value === "string" && VALID_SECTIONS.has(value)
    ? (value as RiSectionId)
    : "performance";
}

export function asRiWindow(
  value: string | number | null | undefined,
): RiWindowMonths {
  const num = typeof value === "number" ? value : Number(value);
  return VALID_WINDOWS.has(num) ? (num as RiWindowMonths) : 12;
}

export function displayMetric(value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return DATA_UNAVAILABLE;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return DATA_UNAVAILABLE;
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  return String(value);
}

export function displayText(value: unknown): string {
  if (value === null || value === undefined) return DATA_UNAVAILABLE;
  const s = String(value).trim();
  return s || DATA_UNAVAILABLE;
}
