/** Safe text & export security helpers — presentation only (no business logic). */

/** Escape HTML entities for safe insertion into HTML text and attribute contexts. */
export function escapeHtml(input: unknown): string {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

/**
 * Restrictive Content-Security-Policy meta tag embedded into exported standalone
 * HTML documents so downloaded/printed files cannot execute scripts, submit forms,
 * or load external resources.
 */
export const EXPORT_HTML_CSP_META =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\';"/>';

/**
 * Strictly matches legitimate finite numeric financial literals — including
 * signed negative/positive values, international thousands grouping (1,234,567.89),
 * Indian lakh/crore grouping (1,23,456.78 / 12,34,56,789.50), decimals, and
 * percentages — with no leading whitespace, control characters, or formula operators.
 */
const SAFE_NUMERIC_CSV_RE =
  /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)(?:\.\d+)?%?$/;

/**
 * Matches spreadsheet formula triggers at the start of a cell, including:
 *  - ASCII control characters (tab, CR, LF, NUL, C0/DEL)
 *  - ASCII formula prefixes (=, +, -, @)
 *  - Full-width Unicode formula prefixes (＝, ＋, －, ＠)
 *  - Any of the above preceded by ASCII/Unicode whitespace, control chars, or
 *    zero-width/BOM formatting characters.
 */
