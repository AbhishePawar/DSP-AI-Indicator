import { NextResponse } from "next/server";

import {
  checkGeminiRateLimit,
  enforceGeminiAuth,
  formatGeminiError,
  getGeminiClient,
  isPaidAgentsEnabled,
  sanitizeSymbolContext,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RESEARCH_QUERY_LENGTH = 4_000;
const DEEP_RESEARCH_START_TIMEOUT_MS = 30_000;
const SAFE_INTERACTION_ID_RE = /^[a-zA-Z0-9._-]+$/;

export async function POST(request: Request) {
  try {
    const auth = enforceGeminiAuth(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }

    if (!isPaidAgentsEnabled()) {
      return NextResponse.json(
        {
          error:
            "Gemini Deep Research (`deep-research-preview-04-2026`) is a paid managed agent and is disabled by default to prevent unexpected API charges. Set DSP_ENABLE_PAID_AGENTS=true with a billing-enabled GEMINI_API_KEY to enable it, or use Standard Search Grounding & DSP Tools on /api/gemini/chat.",
          paidAgentRequired: true,
          envFlag: "DSP_ENABLE_PAID_AGENTS",
        },
        { status: 403 },
      );
    }

    const rate = checkGeminiRateLimit(request, "deep-research");
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error:
            "Deep research rate limit reached. Please wait before starting another autonomous investigation.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const body = (await request.json()) as {
      query?: string;
      symbol?: string | null;
      collaborativePlanning?: boolean;
      previousInteractionId?: string | null;
    };
    const rawQuery = typeof body.query === "string" ? body.query.trim() : "";

    if (!rawQuery) {
      return NextResponse.json(
        { error: "Please enter a research topic or company to investigate." },
        { status: 400 },
      );
    }

    if (rawQuery.length > MAX_RESEARCH_QUERY_LENGTH) {
      return NextResponse.json(
        {
          error: `Research prompt exceeds maximum length of ${MAX_RESEARCH_QUERY_LENGTH} characters.`,
        },
        { status: 400 },
      );
    }

    const previousInteractionId =
      typeof body.previousInteractionId === "string" &&
      SAFE_INTERACTION_ID_RE.test(body.previousInteractionId.trim())
        ? body.previousInteractionId.trim()
        : undefined;

    const safeSymbol = sanitizeSymbolContext(body.symbol);
    const symbolPrefix = safeSymbol
      ? `Target security: ${safeSymbol}. `
      : "";

    const researchPrompt = previousInteractionId
      ? `${symbolPrefix}${rawQuery}`
      : `${symbolPrefix}${rawQuery}

Format the final report as an institutional DSP AI Indicator research brief with:
1. Executive Summary & Investment Thesis
2. Fundamentals, Revenue Drivers & Margin Quality
3. Competitive Position & Industry Context
4. Valuation Perspective & Key Catalysts (qualitative & primary-filing sourced; do not fabricate DSP scores or unverified prices)
5. Principal Risks & What to Monitor Next
Include verifiable citations for factual claims, label currency explicitly, and note clearly that this is research and education, not investment advice.`;

    const ai = getGeminiClient();
    const interaction = await withGeminiTimeout(
      ai.interactions.create({
        agent: "deep-research-preview-04-2026",
        input: researchPrompt,
        background: true,
        ...(previousInteractionId
          ? { previous_interaction_id: previousInteractionId }
          : {}),
        tools: [{ type: "google_search" }, { type: "url_context" }] as never,
        agent_config: {
          type: "deep-research",
          thinking_summaries: "auto",
          visualization: "auto",
          ...(typeof body.collaborativePlanning === "boolean"
            ? { collaborative_planning: body.collaborativePlanning }
            : {}),
        } as never,
      }),
      DEEP_RESEARCH_START_TIMEOUT_MS,
      "Gemini deep research start",
    );

    return NextResponse.json({
      id: interaction.id,
      status: interaction.status ?? "in_progress",
      agent: "deep-research-preview-04-2026",
      previousInteractionId: previousInteractionId ?? null,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status },
    );
  }
}
