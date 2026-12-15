/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { CopilotLayout } from "@/components/copilot/CopilotLayout";
import { Sidebar } from "@/components/layout/Sidebar";
import {
  extractCandidateSymbol,
  modeForRecipeCategory,
  resolveCompleteDspUrl,
  resolveResearchModes,
} from "@/lib/copilot/researchModes";
import {
  appendEvidenceGuardrails,
  DSP_EVIDENCE_GUARDRAIL_PREFIX,
  recipesFor,
} from "@/lib/copilot/researchRecipes";
import {
  getAdminNavigation,
  getInvestorNavigation,
  isActivePath,
} from "@/lib/shell";

const authState: {
  status: string;
  session: {
    accessToken: string;
    permissions?: string[];
    roles?: string[];
  } | null;
  user: {
    displayName: string;
    permissions?: string[];
    roles?: string[];
  } | null;
} = {
  status: "authenticated",
  session: {
    accessToken: "tok",
    permissions: ["read_research"],
    roles: ["analyst"],
  },
  user: {
    displayName: "Asha Analyst",
    permissions: ["read_research"],
    roles: ["analyst"],
  },
};

let mockedResearchSession: {
  ticker: string;
  company: string;
  exchange: string;
  request: { ticker: string };
  response: { analysis_id: string };
  savedAt: string;
} | null = null;

vi.mock("@/lib/auth/AuthProvider", () => ({
  useAuth: () => authState,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/copilot",
}));

vi.mock("@/providers/PersistenceProvider", () => ({
  usePersistence: () => ({
    persistCopilotConversations: vi.fn(),
  }),
}));

vi.mock("@/lib/research/sessionStore", () => ({
  loadResearchSession: () => mockedResearchSession,
}));

vi.mock("@/lib/copilot/sessionArchive", () => ({
  archiveResearchSession: vi.fn(),
  listArchivedSessions: () => [],
}));

const copilotV2ChatMock = vi.fn();
const capabilitiesMock = vi.fn();

vi.mock("@/lib/api/client", () => ({
  api: {
    copilotV2Chat: (...args: unknown[]) => copilotV2ChatMock(...args),
    copilotHistoryList: vi.fn(async () => ({ ok: true, conversations: [] })),
    copilotHistoryDelete: vi.fn(async () => ({ ok: true, deleted: true })),
    capabilities: (...args: unknown[]) => capabilitiesMock(...args),
  },
}));

describe("G05A / C01A research modes & guardrails", () => {
  it("routes Complete DSP Analysis via canonical buildAnalysisUrl contract", () => {
    expect(resolveCompleteDspUrl()).toBe("/analysis?mode=full&intent=dsp_indicator");
    expect(resolveCompleteDspUrl("infy")).toBe(
      "/analysis?symbol=INFY&mode=full&intent=dsp_indicator",
    );
  });

  it("gates unverified capabilities by default and enables them when backend advertises tokens", () => {
    const defaultModes = resolveResearchModes(null);
    expect(defaultModes.find((m) => m.id === "complete_dsp")?.available).toBe(true);
    expect(defaultModes.find((m) => m.id === "buffett")?.available).toBe(true);
    expect(defaultModes.find((m) => m.id === "dcf")?.available).toBe(true);
    expect(defaultModes.find((m) => m.id === "technical")?.available).toBe(false);
    expect(defaultModes.find((m) => m.id === "screening")?.available).toBe(false);
    expect(defaultModes.find((m) => m.id === "backtesting")?.available).toBe(false);

    const enabledModes = resolveResearchModes({
      analytical_modules: ["technical_analysis", "backtesting_engine"],
      platform_capabilities: ["nl_screening"],
    });
    expect(enabledModes.find((m) => m.id === "technical")?.available).toBe(true);
    expect(enabledModes.find((m) => m.id === "screening")?.available).toBe(true);
    expect(enabledModes.find((m) => m.id === "backtesting")?.available).toBe(true);
  });

  it("extracts candidate tickers while ignoring financial acronyms", () => {
    expect(extractCandidateSymbol("Evaluate INFY ROE and DCF valuation")).toBe("INFY");
    expect(extractCandidateSymbol("Compare RELIANCE.NS vs TCS")).toBe("RELIANCE.NS");
    expect(extractCandidateSymbol("Explain ROE and DCF margin of safety")).toBeNull();
  });

  it("applies DSP evidence guardrails idempotently", () => {
    const once = appendEvidenceGuardrails("Assess TCS capital allocation");
    expect(once).toContain(DSP_EVIDENCE_GUARDRAIL_PREFIX);
    expect(appendEvidenceGuardrails(once)).toBe(once);
    expect(appendEvidenceGuardrails("   ")).toBe("");
  });

  it("maps recipe categories to canonical research modes", () => {
    expect(modeForRecipeCategory("Valuation")).toBe("dcf");
    expect(modeForRecipeCategory("Compare")).toBe("compare");
    expect(modeForRecipeCategory("Companies")).toBe("deep");
  });
});

