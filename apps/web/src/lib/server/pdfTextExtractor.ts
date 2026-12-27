/**
 * Server-only Bounded Financial PDF Text Extractor (Zero External Dependencies).
 *
 * Extracts page-referenced text from authorized financial PDFs (CARE/ICRA rating reports,
 * BSE/NSE quarterly results, corporate disclosures, investor presentations, transcripts,
 * and annual report opening sections) using Node's native `node:zlib` decompression.
 *
 * Security & Resource Guardrails:
 * - Verifies `%PDF-` magic header before parsing.
 * - Enforces hard input byte limit (`MAX_PDF_BYTES`), per-stream decompression cap
 *   (zip-bomb protection), page cap (`MAX_PDF_PAGES`), and wall-clock time budget.
 * - Decodes PDF literal strings, `TJ` kerning arrays, hex strings, and ToUnicode CMaps
 *   (`beginbfchar` / `beginbfrange`) common in corporate/agency PDFs.
 * - Never fabricates text: scanned image-only PDFs cleanly return `extracted_chars: 0`
 *   so callers classify them honestly as `metadata_only`.
 */

import { inflateRawSync, inflateSync } from "node:zlib";

export const DEFAULT_MAX_PDF_BYTES = 3_500_000;
export const DEFAULT_MAX_PDF_PAGES = 20;
export const DEFAULT_MAX_PDF_PARSE_MS = 1_500;
const MAX_SINGLE_STREAM_INFLATE_BYTES = 1_500_000;
const MAX_TOTAL_TEXT_CHARS = 180_000;

export type ExtractedPdfPage = {
  page_number: number;
  text: string;
};

export type PdfExtractionResult = {
  ok: boolean;
  is_valid_pdf: boolean;
  truncated_by_budget: boolean;
  page_count_estimated: number;
  pages_extracted: number;
  extracted_chars: number;
  elapsed_ms: number;
  pages: ExtractedPdfPage[];
  full_text: string;
  reason: string;
};

type CMapTable = Map<string, string>;

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length === 0) return "";
  if (clean.length === 2) {
    const code = parseInt(clean, 16);
    return Number.isFinite(code) && code >= 32 ? String.fromCharCode(code) : "";
  }
  let out = "";
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const code = parseInt(clean.slice(i, i + 4), 16);
    if (Number.isFinite(code) && code > 0) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function parseToUnicodeCMap(streamText: string, cmap: CMapTable): void {
  // Parse beginbfchar ... endbfchar
  const bfcharBlocks = streamText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const block of bfcharBlocks) {
    const pairs = block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const pair of pairs) {
      const src = pair[1]!.toUpperCase();
      const dst = decodeUtf16BeHex(pair[2]!);
      if (dst) cmap.set(src, dst);
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfrangeBlocks = streamText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
  for (const block of bfrangeBlocks) {
    const lines = block[1]!.split(/\r?\n/);
    for (const line of lines) {
      const simple = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (simple) {
        const start = parseInt(simple[1]!, 16);
        const end = parseInt(simple[2]!, 16);
        const dstStart = parseInt(simple[3]!, 16);
        const padLen = simple[1]!.length;
        if (Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 256) {
          for (let code = start; code <= end; code += 1) {
            const key = code.toString(16).toUpperCase().padStart(padLen, "0");
            const mapped = String.fromCharCode(dstStart + (code - start));
            cmap.set(key, mapped);
          }
        }
      }
    }
  }
}

