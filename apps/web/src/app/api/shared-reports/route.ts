import { NextRequest, NextResponse } from "next/server";

import { createSharedReport } from "@/lib/reports/sharedReportStore";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const consentConfirmed = body.consentConfirmed === true;
    if (!consentConfirmed) {
      return NextResponse.json(
        {
          ok: false,
          error: "CONSENT_REQUIRED",
          detail: "Explicit consent is required before making a research report publicly accessible.",
        },
        { status: 400 },
      );
    }

    const ticker = String(body.ticker ?? "").trim();
    const title = String(body.title ?? "").trim();
    if (!ticker || !title) {
      return NextResponse.json(
        {
          ok: false,
          error: "VALIDATION_ERROR",
          detail: "Both ticker and title are required to publish a shared report snapshot.",
        },
        { status: 400 },
      );
    }

    const snapshot = createSharedReport({
      title,
      ticker,
      companyName: String(body.companyName ?? ticker),
      exchange: typeof body.exchange === "string" ? body.exchange : undefined,
      sector: typeof body.sector === "string" ? body.sector : undefined,
      researchDate: typeof body.researchDate === "string" ? body.researchDate : undefined,
      mode: body.mode === "simple" ? "simple" : "detailed",
      executiveSummary: String(body.executiveSummary ?? "Authorized DSP research snapshot."),
      healthScore: typeof body.healthScore === "number" ? body.healthScore : null,
      verdictLabel: typeof body.verdictLabel === "string" ? body.verdictLabel : undefined,
      calculationVersion:
        typeof body.calculationVersion === "string" ? body.calculationVersion : undefined,
      ownerDisplayName:
        typeof body.ownerDisplayName === "string" ? body.ownerDisplayName : null,
      includeOwnerName: body.includeOwnerName === true,
      consentConfirmed: true,
      expiresInDays:
        typeof body.expiresInDays === "number" ? body.expiresInDays : 30,
      sections: Array.isArray(body.sections)
        ? (body.sections as Parameters<typeof createSharedReport>[0]["sections"])
        : [],
      keyMetrics: Array.isArray(body.keyMetrics)
        ? (body.keyMetrics as Parameters<typeof createSharedReport>[0]["keyMetrics"])
        : [],
      citations: Array.isArray(body.citations)
        ? body.citations.map((c) => String(c))
        : [],
      limitations: Array.isArray(body.limitations)
        ? body.limitations.map((l) => String(l))
        : [],
    });

    return NextResponse.json(
      {
        ok: true,
        token: snapshot.token,
        shareUrl: `/r/${snapshot.token}`,
        expiresAt: snapshot.expiresAt,
        createdAt: snapshot.createdAt,
      },
      { status: 201 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: "SHARE_FAILED",
        detail: err instanceof Error ? err.message : "Failed to create public shared report.",
      },
      { status: 400 },
    );
  }
}
