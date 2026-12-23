import { NextRequest, NextResponse } from "next/server";

import {
  getSharedReportStatus,
  revokeSharedReport,
} from "@/lib/reports/sharedReportStore";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const result = getSharedReportStatus(token);

  if (result.status === "not_found") {
    return NextResponse.json(
      {
        ok: false,
        error: "NOT_FOUND",
        detail: "This shared research report link does not exist or is invalid.",
      },
      { status: 404 },
    );
  }

  if (result.status === "revoked") {
    return NextResponse.json(
      {
        ok: false,
        error: "REVOKED",
        detail: "This shared research report link has been revoked by its owner.",
      },
      { status: 410 },
    );
  }

  if (result.status === "expired") {
    return NextResponse.json(
      {
        ok: false,
        error: "EXPIRED",
        detail: "This shared research report link has expired.",
      },
      { status: 410 },
    );
  }

  return NextResponse.json({
    ok: true,
    report: result.report,
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const revoked = revokeSharedReport(token);

  if (!revoked) {
    return NextResponse.json(
      {
        ok: false,
        error: "NOT_FOUND",
        detail: "Shared report token not found.",
      },
      { status: 404 },
    );
  }

  return NextResponse.json({
    ok: true,
    revoked: true,
    token,
  });
}
