import { NextRequest, NextResponse } from "next/server";

import {
  buildPreviewAnalyseResponse,
  buildPreviewAnalyzeCompany,
  buildPreviewAuthSession,
  buildPreviewCapabilities,
  buildPreviewCopilotComplete,
  buildPreviewCopilotProviders,
  buildPreviewCopilotV2,
  buildPreviewEnterpriseProviders,
  buildPreviewHealth,
  buildPreviewMarketQuote,
  buildPreviewPlatformInfo,
  buildPreviewPortfolioIntelligence,
  buildPreviewRbacMe,
  buildPreviewValidate,
  buildPreviewVersion,
  createPreviewSession,
  isServerPreviewApiEnabled,
  PREVIEW_LIMITATION,
} from "@/lib/preview/previewMode";

export const dynamic = "force-dynamic";

function disabledResponse() {
  return NextResponse.json(
    {
      ok: false,
      error: "NOT_FOUND",
      detail: "Preview API adapter is disabled outside isolated preview mode.",
      api_version: "v1",
      status_code: 404,
    },
    { status: 404 },
  );
}

async function readJsonBody(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function handleGet(subpath: string, request: NextRequest) {
  const search = request.nextUrl.searchParams;

  switch (subpath) {
    case "health":
      return NextResponse.json(buildPreviewHealth());
    case "platform":
      return NextResponse.json(buildPreviewPlatformInfo());
    case "version":
      return NextResponse.json(buildPreviewVersion());
    case "capabilities":
      return NextResponse.json(buildPreviewCapabilities());

    case "auth/session":
      return NextResponse.json(buildPreviewAuthSession());
    case "auth/enterprise/providers":
      return NextResponse.json(buildPreviewEnterpriseProviders());
    case "auth/rbac/me":
    case "auth/me":
      return NextResponse.json(buildPreviewRbacMe());
    case "auth/me/devices":
      return NextResponse.json({
        ok: true,
        result: { devices: [] },
        message: PREVIEW_LIMITATION,
      });

    case "market/quote":
      return NextResponse.json(
        buildPreviewMarketQuote(search.get("symbol") || search.get("ticker") || "AAPL"),
      );

    case "market/health":
    case "fundamentals/health":
    case "historical/health":
    case "data/health":
    case "news/health":
    case "filings/health":
    case "ownership/health":
    case "esg/health":
    case "transcripts/health":
      return NextResponse.json({
        ok: true,
        available: true,
        status: "preview",
        authenticated: true,
        synthetic_preview: true,
        message: PREVIEW_LIMITATION,
      });

    case "copilot/providers":
      return NextResponse.json(buildPreviewCopilotProviders());
    case "copilot/history":
      return NextResponse.json({
        ok: true,
        conversations: [],
        items: [],
        message: PREVIEW_LIMITATION,
      });

    case "portfolio/intelligence/schema":
      return NextResponse.json({
        ok: true,
        schema: { version: "1.0-preview", synthetic: true },
      });

    case "research/intelligence/schema":
      return NextResponse.json({
        ok: true,
        schema: { version: "1.0-preview", windows_supported: [3, 6, 12, 24] },
      });
    case "research/intelligence/snapshots":
      return NextResponse.json({
        ok: true,
        total: 0,
        snapshots: [],
        windows_supported: [3, 6, 12, 24],
        message: PREVIEW_LIMITATION,
      });
    case "research/intelligence/timeline":
      return NextResponse.json({
        ok: true,
        total: 0,
        timeline: [],
        provenance: { preview_mode: true, synthetic: true, note: PREVIEW_LIMITATION },
      });

    case "ops/schema":
    case "ops/health":
    case "ops/status":
    case "ops/version":
    case "ops/dependencies":
    case "ops/metrics":
    case "ops/dashboard":
    case "ops/observability":
    case "ops/backup":
    case "saas/schema":
    case "saas/dashboard":
    case "saas/plans":
    case "saas/organizations":
    case "dashboards/schema":
      return NextResponse.json({
        ok: true,
        result: {
          preview_mode: true,
          synthetic: true,
          status: "preview",
          note: PREVIEW_LIMITATION,
        },
        message: PREVIEW_LIMITATION,
      });

    default: {
      if (subpath.startsWith("dashboards/")) {
        return NextResponse.json({
          ok: true,
          role: subpath.slice("dashboards/".length) || "analyst",
          sections: [],
          message: PREVIEW_LIMITATION,
        });
      }
      if (subpath.startsWith("report/")) {
        const reportId = subpath.slice("report/".length);
        return NextResponse.json({
          report_id: reportId,
          format: "json",
          report: {
            preview_mode: true,
            synthetic: true,
            note: PREVIEW_LIMITATION,
          },
          api_version: "v1",
          limitations: [PREVIEW_LIMITATION],
        });
      }
      return NextResponse.json({
        ok: true,
        preview_mode: true,
        synthetic: true,
        message: PREVIEW_LIMITATION,
        limitations: [PREVIEW_LIMITATION],
        api_version: "v1",
      });
    }
  }
}

async function handlePost(subpath: string, request: NextRequest) {
  const body = await readJsonBody(request);

  switch (subpath) {
    case "validate":
      return NextResponse.json(
        buildPreviewValidate(body as Parameters<typeof buildPreviewValidate>[0]),
      );

    case "analyse":
      return NextResponse.json(
        buildPreviewAnalyseResponse(
          body as Parameters<typeof buildPreviewAnalyseResponse>[0],
        ),
      );

    case "analyze/company":
      return NextResponse.json(
        buildPreviewAnalyzeCompany(
          String(body.symbol ?? "TCS"),
          typeof body.start === "string" ? body.start : undefined,
          typeof body.end === "string" ? body.end : undefined,
        ),
      );

    case "copilot/complete":
      return NextResponse.json(
        buildPreviewCopilotComplete(
          body as Parameters<typeof buildPreviewCopilotComplete>[0],
        ),
      );

    case "copilot/chat":
    case "copilot/company":
    case "copilot/portfolio":
    case "copilot/valuation":
    case "copilot/comparison":
    case "copilot/document":
      return NextResponse.json(
        buildPreviewCopilotV2(
          body as Parameters<typeof buildPreviewCopilotV2>[0],
        ),
      );

    case "portfolio/intelligence":
      return NextResponse.json(buildPreviewPortfolioIntelligence(body));

    case "auth/logout":
    case "auth/rbac/logout":
      return NextResponse.json({
        ok: true,
        result: { ok: true, preview_mode: true },
        message: "Synthetic preview session ended.",
      });

    case "auth/rbac/evaluate": {
      const session = createPreviewSession();
      return NextResponse.json({
        ok: true,
        result: {
          allowed: true,
          permissions: session.permissions,
          preview_mode: true,
        },
        message: PREVIEW_LIMITATION,
      });
    }

    case "research/intelligence/performance":
      return NextResponse.json({
        ok: true,
        dashboard: {
          message: "Data unavailable.",
          preview_mode: true,
          synthetic: true,
          note: PREVIEW_LIMITATION,
        },
        message: PREVIEW_LIMITATION,
      });

    case "research/intelligence/calibration":
      return NextResponse.json({
        ok: true,
        calibration: {
          message: "Data unavailable.",
          preview_mode: true,
          synthetic: true,
          note: PREVIEW_LIMITATION,
        },
        message: PREVIEW_LIMITATION,
      });

    case "research/intelligence/insights":
      return NextResponse.json({
        ok: true,
        insights: {
          message: "Data unavailable.",
          preview_mode: true,
          synthetic: true,
          note: PREVIEW_LIMITATION,
        },
        message: PREVIEW_LIMITATION,
      });

    default:
      return NextResponse.json({
        ok: true,
        preview_mode: true,
        synthetic: true,
        message: PREVIEW_LIMITATION,
        limitations: [PREVIEW_LIMITATION],
        api_version: "v1",
      });
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!isServerPreviewApiEnabled()) return disabledResponse();
  const { path } = await context.params;
  return handleGet(path.join("/"), request);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (!isServerPreviewApiEnabled()) return disabledResponse();
  const { path } = await context.params;
  return handlePost(path.join("/"), request);
}