function decodePdfLiteralString(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    if (next === "n") {
      out += "\n";
      i += 1;
    } else if (next === "r") {
      out += "\n";
      i += 1;
    } else if (next === "t") {
      out += " ";
      i += 1;
    } else if (next === "b" || next === "f") {
      out += " ";
      i += 1;
    } else if (next === "(" || next === ")" || next === "\\") {
      out += next;
      i += 1;
    } else if (next === "\r" || next === "\n") {
      i += 1;
      if (next === "\r" && raw[i + 1] === "\n") i += 1;
    } else if (/[0-7]/.test(next)) {
      const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? next;
      const code = parseInt(oct, 8);
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
      else if (code === 160) out += " ";
      i += oct.length;
    } else {
      out += next;
      i += 1;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw: string, cmap: CMapTable): string {
  const hex = hexRaw.replace(/\s+/g, "").toUpperCase();
  if (!hex) return "";
  // Try 4-hex-digit CMap lookup first (Type0 / Identity-H)
  if (cmap.size > 0 && hex.length % 4 === 0) {
    let mapped = "";
    let hits = 0;
    const total = hex.length / 4;
    for (let i = 0; i < hex.length; i += 4) {
      const token = hex.slice(i, i + 4);
      const val = cmap.get(token);
      if (val !== undefined) {
        mapped += val;
        hits += 1;
      } else {
        const code = parseInt(token, 16);
        if (code >= 32 && code <= 126) mapped += String.fromCharCode(code);
      }
    }
    if (hits > 0 && hits >= total * 0.4) return mapped;
  }
  // Try 2-hex-digit CMap or Latin-1 fallback
  let out = "";
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const pair = hex.slice(i, i + 2);
    const viaMap = cmap.get(pair);
    if (viaMap !== undefined) {
      out += viaMap;
    } else {
      const code = parseInt(pair, 16);
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
      else if (code === 10 || code === 13 || code === 9) out += " ";
    }
  }
  return out;
}

function extractTextFromContentStream(content: string, cmap: CMapTable): string {
  const chunks: string[] = [];
  let i = 0;
  const len = content.length;

  while (i < len) {
    const btIdx = content.indexOf("BT", i);
    if (btIdx < 0) break;
    // Ensure BT is an operator token (not inside a word)
    const before = btIdx > 0 ? content[btIdx - 1]! : " ";
    const after = content[btIdx + 2] ?? " ";
    if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) {
      i = btIdx + 2;
      continue;
    }
    const etIdx = content.indexOf("ET", btIdx + 2);
    if (etIdx < 0) break;
    const block = content.slice(btIdx + 2, etIdx);
    i = etIdx + 2;

    let pos = 0;
    const blockLen = block.length;
    const blockParts: string[] = [];

    while (pos < blockLen) {
      const ch = block[pos]!;
      if (ch === "(") {
        // Read balanced literal string
        let depth = 1;
        let j = pos + 1;
        while (j < blockLen && depth > 0) {
          if (block[j] === "\\") {
            j += 2;
            continue;
          }
          if (block[j] === "(") depth += 1;
          else if (block[j] === ")") depth -= 1;
          j += 1;
        }
        const inner = block.slice(pos + 1, Math.max(pos + 1, j - 1));
        const decoded = decodePdfLiteralString(inner);
        if (decoded) blockParts.push(decoded);
        pos = j;
      } else if (ch === "<" && block[pos + 1] !== "<") {
        const endHex = block.indexOf(">", pos + 1);
        if (endHex < 0) break;
        const decoded = decodePdfHexString(block.slice(pos + 1, endHex), cmap);
        if (decoded) blockParts.push(decoded);
        pos = endHex + 1;
      } else if (ch === "[") {
        // Parse TJ array: [(Text) -120 (More)] TJ
        let j = pos + 1;
        let arrayText = "";
        while (j < blockLen && block[j] !== "]") {
          const c = block[j]!;
          if (c === "(") {
            let depth = 1;
            let k = j + 1;
            while (k < blockLen && depth > 0) {
              if (block[k] === "\\") {
                k += 2;
                continue;
              }
              if (block[k] === "(") depth += 1;
              else if (block[k] === ")") depth -= 1;
              k += 1;
            }
            arrayText += decodePdfLiteralString(block.slice(j + 1, Math.max(j + 1, k - 1)));
            j = k;
          } else if (c === "<" && block[j + 1] !== "<") {
            const endHex = block.indexOf(">", j + 1);
            if (endHex < 0) break;
            arrayText += decodePdfHexString(block.slice(j + 1, endHex), cmap);
            j = endHex + 1;
          } else if (c === "-" || /[0-9]/.test(c)) {
            const numMatch = block.slice(j).match(/^-?\d+(?:\.\d+)?/);
            if (numMatch) {
              const kern = Number(numMatch[0]);
              // Negative kerning <= -140 usually encodes word spacing in PDF TJ arrays
              if (Number.isFinite(kern) && kern <= -140 && !arrayText.endsWith(" ")) {
                arrayText += " ";
              }
              j += numMatch[0].length;
            } else {
              j += 1;
            }
          } else {
            j += 1;
          }
        }
        if (arrayText) blockParts.push(arrayText);
        pos = j + 1;
      } else if (
        (ch === "T" && (block[pos + 1] === "*" || block[pos + 1] === "d" || block[pos + 1] === "D")) ||
        ch === "'"
      ) {
        blockParts.push(" ");
        pos += 2;
      } else {
        pos += 1;
      }
    }

    const joined = blockParts.join("").replace(/\s+/g, " ").trim();
    if (joined.length >= 2) {
      chunks.push(joined);
    }
  }

  return chunks.join(" ").replace(/\s+/g, " ").trim();
}

