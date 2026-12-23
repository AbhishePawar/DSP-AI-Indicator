import { NextResponse } from "next/server";

import {
  checkGeminiRateLimit,
  enforceGeminiAuth,
  formatGeminiError,
  getGeminiDecisionsClient,
  sanitizeSymbolContext,
  withGeminiTimeout,
} from "@/lib/gemini/serverClient";
import {
  computeVerificationGate,
  type EvidenceVerificationSignals,
} from "@/lib/gemini/verificationGate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_CLAIM_LENGTH = 12_000;
const MAX_CONTEXT_LENGTH = 16_000;
const VERIFY_TIMEOUT_MS = 20_000;

interface VerifyEvidenceRequest {
  claimText?: string;
  sourceContext?: string;
  symbol?: string | null;
}

export async function POST(request: Request) {
  try {
    const auth = enforceGeminiAuth(request);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.message }, { status: auth.status });
    }

    const rate = checkGeminiRateLimit(request, "verify-evidence");
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Verification rate limit reached. Please wait before retrying." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        },
      );
    }

    const body = (await request.json()) as VerifyEvidenceRequest;
    const claimText =
      typeof body.claimText === "string" ? body.claimText.trim() : "";
    const sourceContext =
      typeof body.sourceContext === "string"
        ? body.sourceContext.trim().slice(0, MAX_CONTEXT_LENGTH)
        : "";

    if (!claimText) {
      return NextResponse.json(
        { error: "Please provide claimText to verify." },
        { status: 400 },
      );
    }

    if (claimText.length > MAX_CLAIM_LENGTH) {
      return NextResponse.json(
        {
          error: `claimText exceeds maximum length of ${MAX_CLAIM_LENGTH} characters.`,
        },
        { status: 400 },
      );
    }

    const safeSymbol = sanitizeSymbolContext(body.symbol);
    const inputParts: Array<{ type: "text"; text: string }> = [
      {
        type: "text",
        text: `${safeSymbol ? `Security: ${safeSymbol}\n` : ""}AI-generated or extracted financial claim to audit:\n${claimText}\n`,
      },
    ];
    if (sourceContext) {
      inputParts.push({
        type: "text",
        text: `Supporting source excerpt / filing context:\n${sourceContext}`,
      });
    }

    // Dedicated v1beta client — zero output tokens (`gemini-decision-2`)
    const decisionsAi = getGeminiDecisionsClient();
    const response = await withGeminiTimeout(
      decisionsAi.decisions.create({
        model: "gemini-decision-2",
        input: inputParts,
        questions: {
          has_verifiable_source: {
            type: "noul",
            instructions:
              "Does every material numerical financial figure in the claim cite or clearly match a verifiable primary filing, exchange disclosure, or deterministic DSP backend source?",
            criteria: {
              true_description:
                "All material figures trace to named primary filings, exchange releases, or deterministic DSP backend data.",
              false_description:
                "Unsourced figures, vague web assertions, or missing provenance.",
            },
          },
          has_explicit_currency_and_units: {
            type: "noul",
            instructions:
              "Are all monetary figures labeled with an explicit currency (e.g., INR, USD, EUR) and unit scale (e.g., Cr, Million, Billion) with no ambiguous currency defaults?",
            criteria: {
              true_description:
                "Every monetary value explicitly specifies both currency and unit scale.",
              false_description:
                "Any monetary value omits currency, omits unit scale, or relies on an assumed default currency.",
            },
          },
          free_of_fabricated_metrics: {
            type: "noul",
            instructions:
              "Is the claim free of invented live prices, fabricated ratios, ungrounded DCF fair values, or unsupported Financial Health Scores?",
            criteria: {
              true_description:
                "No invented prices, ratios, DCF fair values, or unverified Financial Health Scores.",
              false_description:
                "Contains speculative, contradictory, or fabricated financial metrics.",
            },
          },
          instrument_class: {
            type: "choice",
            instructions:
              "Which DSP AI Indicator asset class does the security belong to?",
            criteria: {
              equity: "Operating company equity (industrial/IT/consumer/pharma).",
              bank_nbfc: "Bank, NBFC, housing finance, or financial lender.",
              reit_invit: "REIT or InvIT income trust.",
              mutual_fund: "Mutual fund scheme.",
              etf: "Exchange traded fund (ETF).",
              fixed_income: "Bond, NCD, debenture, G-Sec, or fixed income security.",
              other: "Unclear or non-security topic.",
            },
          },
          evidence_reliability: {
            type: "score",
            instructions:
              "Rate the institutional evidence reliability of this claim for DSP financial research.",
            criteria: [
              "Unverified or contains fabricated / contradictory figures",
              "Qualitative commentary or secondary web summary without primary filing proof",
              "Partially grounded in filings/backend data but missing period, currency, or provenance details",
              "Fully grounded in verifiable primary filings or deterministic DSP backend outputs with explicit currency and period",
            ],
          },
        },
      }),
      VERIFY_TIMEOUT_MS,
      "Gemini Decisions verification",
    );

    const answers = response.answers;
    if (!answers) {
      return NextResponse.json(
        {
          error:
            "Gemini Decisions API did not return verification answers for this input.",
        },
        { status: 400 },
      );
    }

    const sourceAnswer = answers.has_verifiable_source;
    const currencyAnswer = answers.has_explicit_currency_and_units;
    const fabricatedAnswer = answers.free_of_fabricated_metrics;
    const classAnswer = answers.instrument_class;
    const reliabilityAnswer = answers.evidence_reliability;

    const signals: EvidenceVerificationSignals = {
      hasVerifiableSourceProb:
        sourceAnswer?.type === "noul" ? sourceAnswer.noul : 0,
      hasExplicitCurrencyProb:
        currencyAnswer?.type === "noul" ? currencyAnswer.noul : 0,
      freeOfFabricatedMetricsProb:
        fabricatedAnswer?.type === "noul" ? fabricatedAnswer.noul : 0,
      instrumentClass:
        classAnswer?.type === "choice" ? classAnswer.choice : "other",
      instrumentClassConfidence:
        classAnswer?.type === "choice" ? classAnswer.confidence : 0,
      evidenceReliabilityScore:
        reliabilityAnswer?.type === "score" ? reliabilityAnswer.score : 0,
    };

    const decision = computeVerificationGate(signals);

    return NextResponse.json({
      model: "gemini-decision-2",
      zeroOutputTokens: true,
      usage: response.usage ?? null,
      signals,
      ...decision,
    });
  } catch (err) {
    const formatted = formatGeminiError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status },
    );
  }
}
