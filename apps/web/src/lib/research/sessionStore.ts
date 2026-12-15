import type { AnalyseRequest, AnalyseResponse } from "@/lib/api/compositionTypes";

export type ResearchSession = {
  ticker: string;
  exchange: string | null;
  company: string | null;
  analysedAt: string;
  request: AnalyseRequest;
  response: AnalyseResponse;
};

const STORAGE_KEY = "dsp.researchSession.v1";

let memorySession: ResearchSession | null = null;

export function saveResearchSession(session: ResearchSession): void {
  memorySession = session;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* ignore storage quota */
  }
}

export function loadResearchSession(ticker?: string): ResearchSession | null {
  let current = memorySession;
  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ResearchSession;
        if (parsed && typeof parsed.ticker === "string") {
          current = parsed;
          memorySession = parsed;
        }
      }
    } catch {
      /* ignore parse error */
    }
  }
  if (!current) return null;
  if (ticker) {
    return current.ticker.trim().toUpperCase() === ticker.trim().toUpperCase()
      ? current
      : null;
  }
  return current;
}

export function clearResearchSession(): void {
  memorySession = null;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
