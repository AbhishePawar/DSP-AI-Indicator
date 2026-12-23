import { NextResponse } from "next/server";

import {
  checkGeminiRateLimit,
  enforceGeminiAuth,
  extractInteractionArtifacts,
  formatGeminiError,
  getGeminiClient,
  isPaidAgentsEnabled,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEEP_RESEARCH_POLL_TIMEOUT_MS = 30_000;

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = enforceGeminiAuth(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }

    if (!isPaidAgentsEnabled()) {
      return NextResponse.json(
        {
          error:
            "Gemini Deep Research polling is disabled because DSP_ENABLE_PAID_AGENTS is not enabled.",
          paidAgentRequired: true,
        },
        { status: 403 },
      );
    }

    const rate = checkGeminiRateLimit(request, "deep-research-poll");
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Polling rate limit reached. Slow down polling interval." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const { id } = await context.params;
    const interactionId = (id || "").trim();

    if (!interactionId || !/^[a-zA-Z0-9._-]+$/.test(interactionId)) {
      return NextResponse.json(
        { error: "Invalid deep research interaction ID." },
        { status: 400 },
      );
    }

    const ai = getGeminiClient();
    const interaction = await withGeminiTimeout(
      ai.interactions.get(interactionId),
      DEEP_RESEARCH_POLL_TIMEOUT_MS,
      "Gemini deep research status poll",
    );
    const artifacts = extractInteractionArtifacts(
      interaction.steps,
      interaction.output_text,
    );

    return NextResponse.json({
      id: interaction.id,
      status: interaction.status ?? "in_progress",
      text: artifacts.text,
      thoughts: artifacts.thoughts,
      queries: artifacts.queries,
      citations: artifacts.citations,
      urlsRead: artifacts.urlsRead,
      toolTraces: artifacts.toolTraces,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status },
    );
  }
}
