// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockRouterPush = vi.fn();
const mockInteractionsCreate = vi.fn();
const mockInteractionsGet = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    isAuthenticated: false,
    logout: vi.fn(),
  }),
}));

vi.mock("@/lib/theme/ThemeProvider", () => ({
  useTheme: () => ({
    theme: "light",
    setTheme: vi.fn(),
    toggleTheme: vi.fn(),
  }),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    interactions = {
      create: mockInteractionsCreate,
      get: mockInteractionsGet,
    };
  },
}));

import { POST as analyzeFilePost } from "@/app/api/gemini/analyze-file/route";
import { POST as chatPost } from "@/app/api/gemini/chat/route";
import { GET as deepResearchGet } from "@/app/api/gemini/deep-research/[id]/route";
import { POST as deepResearchPost } from "@/app/api/gemini/deep-research/route";
import { GET as publicationsGet } from "@/app/api/publications/route";
import { MarketingLanding } from "@/components/marketing/MarketingLanding";
import { resetGeminiRateLimitsForTest } from "@/lib/gemini/serverClient";
import type { PublishedResearchArticle } from "@/lib/research/publishedSuggestions";

function makeArticle(
  overrides: Partial<PublishedResearchArticle> = {},
): PublishedResearchArticle {
  return {
    id: "pub-live-1",
    slug: "hdfc-bank-nim-cycle",
    canonicalUrl: "/blog/hdfc-bank-nim-cycle",
    title: "HDFC Bank NIM Normalization Watch",
    description: "Evaluating deposit repricing and loan-to-deposit ratio trends.",
    category: "Banking & Financials",
    publishedAt: "2026-12-10T10:00:00Z",
    status: "published",
    visibility: "public",
    readingMinutes: 6,
    symbol: "HDFCBANK",
    suggestedQuestion:
      "Assess HDFC Bank net interest margin and deposit growth trends.",
    recommendedMode: "full",
    sections: [
      {
        heading: "Key Margin Drivers",
        body: "Track funding mix and CASA share across quarters.",
      },
    ],
    ...overrides,
  };
}

describe("G05D V4.1 Acceptance — Dynamic Publications Lifecycle", () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  });

  it("reflects publish -> edit -> unpublish/private -> delete immediately without rebuild", async () => {
    process.env.DSP_PUBLICATIONS_API_URL =
      "https://cms.dspaiindicator.internal/publications";
    let backendPool: PublishedResearchArticle[] = [makeArticle()];

    globalThis.fetch = vi.fn().mockImplementation(async () => ({
      ok: true,
      json: async () => ({ articles: backendPool }),
    })) as unknown as typeof fetch;

    // 1. Publish -> appears immediately with no-store header
    const res1 = await publicationsGet(
      new NextRequest("http://localhost:3000/api/publications?limit=12"),
    );
    const body1 = (await res1.json()) as {
      source: string;
      count: number;
      articles: PublishedResearchArticle[];
    };
    expect(res1.headers.get("Cache-Control")).toContain("no-store");
    expect(body1.source).toBe("backend");
    expect(body1.count).toBe(1);
    expect(body1.articles[0]?.title).toBe("HDFC Bank NIM Normalization Watch");

    // 2. Edit -> updated title and summary appear immediately
    backendPool = [
      makeArticle({
        title: "HDFC Bank Q3 Margin Inflection Updated",
        description: "Updated after Q3 deposit mix disclosure.",
      }),
    ];
    const res2 = await publicationsGet(
      new NextRequest("http://localhost:3000/api/publications?limit=12"),
    );
    const body2 = (await res2.json()) as { articles: PublishedResearchArticle[] };
    expect(body2.articles[0]?.title).toBe(
      "HDFC Bank Q3 Margin Inflection Updated",
    );
    expect(body2.articles[0]?.description).toContain("Q3 deposit mix");

    // 3. Unpublish (draft) + Private article -> excluded completely
    backendPool = [
      makeArticle({ id: "draft-1", status: "draft" }),
      makeArticle({ id: "priv-1", visibility: "private" }),
    ];
    const res3 = await publicationsGet(
      new NextRequest("http://localhost:3000/api/publications?limit=12"),
    );
    const body3 = (await res3.json()) as { count: number; articles: unknown[] };
    expect(body3.count).toBe(0);
    expect(body3.articles).toEqual([]);

    // 4. Delete -> removed completely
    backendPool = [];
    const res4 = await publicationsGet(
      new NextRequest("http://localhost:3000/api/publications?limit=12"),
    );
    const body4 = (await res4.json()) as { count: number; articles: unknown[] };
    expect(body4.count).toBe(0);
    expect(body4.articles).toEqual([]);
  });

  it("never leaks dev-fixture articles in production when DSP_PUBLICATIONS_API_URL is unset", async () => {
    delete process.env.DSP_PUBLICATIONS_API_URL;
    delete process.env.NEXT_PUBLIC_PREVIEW_MODE;
    delete process.env.DSP_ALLOW_DEV_PUBLICATIONS;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";

    const res = await publicationsGet(
      new NextRequest("http://localhost:3000/api/publications?limit=12"),
    );
    const body = (await res.json()) as {
      source: string;
      count: number;
      articles: unknown[];
    };
    expect(body.source).toBe("unconfigured");
    expect(body.count).toBe(0);
    expect(body.articles).toEqual([]);
  });
});

