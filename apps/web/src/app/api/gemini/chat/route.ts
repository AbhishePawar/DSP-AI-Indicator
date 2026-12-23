import { NextResponse } from "next/server";

import {
  DSP_FUNCTION_TOOL_DECLARATIONS,
  executeDspFunctionTool,
  type DspToolExecutionResult,
} from "@/lib/gemini/dspTools";
import {
  checkGeminiRateLimit,
  DSP_ANALYST_SYSTEM_INSTRUCTION,
  enforceGeminiAuth,
  extractInteractionArtifacts,
  formatGeminiError,
  getGeminiClient,
  PAID_CHAT_MODEL_IDS,
  resolveCostAwareChatModel,
  sanitizePublicReferenceUrls,
  sanitizeSymbolContext,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_MESSAGE_LENGTH = 8_000;
const MAX_TOTAL_HISTORY_CHARS = 32_000;
const CHAT_TIMEOUT_MS = 45_000;
const MAX_TOOL_ROUNDS = 3;

interface ChatTurnInput {
  role: "user" | "model";
  content: string;
}

interface ChatRequestPayload {
  message?: string;
  history?: ChatTurnInput[];
  model?: string;
  mode?: "simple_search" | "detailed_dsp";
  useGoogleSearch?: boolean;
  useUrlContext?: boolean;
  referenceUrls?: string[];
  useDspTools?: boolean;
  symbol?: string | null;
}

interface RawFunctionCallStep {
  type?: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
}

function extractPendingFunctionCalls(steps: unknown): RawFunctionCallStep[] {
  if (!Array.isArray(steps)) return [];
  return (steps as RawFunctionCallStep[]).filter(
    (step) =>
      step &&
      typeof step === "object" &&
      step.type === "function_call" &&
      typeof step.id === "string" &&
      step.id.trim().length > 0 &&
      typeof step.name === "string" &&
      step.name.trim().length > 0,
  );
}

export async function POST(request: Request) {
  try {
    const auth = enforceGeminiAuth(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }

    const rate = checkGeminiRateLimit(request, "chat");
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many research requests. Please wait before trying again." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const body = (await request.json()) as ChatRequestPayload;
    const message = typeof body.message === "string" ? body.message.trim() : "";

    if (!message) {
      return NextResponse.json(
        { error: "Please enter a question to send to Gemini." },
        { status: 400 },
      );
    }

    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        { error: `Question exceeds maximum length of ${MAX_MESSAGE_LENGTH} characters.` },
        { status: 400 },
      );
    }

    const mode = body.mode === "simple_search" ? "simple_search" : "detailed_dsp";
    const useGoogleSearch =
      typeof body.useGoogleSearch === "boolean" ? body.useGoogleSearch : true;
    const referenceUrls = sanitizePublicReferenceUrls(body.referenceUrls, 3);
    const useUrlContext =
      Boolean(body.useUrlContext) || referenceUrls.length > 0;
    const useDspTools =
      typeof body.useDspTools === "boolean" ? body.useDspTools : true;

    const effectiveModel = resolveCostAwareChatModel(body.model);
    const tier = PAID_CHAT_MODEL_IDS.has(effectiveModel) ? "paid" : "standard";

    const rawHistoryTurns: ChatTurnInput[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (turn): turn is ChatTurnInput =>
              Boolean(turn) &&
              (turn.role === "user" || turn.role === "model") &&
              typeof turn.content === "string" &&
              turn.content.trim().length > 0,
          )
          .slice(-16)
          .map((turn) => ({
            role: turn.role,
            content: turn.content.trim().slice(0, MAX_MESSAGE_LENGTH),
          }))
      : [];

    const historyTurns: ChatTurnInput[] = [];
    let historyBudget = MAX_TOTAL_HISTORY_CHARS;
    for (let i = rawHistoryTurns.length - 1; i >= 0; i -= 1) {
      const turn = rawHistoryTurns[i];
      if (turn.content.length > historyBudget) break;
      historyBudget -= turn.content.length;
      historyTurns.unshift(turn);
    }

    const safeSymbol = sanitizeSymbolContext(body.symbol);
    const symbolNote = safeSymbol
      ? `\nActive security context: ${safeSymbol}.`
      : "";
    const referenceNote =
      referenceUrls.length > 0
        ? `\nPublic reference URLs provided for inspection via url_context:\n${referenceUrls.map((u) => `- ${u}`).join("\n")}`
        : "";
    const modeNote =
      mode === "simple_search"
        ? "\nResponse mode: Simple Search — keep the summary concise, factual, and scannable."
        : "\nResponse mode: Detailed DSP AI Analysis — cite deterministic DSP tool outputs separately from web-grounded qualitative context.";

    const tools: Array<Record<string, unknown>> = [];
    if (useGoogleSearch) tools.push({ type: "google_search" });
    if (useUrlContext) tools.push({ type: "url_context" });
    if (useDspTools) {
      for (const decl of DSP_FUNCTION_TOOL_DECLARATIONS) {
        tools.push(decl as unknown as Record<string, unknown>);
      }
    }

    const conversationSteps: Array<Record<string, unknown>> = [
      ...historyTurns.map((turn) => ({
        type: turn.role === "user" ? "user_input" : "model_output",
        content: [{ type: "text", text: turn.content }],
      })),
      {
        type: "user_input",
        content: [
          {
            type: "text",
            text:
              referenceUrls.length > 0
                ? `${message}\n\nReference URLs to read:\n${referenceUrls.join("\n")}`
                : message,
          },
        ],
      },
    ];

    const ai = getGeminiClient();
    const dspToolResults: DspToolExecutionResult[] = [];
    const allObservedSteps: unknown[] = [];
    let latestInteractionId = "";
    let latestOutputText: string | null | undefined;
    let finalSteps: unknown[] = [];

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const interaction = await withGeminiTimeout(
        ai.interactions.create({
          model: effectiveModel,
          input: conversationSteps as never,
          system_instruction: `${DSP_ANALYST_SYSTEM_INSTRUCTION}${symbolNote}${referenceNote}${modeNote}`,
          store: false,
          ...(tools.length > 0 ? { tools: tools as never } : {}),
          ...(mode === "simple_search"
            ? { generation_config: { thinking_level: "low" } as never }
            : {}),
        }),
        CHAT_TIMEOUT_MS,
        "Gemini chat request",
      );

      latestInteractionId = interaction.id ?? latestInteractionId;
      latestOutputText = interaction.output_text;
      const turnSteps = Array.isArray(interaction.steps) ? interaction.steps : [];
      finalSteps = turnSteps;
      allObservedSteps.push(...turnSteps);

      const pendingCalls = useDspTools
        ? extractPendingFunctionCalls(turnSteps)
        : [];
      if (pendingCalls.length === 0 || round === MAX_TOOL_ROUNDS - 1) {
        break;
      }

      const functionResultSteps: Array<Record<string, unknown>> = [];
      for (const call of pendingCalls) {
        const result = await executeDspFunctionTool(
          call.name!,
          call.arguments,
          request,
        );
        dspToolResults.push(result);
        functionResultSteps.push({
          type: "function_result",
          call_id: call.id,
          name: call.name,
          result: JSON.stringify(result),
        });
      }

      conversationSteps.push(
        ...(turnSteps as Array<Record<string, unknown>>),
        ...functionResultSteps,
      );
    }

    const finalArtifacts = extractInteractionArtifacts(
      finalSteps,
      latestOutputText,
    );
    const fullArtifacts = extractInteractionArtifacts(
      allObservedSteps,
      latestOutputText,
    );

    return NextResponse.json({
      id: latestInteractionId,
      model: effectiveModel,
      tier,
      mode,
      useGoogleSearch,
      useUrlContext,
      usedDspTools: dspToolResults.length > 0,
      text:
        finalArtifacts.text ||
        fullArtifacts.text ||
        "I could not generate a response for that prompt. Please try rephrasing your question.",
      citations: fullArtifacts.citations,
      queries: fullArtifacts.queries,
      urlsRead: fullArtifacts.urlsRead,
      toolTraces: fullArtifacts.toolTraces,
      dspToolResults,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status },
    );
  }
}
