// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";

afterEach(() => {
  cleanup();
});

const pushMock = vi.fn();
const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      id: "user-1",
      displayName: "Abhishek Pawar",
      role: "investor",
      roles: ["investor"],
      permissions: [],
    },
    session: { accessToken: "mock-token", roles: ["investor"], permissions: [] },
    status: "authenticated",
    logout: vi.fn(),
  }),
}));

vi.mock("@/providers/ThemeProvider", () => ({
  useTheme: () => ({
    mode: "light",
    resolved: "light",
    setMode: vi.fn(),
    cycleMode: vi.fn(),
  }),
}));

import { ModernAnalysisResult } from "@/components/company-analysis/ModernAnalysisResult";
import { MarketingLanding } from "@/components/marketing/MarketingLanding";
import { ResearchProgress } from "@/components/research/ResearchProgress";
import { ConversationalWorkspaceShell } from "@/components/shell/ConversationalWorkspaceShell";
import { useDashboardPrefsStore } from "@/lib/dashboard";
import {
  groupConversationsByDate,
  useResearchConversationStore,
} from "@/lib/research/conversationHistoryStore";
import {
  buildDetailedDspStages,
  buildSimpleSearchStages,
} from "@/lib/research/researchProgress";
import { useUiStore } from "@/lib/shell";

describe("ResearchProgress component & workflow stages", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T10:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders indeterminate progress when total steps are unknown and measures real elapsed seconds without fabricating stage completion", () => {
    const stages = buildDetailedDspStages({
      status: "running",
      symbol: "INFY",
      companyName: "Infosys",
      exchange: "NSE",
      sector: "Information Technology",
    });

    render(
      <ResearchProgress
        mode="detailed"
        status="running"
        currentActivity="Running authoritative DSP AI Indicator analysis for INFY…"
        subjectLabel="Infosys · INFY"
        startedAt={Date.now()}
        completedSteps={null}
        totalSteps={null}
        stages={stages}
        defaultExpanded
      />,
    );

    const bar = screen.getByTestId("research-progress-bar");
    expect(bar.getAttribute("data-indeterminate")).toBe("true");
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    expect(screen.getByTestId("research-progress-elapsed").textContent).toContain("0s");

    // Advance 9 real seconds — elapsed time increments truthfully, but server stages stay queued/active (never faked!)
    act(() => {
      vi.advanceTimersByTime(9000);
    });

    expect(screen.getByTestId("research-progress-elapsed").textContent).toContain("9s");
    const details = screen.getByTestId("research-progress-details");
    const healthStage = details.querySelector('[data-stage-id="health_score"]');
    expect(healthStage?.getAttribute("data-stage-status")).toBe("pending");
  });

  it("renders determinate step fraction only when completedSteps and totalSteps are genuinely provided", () => {
    render(
      <ResearchProgress
        mode="simple"
        status="running"
        currentActivity="Verifying sources…"
        completedSteps={2}
        totalSteps={4}
        stages={buildSimpleSearchStages({ status: "running", hasSymbol: true })}
      />,
    );

    const bar = screen.getByTestId("research-progress-bar");
    expect(bar.getAttribute("data-indeterminate")).toBe("false");
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByTestId("research-progress-steps").textContent).toBe("2/4 steps");
  });

  it("tailors Detailed DSP valuation stage truthfully for Banking/NBFC vs industrial securities", () => {
    const bankStages = buildDetailedDspStages({
      status: "running",
      symbol: "HDFCBANK",
      sector: "Financial Services",
    });
    const techStages = buildDetailedDspStages({
      status: "running",
      symbol: "INFY",
      sector: "Information Technology",
    });

    const bankValuation = bankStages.find((s) => s.id === "valuation");
    const techValuation = techStages.find((s) => s.id === "valuation");

    expect(bankValuation?.label).toMatch(/Banking & NBFC valuation/i);
    expect(techValuation?.label).toMatch(/DCF & margin of safety/i);
  });

  it("supports expandable activity details, truthful cancellation, timeout, partial-data, and retry controls", () => {
    const onCancel = vi.fn();
    const onRetry = vi.fn();

    const { rerender } = render(
      <ResearchProgress
        mode="simple"
        status="running"
        currentActivity="Retrieving grounded financial research…"
        stages={buildSimpleSearchStages({ status: "running" })}
        onCancel={onCancel}
        cancellationNote="Aborts the browser request immediately if you stop waiting."
      />,
    );

    expect(screen.queryByTestId("research-progress-details")).toBeNull();
    fireEvent.click(screen.getByTestId("research-progress-toggle"));
    expect(screen.getByTestId("research-progress-details")).toBeTruthy();

    fireEvent.click(screen.getByTestId("research-progress-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <ResearchProgress
        mode="simple"
        status="timeout"
        currentActivity="Research request timed out"
        errorMessage="Exceeded wait threshold."
        stages={buildSimpleSearchStages({ status: "timeout" })}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("research-progress-error").textContent).toContain(
      "Exceeded wait threshold.",
    );
    fireEvent.click(screen.getByTestId("research-progress-retry"));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <ResearchProgress
        mode="simple"
        status="partial"
        currentActivity="Partial research data returned"
        partialDataNote="Missing upstream financial inputs were not fabricated."
        stages={buildSimpleSearchStages({ status: "partial" })}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByTestId("research-progress-partial").textContent).toContain(
      "not fabricated",
    );
  });
});