describe("G05D V4.1 Acceptance — Mocked Gemini API Routes (Zero Live Paid Calls)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    resetGeminiRateLimitsForTest();
    process.env = { ...originalEnv };
    process.env.GEMINI_API_KEY = "mock-test-key-never-called-live";
    delete process.env.DSP_GEMINI_REQUIRE_AUTH;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetGeminiRateLimitsForTest();
  });

  it("validates /api/gemini/chat input, auth gate, mocked response parsing, rate limit, and error sanitization", async () => {
    const unauthRes = await chatPost(
      new Request("http://localhost:3000/api/gemini/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "10.0.0.2",
        },
        body: JSON.stringify({ message: "Explain ROE vs ROCE" }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    const badReq = new Request("http://localhost:3000/api/gemini/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-session-token",
        "x-forwarded-for": "10.0.0.1",
      },
      body: JSON.stringify({ message: "   " }),
    });
    const badRes = await chatPost(badReq);
    expect(badRes.status).toBe(400);

    mockInteractionsCreate.mockResolvedValueOnce({
      id: "int-mock-101",
      steps: [
        {
          type: "google_search_call",
          arguments: { queries: ["Infosys FY26 ROCE"] },
        },
        {
          type: "google_search_result",
          result: [
            { url: "https://www.infosys.com/investors", title: "Infosys IR" },
          ],
        },
        {
          type: "model_output",
          content: [
            {
              type: "text",
              text: "ROCE measures return on total capital employed.",
            },
          ],
        },
      ],
    });

    const okRes = await chatPost(
      new Request("http://localhost:3000/api/gemini/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer valid-session-token",
          "x-forwarded-for": "10.0.0.2",
        },
        body: JSON.stringify({
          message: "Explain ROE vs ROCE",
          useGoogleSearch: true,
          symbol: "INFY",
        }),
      }),
    );
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      id: string;
      text: string;
      queries: string[];
      citations: Array<{ url: string; title: string }>;
    };
    expect(okBody.id).toBe("int-mock-101");
    expect(okBody.text).toContain("ROCE measures return");
    expect(okBody.queries).toEqual(["Infosys FY26 ROCE"]);
    expect(okBody.citations[0]?.url).toBe("https://www.infosys.com/investors");

    mockInteractionsCreate.mockRejectedValueOnce(
      new Error("API key mock-test-key-never-called-live rejected 403"),
    );
    const errRes = await chatPost(
      new Request("http://localhost:3000/api/gemini/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer valid-session-token",
          "x-forwarded-for": "10.0.0.3",
        },
        body: JSON.stringify({ message: "Check margin trend" }),
      }),
    );
    expect(errRes.status).toBe(503);
    const errBody = (await errRes.json()) as { error: string };
    expect(errBody.error).not.toContain("mock-test-key");

    mockInteractionsCreate.mockResolvedValue({
      id: "int-rl",
      output_text: "ok",
      steps: [],
    });
    for (let i = 0; i < 24; i++) {
      const r = await chatPost(
        new Request("http://localhost:3000/api/gemini/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer valid-session-token",
            "x-forwarded-for": "10.0.0.99",
          },
          body: JSON.stringify({ message: `Query ${i}` }),
        }),
      );
      expect(r.status).toBe(200);
    }
    const limited = await chatPost(
      new Request("http://localhost:3000/api/gemini/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer valid-session-token",
          "x-forwarded-for": "10.0.0.99",
        },
        body: JSON.stringify({ message: "Query 25" }),
      }),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });

  it("validates /api/gemini/deep-research start, poll, and invalid ID rejection (mocked)", async () => {
    process.env.DSP_ENABLE_PAID_AGENTS = "true";
    mockInteractionsCreate.mockResolvedValueOnce({
      id: "dr-mock-77",
      status: "in_progress",
    });

    const startRes = await deepResearchPost(
      new Request("http://localhost:3000/api/gemini/deep-research", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer valid-session-token",
          "x-forwarded-for": "10.0.1.1",
        },
        body: JSON.stringify({
          query: "Analyze IT services deal pipeline",
          symbol: "TCS",
        }),
      }),
    );
    expect(startRes.status).toBe(200);
    const startBody = (await startRes.json()) as { id: string; status: string };
    expect(startBody.id).toBe("dr-mock-77");
    expect(startBody.status).toBe("in_progress");

    const badPoll = await deepResearchGet(
      new Request("http://localhost:3000/api/gemini/deep-research/..%2Fsecret", {
        headers: { Authorization: "Bearer valid-session-token" },
      }),
      { params: Promise.resolve({ id: "../secret" }) },
    );
    expect(badPoll.status).toBe(400);

    mockInteractionsGet.mockResolvedValueOnce({
      id: "dr-mock-77",
      status: "completed",
      steps: [
        {
          type: "thought",
          summary: [{ text: "Checking quarterly TCV trends" }],
        },
        {
          type: "model_output",
          content: [
            { type: "text", text: "Executive Summary: Strong order book." },
          ],
        },
      ],
    });
    const okPoll = await deepResearchGet(
      new Request("http://localhost:3000/api/gemini/deep-research/dr-mock-77", {
        headers: { Authorization: "Bearer valid-session-token" },
      }),
      { params: Promise.resolve({ id: "dr-mock-77" }) },
    );
    expect(okPoll.status).toBe(200);
    const pollBody = (await okPoll.json()) as {
      status: string;
      text: string;
      thoughts: string[];
    };
    expect(pollBody.status).toBe("completed");
    expect(pollBody.text).toContain("Strong order book");
    expect(pollBody.thoughts).toContain("Checking quarterly TCV trends");
  });

  it("validates /api/gemini/analyze-file type validation and mocked CSV analysis", async () => {
    const badForm = new FormData();
    badForm.append(
      "file",
      new File(["binary"], "malware.exe", { type: "application/octet-stream" }),
    );
    const badRes = await analyzeFilePost(
      new Request("http://localhost:3000/api/gemini/analyze-file", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session-token",
          "x-forwarded-for": "10.0.2.1",
        },
        body: badForm,
      }),
    );
    expect(badRes.status).toBe(400);

    mockInteractionsCreate.mockResolvedValueOnce({
      id: "file-mock-1",
      steps: [
        {
          type: "model_output",
          content: [
            { type: "text", text: "Revenue grew 12% YoY in the uploaded CSV." },
          ],
        },
      ],
    });
    const csvBytes = new TextEncoder().encode("Year,Revenue\n2025,100\n2026,112");
    const csvFile = {
      name: "summary.csv",
      type: "text/csv",
      size: csvBytes.byteLength,
      arrayBuffer: async () => csvBytes.buffer,
    };
    const mockFormData = {
      get: (key: string) =>
        key === "file" ? csvFile : key === "prompt" ? "Summarize growth" : null,
    };

    const okReq = {
      headers: new Headers({
        Authorization: "Bearer valid-session-token",
        "x-forwarded-for": "10.0.2.1",
      }),
      formData: async () => mockFormData,
    } as unknown as Request;
    const okRes = await analyzeFilePost(okReq);
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as {
      fileName: string;
      mimeType: string;
      text: string;
    };
    expect(okBody.fileName).toBe("summary.csv");
    expect(okBody.mimeType).toBe("text/csv");
    expect(okBody.text).toContain("12% YoY");
  });
});