const CSV_FORMULA_TRIGGER_RE =
  /^(?:[\t\r\u0000-\u001F\u007F]|[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[\s\u0000-\u001F\u007F\u200B-\u200F\uFEFF]+[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/;

/**
 * Safely encode a single CSV cell per RFC 4180 while preventing spreadsheet
 * formula injection (DDE / Excel / LibreOffice / Google Sheets).
 *
 * Preserves legitimate numeric financial values (e.g. "-12.5", "-1,234.56",
 * "-1,23,456.78", "1,23,456.78", "-12.5%", "+8.25%") without mangling them.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const needsNeutralization =
    raw.length > 0 &&
    !SAFE_NUMERIC_CSV_RE.test(raw) &&
    CSV_FORMULA_TRIGGER_RE.test(raw);
  // Strip NUL bytes after checking for control-character triggers so NUL-padded
  // formulas (e.g. "\u0000=1+1") are both neutralized and free of NUL truncation.
  const withoutNul = raw.replace(/\u0000/g, "");
  const safe = needsNeutralization ? `'${withoutNul}` : withoutNul;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** Strip control characters that can confuse logs or downloads. */
export function sanitizePlainText(input: string, maxLen = 50_000): string {
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, maxLen);
}

/**
 * Validate a download filename: strips ASCII control characters, zero-width and
 * Unicode bidirectional override characters (e.g. RLO U+202E), path separators,
 * traversal segments, and leading/trailing dots or whitespace.
 */
export function safeDownloadFilename(name: string, fallback = "dsp-export.txt"): string {
  const cleaned = String(name ?? "")
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/g, "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\.\./g, "_")
    .replace(/_+/g, "_")
    .replace(/^[\s.]+|[\s.]+$/g, "");
  if (!cleaned || /^_+$/.test(cleaned)) return fallback;
  return cleaned.slice(0, 180);
}

/**
 * Reject dangerous or obfuscated URLs (javascript:, data:, vbscript:,
 * protocol-relative //, or control-character-padded schemes) in user/API links.
 */
export function isSafeHref(href: string): boolean {
  if (typeof href !== "string") return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  const normalized = trimmed
    .replace(/[\u0000-\u0020\u007F]+/g, "")
    .toLowerCase();
  if (
    normalized.startsWith("javascript:") ||
    normalized.startsWith("data:") ||
    normalized.startsWith("vbscript:") ||
    normalized.startsWith("//")
  ) {
    return false;
  }
  return (
    normalized.startsWith("#") ||
    normalized.startsWith("/") ||
    normalized.startsWith("https://") ||
    normalized.startsWith("http://")
  );
}

/** Error thrown when attempting to export synthetic preview fixtures as genuine reports. */
export class PreviewFixtureExportError extends Error {
  constructor(
    message = "Exports are disabled for synthetic preview fixtures so test data cannot be exported as genuine financial information.",
  ) {
    super(message);
    this.name = "PreviewFixtureExportError";
  }
}

const PREVIEW_VERSION_RE = /\b(?:preview[-_\s]?fixture|synthetic[-_\s]?preview|preview)\b/i;
const PREVIEW_ID_RE = /^(?:preview|synthetic)[-_]/i;
const PREVIEW_TEXT_RE =
  /synthetic\s+(?:test\s+)?(?:preview\s+)?fixture|isolated\s+frontend\s+preview|\(synthetic\s+preview\)/i;

/** Returns true when preview-mode environment flag is explicitly active. */
export function isPreviewExportEnv(): boolean {
  return (
    typeof process !== "undefined" &&
    process.env?.NEXT_PUBLIC_PREVIEW_MODE === "true"
  );
}

/**
 * Pure data-driven check for synthetic preview fixture markers across exported
 * metadata fields. Self-contained so it has zero dependency on preview modules.
 */
export function hasSyntheticPreviewMarkers(input: {
  versions?: Array<string | null | undefined>;
  ids?: Array<string | null | undefined>;
  texts?: Array<string | null | undefined>;
}): boolean {
  if (isPreviewExportEnv()) return true;
  if (input.versions?.some((v) => typeof v === "string" && PREVIEW_VERSION_RE.test(v))) {
    return true;
  }
  if (input.ids?.some((id) => typeof id === "string" && PREVIEW_ID_RE.test(id))) {
    return true;
  }
  if (input.texts?.some((t) => typeof t === "string" && PREVIEW_TEXT_RE.test(t))) {
    return true;
  }
  return false;
}

/**
 * Safe HTML file download fallback used when iframe printing is blocked or
 * unavailable. Always revokes the Blob URL inside a finally block.
 */
export function downloadHtmlFallback(
  html: string,
  filename = "dsp-report.html",
): boolean {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = safeDownloadFilename(filename, "dsp-report.html");
    a.click();
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type PrintHtmlOptions = {
  /** Safe filename used if printing is unavailable and HTML download fallback triggers. */
  fallbackFilename?: string;
  /** Watchdog timeout (ms) before assuming frame load was blocked and falling back to download. */
  loadTimeoutMs?: number;
};

/**
 * Print an HTML document securely using a hidden, sandboxed `<iframe>` populated
 * via `srcdoc` — never using `window.open()`, `document.write()`, or `blob:`
 * frame navigation.
 *
 * CSP compatibility:
 *  - Because `srcdoc` loads `about:srcdoc` rather than `blob:`, it works under
 *    production CSP `default-src 'self'` without adding `blob:` to `frame-src`.
 *  - `sandbox="allow-same-origin allow-modals"` explicitly omits `allow-scripts`,
 *    `allow-forms`, `allow-popups`, and `allow-top-navigation`.
 *  - If frame loading fails, times out (e.g., under `frame-src 'none'`), or
 *    `print()` throws, the iframe is removed and a safe HTML download fallback
 *    is triggered instead.
 */
export function printHtmlDocument(
  html: string,
  options?: PrintHtmlOptions,
): boolean {
  const fallbackFilename = options?.fallbackFilename ?? "dsp-report.html";
  const loadTimeoutMs = options?.loadTimeoutMs ?? 3_000;

  if (typeof document === "undefined" || typeof window === "undefined") {
    return false;
  }

  let iframe: HTMLIFrameElement;
  try {
    iframe = document.createElement("iframe");
  } catch {
    return downloadHtmlFallback(html, fallbackFilename);
  }

  if (!("srcdoc" in iframe)) {
    return downloadHtmlFallback(html, fallbackFilename);
  }

  iframe.setAttribute("sandbox", "allow-same-origin allow-modals");
  iframe.setAttribute("aria-hidden", "true");
  iframe.setAttribute("title", "DSP AI Indicator Print Preview");
  iframe.style.position = "fixed";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  let cleanedUp = false;
  let loaded = false;
  let loadTimer: ReturnType<typeof setTimeout> | null = null;
  let afterPrintTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (loadTimer !== null) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (afterPrintTimer !== null) {
      clearTimeout(afterPrintTimer);
      afterPrintTimer = null;
    }
    iframe.remove();
  };

  const fallbackToDownload = () => {
    cleanup();
    downloadHtmlFallback(html, fallbackFilename);
  };

  iframe.addEventListener(
    "load",
    () => {
      if (cleanedUp) return;
      loaded = true;
      if (loadTimer !== null) {
        clearTimeout(loadTimer);
        loadTimer = null;
      }
      const frameWindow = iframe.contentWindow;
      if (!frameWindow || typeof frameWindow.print !== "function") {
        fallbackToDownload();
        return;
      }
      try {
        frameWindow.addEventListener("afterprint", cleanup, { once: true });
        frameWindow.focus();
        frameWindow.print();
      } catch {
        fallbackToDownload();
        return;
      }
      afterPrintTimer = setTimeout(cleanup, 60_000);
    },
    { once: true },
  );

  iframe.addEventListener(
    "error",
    () => {
      if (!loaded) {
        fallbackToDownload();
      }
    },
    { once: true },
  );

  try {
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  } catch {
    fallbackToDownload();
    return true;
  }

  loadTimer = setTimeout(() => {
    if (!loaded && !cleanedUp) {
      fallbackToDownload();
    }
  }, loadTimeoutMs);

  return true;
}