describe("Sliding collapsible sidebar & date-grouped conversation history", () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    useUiStore.setState({ sidebarCollapsed: false });
    useResearchConversationStore.getState().clearConversations();
    useDashboardPrefsStore.setState({ recentSearches: [] });
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1280,
    });
  });

  it("groups conversations accurately into Pinned, Today, Yesterday, Previous 7 Days, and Older", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const groups = groupConversationsByDate(
      [
        { id: "c-pinned", updatedAt: "2026-11-01T10:00:00Z", pinned: true },
        { id: "c-today", updatedAt: "2026-12-22T09:00:00Z" },
        { id: "c-yesterday", updatedAt: "2026-12-21T15:00:00Z" },
        { id: "c-week", updatedAt: "2026-12-18T12:00:00Z" },
        { id: "c-older", updatedAt: "2026-11-20T12:00:00Z" },
      ],
      now,
    );

    expect(groups.map((g) => g.key)).toEqual([
      "pinned",
      "today",
      "yesterday",
      "previous7Days",
      "older",
    ]);
  });

  it("collapses to compact desktop icon rail, persists state, and preserves child input draft without remounting", () => {
    function DraftProbe() {
      const [draft, setDraft] = useState("");
      return (
        <ConversationalWorkspaceShell activeNav="home">
          <input
            aria-label="Draft probe"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </ConversationalWorkspaceShell>
      );
    }

    render(<DraftProbe />);

    const input = screen.getByLabelText("Draft probe") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Compare Infosys vs TCS ROE" } });
    expect(input.value).toBe("Compare Infosys vs TCS ROE");

    const aside = screen.getByTestId("workspace-desktop-sidebar");
    expect(aside.getAttribute("data-sidebar-state")).toBe("expanded");

    // Collapse via sidebar collapse button -> enters compact icon rail
    fireEvent.click(screen.getByTestId("sidebar-collapse-btn"));
    expect(aside.getAttribute("data-sidebar-state")).toBe("collapsed");
    expect(screen.getByTestId("sidebar-compact-rail")).toBeTruthy();
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);

    // Child input state is 100% preserved
    expect((screen.getByLabelText("Draft probe") as HTMLInputElement).value).toBe(
      "Compare Infosys vs TCS ROE",
    );

    // Reopen via compact rail button
    fireEvent.click(screen.getByTestId("sidebar-rail-expand"));
    expect(aside.getAttribute("data-sidebar-state")).toBe("expanded");
    expect(useUiStore.getState().sidebarCollapsed).toBe(false);
    expect((screen.getByLabelText("Draft probe") as HTMLInputElement).value).toBe(
      "Compare Infosys vs TCS ROE",
    );
  });

  it("supports pin, rename, delete, switching conversations, search history, and mobile Escape drawer", () => {
    const nowIso = new Date().toISOString();
    useResearchConversationStore.getState().upsertConversation({
      id: "conv-1",
      title: "Infosys cash conversion",
      createdAt: nowIso,
      updatedAt: nowIso,
      mode: "simple",
      symbol: "INFY",
      messages: [{ id: "u1", role: "user", content: "Infosys cash conversion" }],
    });
    useDashboardPrefsStore.getState().recordSearch("HDFCBANK ROE");

    const onSelectConversation = vi.fn();
    const onSelectSearchQuery = vi.fn();

    render(
      <ConversationalWorkspaceShell
        activeNav="home"
        onSelectConversation={onSelectConversation}
        onSelectSearchQuery={onSelectSearchQuery}
      >
        <div>Workspace body</div>
      </ConversationalWorkspaceShell>,
    );

    // Search history visible & clickable
    expect(screen.getByTestId("sidebar-search-history")).toBeTruthy();
    fireEvent.click(screen.getByText("HDFCBANK ROE"));
    expect(onSelectSearchQuery).toHaveBeenCalledWith("HDFCBANK ROE");

    // Select conversation
    fireEvent.click(screen.getByText("Infosys cash conversion"));
    expect(onSelectConversation).toHaveBeenCalledTimes(1);

    // Pin conversation -> moves into Pinned group
    fireEvent.click(screen.getByLabelText("Pin Infosys cash conversion"));
    expect(screen.getByTestId("history-group-pinned")).toBeTruthy();

    // Rename conversation
    fireEvent.click(screen.getByLabelText("Rename Infosys cash conversion"));
    const renameInput = screen.getByTestId("sidebar-rename-input");
    fireEvent.change(renameInput, { target: { value: "INFY FCF Audit" } });
    fireEvent.keyDown(renameInput, { key: "Enter" });
    expect(screen.getByText("INFY FCF Audit")).toBeTruthy();

    // Delete conversation
    fireEvent.click(screen.getByLabelText("Delete INFY FCF Audit"));
    expect(screen.queryByText("INFY FCF Audit")).toBeNull();

    // Mobile drawer opens on narrow viewport and closes on Escape
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 390,
    });
    fireEvent.click(screen.getByTestId("frontpage-menu-toggle"));
    expect(screen.getByTestId("frontpage-nav-drawer")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("frontpage-nav-drawer")).toBeNull();
  });
});