describe("G05D V4.1 Acceptance — Two-Mode Search, Disambiguation, IME & Suggestions UI", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/publications")) {
        return {
          ok: true,
          json: async () => ({
            source: "backend",
            count: 1,
            articles: [makeArticle()],
          }),
        };
      }
      if (url.includes("/api/gemini/chat")) {
        return {
          ok: true,
          json: async () => ({
            id: "mock-inline-1",
            model: "gemini-4-hydrogen",
            useGoogleSearch: true,
            text: "No listed equity symbol matched that query; here is general research guidance.",
            citations: [],
            queries: [],
          }),
        };
      }
      return { ok: false, json: async () => ({ error: "unexpected" }) };
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
  });

  it("renders exactly two primary modes, disambiguates ambiguous queries preserving mode, guards IME, and populates composer on suggestion click without auto-running", async () => {
    render(<MarketingLanding />);

    const simpleBtn = screen.getByRole("button", { name: /^Simple Search$/i });
    const detailedBtn = screen.getByRole("button", {
      name: /^Detailed DSP AI Analysis$/i,
    });
    expect(simpleBtn).toBeTruthy();
    expect(detailedBtn).toBeTruthy();
    expect(simpleBtn.getAttribute("aria-pressed")).toBe("true");
    expect(detailedBtn.getAttribute("aria-pressed")).toBe("false");

    await waitFor(() => {
      expect(screen.getByText(/HDFC Bank NIM Normalization Watch/i)).toBeTruthy();
    });
    fireEvent.click(
      screen.getByText(/HDFC Bank NIM Normalization Watch/i).closest("button")!,
    );
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(textarea.value).toContain("HDFC Bank net interest margin");
    expect(detailedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(mockRouterPush).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea, {
      key: "Enter",
      keyCode: 229,
      isComposing: true,
    });
    expect(mockRouterPush).not.toHaveBeenCalled();

    fireEvent.focus(textarea);
    fireEvent.change(textarea, { target: { value: "Bank" } });
    await waitFor(() => {
      expect(screen.getByText("HDFC Bank")).toBeTruthy();
      expect(screen.getByText("ICICI Bank")).toBeTruthy();
    });
    fireEvent.click(screen.getByText("HDFC Bank").closest("button")!);
    expect(mockRouterPush).toHaveBeenCalledWith(
      "/analysis?symbol=HDFCBANK&mode=full&intent=dsp_indicator",
    );

    mockRouterPush.mockClear();
    fireEvent.click(simpleBtn);
    fireEvent.change(textarea, { target: { value: "NotARealStockXYZ123" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => {
      expect(
        screen.getByText(/No listed equity symbol matched that query/i),
      ).toBeTruthy();
    });
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});