function sanitizeExtractedPdfText(text: string): string {
  return text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function looksReadableFinancialProse(text: string): boolean {
  if (text.length < 25) return false;
  let printableLetters = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57)) {
      printableLetters += 1;
    }
  }
  return printableLetters / text.length >= 0.45;
}

/**
 * Extracts bounded, page-indexed text from a PDF Buffer.
 * Deterministic and pure — fully unit-testable without network access.
 */
export function extractPdfTextBounded(
  buffer: Uint8Array,
  options?: {
    maxBytes?: number;
    maxPages?: number;
    maxParseMs?: number;
  },
): PdfExtractionResult {
  const t0 = Date.now();
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_PDF_BYTES;
  const maxPages = options?.maxPages ?? DEFAULT_MAX_PDF_PAGES;
  const maxParseMs = options?.maxParseMs ?? DEFAULT_MAX_PDF_PARSE_MS;

  if (buffer.byteLength < 16) {
    return {
      ok: false,
      is_valid_pdf: false,
      truncated_by_budget: false,
      page_count_estimated: 0,
      pages_extracted: 0,
      extracted_chars: 0,
      elapsed_ms: Date.now() - t0,
      pages: [],
      full_text: "",
      reason: "Empty or truncated PDF payload.",
    };
  }

  const head = Buffer.from(buffer.subarray(0, Math.min(1024, buffer.byteLength))).toString("latin1");
  const magicIdx = head.indexOf("%PDF-");
  if (magicIdx < 0) {
    return {
      ok: false,
      is_valid_pdf: false,
      truncated_by_budget: false,
      page_count_estimated: 0,
      pages_extracted: 0,
      extracted_chars: 0,
      elapsed_ms: Date.now() - t0,
      pages: [],
      full_text: "",
      reason: "Payload does not contain a valid %PDF- header.",
    };
  }

  const truncatedByBytes = buffer.byteLength > maxBytes;
  const slice = truncatedByBytes ? buffer.subarray(0, maxBytes) : buffer;
  const rawBin = Buffer.from(slice).toString("latin1");

  // Estimate page count from `/Type /Page` markers (excluding `/Pages`)
  const pageMatches = rawBin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCountEstimated = pageMatches ? pageMatches.length : 1;

  // Step 1: Decompress all FlateDecode streams (bounded) and collect ToUnicode CMaps first
  const decodedStreams: string[] = [];
  const cmap: CMapTable = new Map();
  let truncatedByTime = false;

  const streamRegex = /<<([\s\S]{0,1200}?)>>\s*stream\r?\n/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;

  while ((match = streamRegex.exec(rawBin)) !== null) {
    if (Date.now() - t0 > maxParseMs) {
      truncatedByTime = true;
      break;
    }
    streamCount += 1;
    if (streamCount > 350) {
      truncatedByTime = true;
      break;
    }
    const dict = match[1] ?? "";
    const dataStart = match.index + match[0].length;
    const endStreamIdx = rawBin.indexOf("endstream", dataStart);
    if (endStreamIdx < 0) break;
    streamRegex.lastIndex = endStreamIdx + 9;

    // Skip embedded raster images (/Subtype /Image)
    if (/\/Subtype\s*\/Image\b/i.test(dict)) continue;

    let streamEnd = endStreamIdx;
    while (
      streamEnd > dataStart &&
      (rawBin[streamEnd - 1] === "\n" || rawBin[streamEnd - 1] === "\r")
    ) {
      streamEnd -= 1;
    }
    const streamBytes = slice.subarray(dataStart, streamEnd);
    if (streamBytes.byteLength === 0 || streamBytes.byteLength > maxBytes) continue;

    let contentStr: string | null = null;
    if (/\/FlateDecode\b/.test(dict)) {
      try {
        const inflated = inflateSync(streamBytes, {
          maxOutputLength: MAX_SINGLE_STREAM_INFLATE_BYTES,
        });
        contentStr = inflated.toString("latin1");
      } catch {
        try {
          const inflated = inflateRawSync(streamBytes, {
            maxOutputLength: MAX_SINGLE_STREAM_INFLATE_BYTES,
          });
          contentStr = inflated.toString("latin1");
        } catch {
          contentStr = null;
        }
      }
    } else if (!/\/Filter\b/.test(dict)) {
      contentStr = Buffer.from(streamBytes).toString("latin1");
    }

    if (!contentStr) continue;
    if (contentStr.includes("beginbfchar") || contentStr.includes("beginbfrange")) {
      parseToUnicodeCMap(contentStr, cmap);
    } else if (contentStr.includes("BT") && contentStr.includes("ET")) {
      decodedStreams.push(contentStr);
    }
  }

  // Step 2: Extract page-ordered text from content streams using collected CMaps
  const pages: ExtractedPdfPage[] = [];
  let totalChars = 0;

  for (const streamText of decodedStreams) {
    if (pages.length >= maxPages || totalChars >= MAX_TOTAL_TEXT_CHARS) {
      truncatedByTime = true;
      break;
    }
    if (Date.now() - t0 > maxParseMs) {
      truncatedByTime = true;
      break;
    }
    const extracted = sanitizeExtractedPdfText(extractTextFromContentStream(streamText, cmap));
    if (looksReadableFinancialProse(extracted)) {
      pages.push({
        page_number: pages.length + 1,
        text: extracted,
      });
      totalChars += extracted.length;
    }
  }

  const fullText = pages.map((p) => p.text).join("\n\n").slice(0, MAX_TOTAL_TEXT_CHARS);
  const ok = pages.length > 0 && fullText.length >= 60;

  return {
    ok,
    is_valid_pdf: true,
    truncated_by_budget: truncatedByBytes || truncatedByTime,
    page_count_estimated: Math.max(pageCountEstimated, pages.length),
    pages_extracted: pages.length,
    extracted_chars: fullText.length,
    elapsed_ms: Date.now() - t0,
    pages,
    full_text: fullText,
    reason: ok
      ? `Extracted ${fullText.length.toLocaleString()} chars across ${pages.length} PDF page stream(s)${
          truncatedByBytes || truncatedByTime ? " (bounded by resource budget)" : ""
        }.`
      : "Valid PDF header detected, but no extractable text streams were found (possibly scanned image-only or custom CID font).",
  };
}