describe("G05A / C01A conversational workspace UI", () => {
  beforeEach(() => {
    cleanup();
    mockedResearchSession = null;
    copilotV2ChatMock.mockReset();
    capabilitiesMock.mockReset();
    capabilitiesMock.mockResolvedValue({
      analytical_modules: ["dsp_core"],
      platform_capabilities: ["copilot_v2"],
    });
    copilotV2ChatMock.mockResolvedValue({
      ok: true,
      result: {
        conversation_id: "srv-g05a",
        intent: "company",
        answer: "## Evidence Summary\nVerified institutional overview.",
        unavailable: false,
        sources: [{ engine: "research_engine", detail: "verified" }],
      },
    });
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("renders prominent Complete DSP Analysis CTA with dynamic symbol routing", () => {
    render(<CopilotLayout />);
    const cta = screen.getByTestId("complete-dsp-analysis-cta");
    expect(cta.getAttribute("href")).toBe("/analysis?mode=full&intent=dsp_indicator");

    const symbolInput = screen.getByTestId("complete-dsp-symbol-input");
    fireEvent.change(symbolInput, { target: { value: "tcs" } });
    expect(cta.getAttribute("href")).toBe(
      "/analysis?symbol=TCS&mode=full&intent=dsp_indicator",
    );
  });

  it("inserts concise editable recipe text in composer and appends guardrails only on outbound submit", async () => {
    render(<CopilotLayout />);
    const companyRecipe = recipesFor("Companies")[0]!;
    fireEvent.click(screen.getByTestId(`research-recipe-${companyRecipe.id}`));

    const input = screen.getByLabelText("Copilot message") as HTMLTextAreaElement;
    expect(input.value).toBe(companyRecipe.prompt);
    expect(input.value).not.toContain(DSP_EVIDENCE_GUARDRAIL_PREFIX);

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(copilotV2ChatMock).toHaveBeenCalledTimes(1));
    const [payload] = copilotV2ChatMock.mock.calls[0]!;
    expect(payload.message).toContain(companyRecipe.prompt);
    expect(payload.message).toContain(DSP_EVIDENCE_GUARDRAIL_PREFIX);
    expect(screen.getByText(companyRecipe.prompt)).toBeTruthy();
  });

  it("wires verified research modes to backend params and disables unverified upcoming modes", async () => {
    render(<CopilotLayout />);

    const technicalBtn = screen.getByTestId("composer-mode-technical");
    expect(technicalBtn.hasAttribute("disabled")).toBe(true);
    expect(technicalBtn.textContent).toContain("Upcoming");

    const buffettBtn = screen.getByTestId("composer-mode-buffett");
    fireEvent.click(buffettBtn);
    expect(buffettBtn.getAttribute("aria-pressed")).toBe("true");

    const input = screen.getByLabelText("Copilot message");
    fireEvent.change(input, { target: { value: "Evaluate INFY moat durability" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

    await waitFor(() => expect(copilotV2ChatMock).toHaveBeenCalledTimes(1));
    const [payload] = copilotV2ChatMock.mock.calls[0]!;
    expect(payload.mode).toBe("buffett");
    expect(payload.buffett_mode).toBe(true);
  });

  it("does not submit on Shift+Enter and supports clearing active security context", () => {
    mockedResearchSession = {
      ticker: "HDFCBANK",
      company: "HDFC Bank",
      exchange: "NSE",
      request: { ticker: "HDFCBANK" },
      response: { analysis_id: "an-1" },
      savedAt: "2026-12-15T00:00:00Z",
    };

    render(<CopilotLayout />);
    expect(screen.getByTestId("composer-security-context").textContent).toContain(
      "HDFCBANK",
    );

    const input = screen.getByLabelText("Copilot message");
    fireEvent.change(input, { target: { value: "Line 1" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(copilotV2ChatMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Clear security context" }));
    expect(screen.queryByTestId("composer-security-context")).toBeNull();
  });

  it("surfaces inline safe error state with working retry on failed submission", async () => {
    copilotV2ChatMock
      .mockRejectedValueOnce(new Error("Temporary research service timeout"))
      .mockResolvedValueOnce({
        ok: true,
        result: {
          conversation_id: "srv-retry",
          intent: "company",
          answer: "Recovered evidence response.",
          unavailable: false,
          sources: [],
        },
      });

    render(<CopilotLayout />);
    const input = screen.getByLabelText("Copilot message");
    fireEvent.change(input, { target: { value: "Check INFY cash flow" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(screen.getByTestId("copilot-error-banner").textContent).toContain(
        "Unable to reach the DSP research service",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(copilotV2ChatMock).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(screen.queryByTestId("copilot-error-banner")).toBeNull();
      expect(screen.getAllByText("Recovered evidence response.").length).toBeGreaterThan(0);
    });
  });
});

describe("G05A / C01A 5-section investor navigation & RBAC admin separation", () => {
  beforeEach(() => {
    cleanup();
    authState.session = {
      accessToken: "tok",
      permissions: ["read_research"],
      roles: ["analyst"],
    };
    authState.user = {
      displayName: "Asha Analyst",
      permissions: ["read_research"],
      roles: ["analyst"],
    };
  });

  it("returns exact 5 investor sections and excludes /advisor and admin consoles", () => {
    const sections = getInvestorNavigation(["read_research"], ["analyst"]);
    expect(sections.map((s) => s.label)).toEqual([
      "Research",
      "Explore",
      "Portfolio",
      "Saved",
      "Account",
    ]);
    const allHrefs = sections.flatMap((s) => s.items.map((i) => i.href));
    expect(allHrefs).not.toContain("/advisor");
    expect(allHrefs).not.toContain("/admin");
    expect(allHrefs).not.toContain("/control-center");
    expect(allHrefs).toContain("/analysis?mode=full&intent=dsp_indicator");
  });

  it("strictly gates Administration navigation behind admin/owner RBAC claims", () => {
    expect(getAdminNavigation([], [])).toEqual([]);
    expect(getAdminNavigation(["read_research"], ["analyst"])).toEqual([]);
    expect(getAdminNavigation(["read_research"], ["portfolio_manager"])).toEqual([]);

    const adminItems = getAdminNavigation(
      ["read_research", "manage_users", "configure_platform"],
      ["administrator"],
    );
    expect(adminItems.some((i) => i.href === "/admin")).toBe(true);
    expect(adminItems.some((i) => i.href === "/control-center")).toBe(true);
  });

  it("handles query-bearing hrefs in isActivePath", () => {
    expect(isActivePath("/analysis", "/analysis?mode=full&intent=dsp_indicator")).toBe(
      true,
    );
    expect(isActivePath("/copilot", "/analysis?mode=full&intent=dsp_indicator")).toBe(
      false,
    );
  });

  it("renders 5 sections and hides Administration for normal investors, showing it only for admins", () => {
    const { rerender } = render(
      <Sidebar collapsed={false} mobile={false} onNavigate={() => undefined} />,
    );
    expect(screen.getByTestId("sidebar-desktop-copilot")).toBeTruthy();
    expect(screen.getByTestId("sidebar-desktop-complete-dsp-cta")).toBeTruthy();
    expect(screen.getByTestId("sidebar-desktop-dashboard")).toBeTruthy();
    expect(screen.getByTestId("sidebar-desktop-portfolio")).toBeTruthy();
    expect(screen.queryByTestId("sidebar-desktop-admin-section")).toBeNull();
    expect(screen.queryByTestId("sidebar-desktop-advisor")).toBeNull();

    authState.session = {
      accessToken: "tok",
      permissions: ["read_research", "manage_users", "configure_platform"],
      roles: ["administrator"],
    };
    authState.user = {
      displayName: "Admin User",
      permissions: ["read_research", "manage_users", "configure_platform"],
      roles: ["administrator"],
    };

    rerender(<Sidebar collapsed={false} mobile={false} onNavigate={() => undefined} />);
    expect(screen.getByTestId("sidebar-desktop-admin-section")).toBeTruthy();
    expect(screen.getByTestId("sidebar-desktop-admin")).toBeTruthy();
  });

  it("invokes onNavigate when tapping links in mobile drawer mode", () => {
    const onNavigate = vi.fn();
    render(<Sidebar collapsed={false} mobile onNavigate={onNavigate} />);
    fireEvent.click(screen.getByTestId("sidebar-mobile-copilot"));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
