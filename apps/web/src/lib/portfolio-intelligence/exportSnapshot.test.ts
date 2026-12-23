/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  downloadText,
  portfolioSnapshotToCsv,
  portfolioSnapshotToHtml,
  type PortfolioExportSnapshot,
} from "@/lib/portfolio-intelligence/exportSnapshot";
import { enforceGeminiAuth } from "@/lib/gemini/serverClient";

function makeTaintedSnapshot(): PortfolioExportSnapshot {
  return {
    exportedAt: "2026-12-22T09:00:00Z",
    source: "session UserPortfolio holdings",
    note: "Display snapshot <script>alert(1)</script>",
    portfolioId: "p-1",
    portfolioName: 'Core <img src=x onerror=alert(1)> Portfolio',
    holdingsCount: 2,
    watchlistCount: 1,
    holdings: [
      {
        ticker: '=HYPERLINK("https://evil.test","TCS")',
        company: 'Tata <b>Consultancy</b>',
        sector: "+IT Services",
        recommendation: "@SUM(1,2)",
        researchAvailable: true,
      },
      {
        ticker: "INFY",
        company: "Infosys",
        sector: "-1,23,456.78",
        recommendation: "Research Review",
        researchAvailable: true,
      },
    ],
    watchlist: ["HDFCBANK"],
    activities: [],
  };
}

describe("Portfolio snapshot export security (AUD-05)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("neutralizes spreadsheet formula injection in CSV while preserving Indian negative numbers", () => {
    const csv = portfolioSnapshotToCsv(makeTaintedSnapshot());
    expect(csv).toContain(`"'=HYPERLINK(""https://evil.test"",""TCS"")"`);
    expect(csv).toContain("'+IT Services");
    expect(csv).toContain("'@SUM(1,2)");
    expect(csv).toContain('"-1,23,456.78"');
  });

  it("escapes HTML entities and embeds a restrictive CSP meta tag in portfolio HTML", () => {
    const html = portfolioSnapshotToHtml(makeTaintedSnapshot());
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("Tata &lt;b&gt;Consultancy&lt;/b&gt;");
  });

  it("sanitizes filenames, neutralizes active HTML MIME types, and always revokes Blob URLs", () => {
    const capturedBlobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlobs.push(blob);
      return "blob:safe-test";
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    let assignedDownload = "";
    const origCreate = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const el = origCreate(tag);
      if (tag === "a") {
        vi.spyOn(el as HTMLAnchorElement, "click").mockImplementation(() => {
          assignedDownload = (el as HTMLAnchorElement).download;
        });
      }
      return el;
    }) as typeof document.createElement);

    downloadText("../evil\u0000name.html", "<h1>test</h1>", "text/html");
    expect(assignedDownload).not.toContain("..");
    expect(assignedDownload).not.toContain("/");
    expect(assignedDownload).not.toContain("\u0000");
    expect(assignedDownload).toBe("_evilname.html");
    expect(capturedBlobs[0]?.type).toBe("text/plain;charset=utf-8");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:safe-test");
  });
});

describe("Gemini endpoint fail-closed authentication (AUD-03)", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("rejects unauthenticated requests by default when DSP_GEMINI_REQUIRE_AUTH is unset", () => {
    delete process.env.DSP_GEMINI_REQUIRE_AUTH;
    const req = new Request("http://localhost/api/gemini/chat", { method: "POST" });
    const res = enforceGeminiAuth(req);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(401);
  });

  it("accepts Bearer token or DSP session cookie", () => {
    delete process.env.DSP_GEMINI_REQUIRE_AUTH;
    const bearerReq = new Request("http://localhost/api/gemini/chat", {
      headers: { authorization: "Bearer valid-token" },
    });
    expect(enforceGeminiAuth(bearerReq).ok).toBe(true);

    const cookieReq = new Request("http://localhost/api/gemini/chat", {
      headers: { cookie: "dsp_session=abc123" },
    });
    expect(enforceGeminiAuth(cookieReq).ok).toBe(true);
  });

  it("never permits unauthenticated opt-out in production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.DSP_GEMINI_REQUIRE_AUTH = "false";
    const req = new Request("http://localhost/api/gemini/chat", { method: "POST" });
    const res = enforceGeminiAuth(req);
    expect(res.ok).toBe(false);
  });
});