describe("Mocked workflow integration (zero live Gemini calls)", () => {
  beforeEach(() => {
    pushMock.mockReset();
    replaceMock.mockReset();
    useUiStore.setState({ sidebarCollapsed: false });
    useResearchConversationStore.getState().clearConversations();
    useDashboardPrefsStore.setState({ recentSearches: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows live ResearchProgress on slow Simple Search request and truthfully aborts on Stop waiting", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(global, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/publications")) {
        return Promise.resolve(
          new Response(JSON.stringify({ articles: [] }), { status: 200 }),
        );
      }
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });

    render(<MarketingLanding />);

    const textarea = screen.getByTestId("landing-company-search");
    fireEvent.change(textarea, {
      target: { value: "What drives free cash flow conversion in IT services?" },
    });
    fireEvent.click(screen.getByTestId("landing-research-submit"));

    const progress = await screen.findByTestId("landing-research-progress");
    expect(progress.getAttribute("data-progress-status")).toBe("running");

    fireEvent.click(screen.getByTestId("landing-research-progress-cancel"));

    await waitFor(() => {
      expect(capturedSignal?.aborted).toBe(true);
      expect(
        screen
          .getByTestId("landing-research-progress")
          .getAttribute("data-progress-status"),
      ).toBe("cancelled");
    });
  });

  it("recovers from a failed Simple Search request via Retry and saves the conversation in sidebar history", async () => {
    let chatCalls = 0;
    vi.spyOn(global, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/publications")) {
        return Promise.resolve(
          new Response(JSON.stringify({ articles: [] }), { status: 200 }),
        );
      }
      chatCalls += 1;
      if (chatCalls === 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: "Upstream provider busy" }), {
            status: 503,
          }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            text: "Verified answer: ROE measures return on equity.",
            useGoogleSearch: true,
            citations: [{ title: "NSE Filing", url: "https://example.com/nse" }],
          }),
          { status: 200 },
        ),
      );
    });

    render(<MarketingLanding />);

    const textarea = screen.getByTestId("landing-company-search");
    fireEvent.change(textarea, {
      target: { value: "Explain ROE and ROCE differences for Indian banks" },
    });
    fireEvent.click(screen.getByTestId("landing-research-submit"));

    await waitFor(() => {
      expect(
        screen
          .getByTestId("landing-research-progress")
          .getAttribute("data-progress-status"),
      ).toBe("error");
    });

    fireEvent.click(screen.getByTestId("landing-research-progress-retry"));

    expect(
      await screen.findByText(/Verified answer: ROE measures return on equity/i),
    ).toBeTruthy();

    // Persisted into sidebar conversation history
    expect(
      useResearchConversationStore.getState().conversations.length,
    ).toBeGreaterThan(0);
  });

  it("renders honest Detailed DSP AI Analysis progress in ModernAnalysisResult without fabricated completion", () => {
    const onCancel = vi.fn();
    render(
      <ModernAnalysisResult
        symbol="HDFCBANK"
        query="HDFCBANK"
        setQuery={vi.fn()}
        onAnalyze={vi.fn()}
        onCancelAnalysis={onCancel}
        analyzing={true}
        analyseStartedAt={Date.now()}
        companyName="HDFC Bank"
        exchange="NSE"
        sector="Financial Services"
        view={null}
        disclaimerGate={null}
        simpleMode={false}
      />,
    );

    const progress = screen.getByTestId("analysis-research-progress");
    expect(progress.getAttribute("data-progress-mode")).toBe("detailed");
    expect(progress.getAttribute("data-progress-status")).toBe("running");
    expect(
      screen
        .getByTestId("analysis-research-progress-bar")
        .getAttribute("data-indeterminate"),
    ).toBe("true");
    expect(screen.getByText(/Banking & NBFC valuation/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("analysis-research-progress-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
