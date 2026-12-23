import { NextResponse } from "next/server";

import {
  checkGeminiRateLimit,
  DSP_ANALYST_SYSTEM_INSTRUCTION,
  enforceGeminiAuth,
  extractInteractionArtifacts,
  extractJsonFromAgentOutput,
  formatGeminiError,
  getGeminiClient,
  sanitizeSymbolContext,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 18 * 1024 * 1024; // 18 MB
const MAX_PROMPT_LENGTH = 4_000;
const FILE_ANALYSIS_TIMEOUT_MS = 60_000;

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const STRUCTURED_FINANCIAL_EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    documentType: { type: "string" },
    companyName: { type: "string" },
    symbol: { type: "string" },
    reportingPeriod: { type: "string" },
    currency: { type: "string" },
    unitScale: { type: "string" },
    executiveSummary: { type: "string" },
    keyMetrics: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          value: { type: "string" },
          period: { type: "string" },
          sourceQuote: { type: "string" },
        },
        required: ["name", "value"],
      },
    },
    risks: {
      type: "array",
      items: { type: "string" },
    },
    managementHighlights: {
      type: "array",
      items: { type: "string" },
    },
    requiresIndependentVerification: { type: "boolean" },
  },
  required: [
    "documentType",
    "currency",
    "executiveSummary",
    "keyMetrics",
    "risks",
    "requiresIndependentVerification",
  ],
} as const;

function resolveMimeType(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext && EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }
  if (file.type && Object.values(EXTENSION_MIME_MAP).includes(file.type)) {
    return file.type;
  }
  return null;
}

type AnalyzeInputBlock =
  | { type: "text"; text: string }
  | {
      type: "image";
      data: string;
      mime_type: "image/png" | "image/jpeg" | "image/webp";
    }
  | {
      type: "document";
      data: string;
      mime_type: string;
    };

function isUploadedFile(value: unknown): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    typeof (value as File).arrayBuffer === "function" &&
    "size" in value &&
    typeof (value as File).size === "number" &&
    "name" in value &&
    typeof (value as File).name === "string"
  );
}

export async function POST(request: Request) {
  try {
    const auth = enforceGeminiAuth(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }

    const rate = checkGeminiRateLimit(request, "analyze-file");
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "File analysis rate limit reached. Please wait a moment and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const promptRaw = formData.get("prompt");
    const symbolRaw = formData.get("symbol");
    const structuredRaw = formData.get("structured");
    const structured =
      typeof structuredRaw === "string" && structuredRaw.trim().toLowerCase() === "true";

    if (!isUploadedFile(file)) {
      return NextResponse.json(
        { error: "Please attach a document or image file to analyze." },
        { status: 400 },
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        { error: "The uploaded file is empty." },
        { status: 400 },
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 18 MB upload limit." },
        { status: 413 },
      );
    }

    const mimeType = resolveMimeType(file);
    if (!mimeType) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Upload PDF, DOCX, XLSX, PPTX, CSV, TXT, or PNG/JPG/WebP.",
        },
        { status: 400 },
      );
    }

    const safeFileName =
      file.name.replace(/[\r\n\t\x00-\x1f]/g, " ").trim().slice(0, 160) ||
      "uploaded-file";
    const trimmedPrompt = typeof promptRaw === "string" ? promptRaw.trim() : "";
    if (trimmedPrompt.length > MAX_PROMPT_LENGTH) {
      return NextResponse.json(
        {
          error: `Analysis prompt exceeds maximum length of ${MAX_PROMPT_LENGTH} characters.`,
        },
        { status: 400 },
      );
    }

    const userPrompt =
      trimmedPrompt ||
      (structured
        ? `Extract verified structured financial evidence from ${safeFileName}. Preserve exact currency and unit scale (e.g., INR Cr, USD Millions) or write "(currency unverified)" if absent. Set requiresIndependentVerification to true.`
        : `Summarize this file (${safeFileName}) for an equity research analyst. Extract key financial metrics, tables, risks, management commentary, and open questions.`);

    const safeSymbol = sanitizeSymbolContext(symbolRaw);
    const symbolNote = safeSymbol
      ? `\nSecurity context: ${safeSymbol}.`
      : "";

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const ai = getGeminiClient();

    const isTextLike =
      mimeType === "text/plain" ||
      mimeType === "text/csv" ||
      mimeType === "text/markdown" ||
      mimeType === "application/json";

    const isImage =
      mimeType === "image/png" ||
      mimeType === "image/jpeg" ||
      mimeType === "image/webp";

    let contentBlocks: AnalyzeInputBlock[];

    if (isTextLike) {
      const decodedText = buffer.toString("utf-8").slice(0, 180_000);
      contentBlocks = [
        {
          type: "text",
          text: `Attached file: ${safeFileName} (${mimeType})\n\n---\n${decodedText}\n---\n\nRequest: ${userPrompt}`,
        },
      ];
    } else if (isImage) {
      contentBlocks = [
        {
          type: "image",
          data: buffer.toString("base64"),
          mime_type: mimeType,
        },
        {
          type: "text",
          text: `File name: ${safeFileName}\n\nRequest: ${userPrompt}`,
        },
      ];
    } else {
      contentBlocks = [
        {
          type: "document",
          data: buffer.toString("base64"),
          mime_type: mimeType,
        },
        {
          type: "text",
          text: `File name: ${safeFileName}\n\nRequest: ${userPrompt}`,
        },
      ];
    }

    const interaction = await withGeminiTimeout(
      ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: contentBlocks as never,
        system_instruction: `${DSP_ANALYST_SYSTEM_INSTRUCTION}${symbolNote}`,
        store: false,
        ...(structured
          ? {
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: STRUCTURED_FINANCIAL_EXTRACTION_SCHEMA,
              } as never,
            }
          : {}),
      }),
      FILE_ANALYSIS_TIMEOUT_MS,
      "Gemini file analysis",
    );

    const artifacts = extractInteractionArtifacts(
      interaction.steps,
      interaction.output_text,
    );
    const parsedStructured = structured
      ? extractJsonFromAgentOutput<Record<string, unknown>>(artifacts.text)
      : null;

    if (parsedStructured) {
      // Enforce DSP integrity rule: AI-extracted document metrics always require
      // deterministic backend or primary-filing verification before scoring.
      parsedStructured.requiresIndependentVerification = true;
    }

    return NextResponse.json({
      id: interaction.id,
      model: "gemini-4-hydrogen",
      fileName: safeFileName,
      mimeType,
      structured,
      structuredData: parsedStructured,
      text:
        artifacts.text ||
        "Document processed, but no textual summary was returned.",
      citations: artifacts.citations,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status },
    );
  }
}
