"use client";

import { useRouter } from "next/navigation";

import { StockResearchReport } from "@/components/company-analysis/StockResearchReport";
import { ConversationalWorkspaceShell } from "@/components/shell/ConversationalWorkspaceShell";
import { PENDING_FRONT_PAGE_PROMPT_KEY } from "@/components/marketing/MarketingLanding";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { ResearchView } from "@/lib/research/mapResearchView";

export function CompanyResearchLayout({
  view,
  onRefresh,
}: {
  view: ResearchView;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const displayName = user?.displayName?.trim() || "Investor";

  function handleFollowUp(prompt: string) {
    try {
      window.sessionStorage.setItem(
        PENDING_FRONT_PAGE_PROMPT_KEY,
        JSON.stringify({
          prompt,
          mode: "buffett",
          symbol: view.ticker,
        }),
      );
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
    router.push("/copilot");
  }

  return (
    <ConversationalWorkspaceShell
      activeNav="analysis"
      activeSymbol={view.ticker}
      onNewResearch={() => router.push("/analysis")}
    >
      <StockResearchReport
        view={view}
        displayName={displayName}
        onRefresh={onRefresh}
        onFollowUpPrompt={handleFollowUp}
      />
    </ConversationalWorkspaceShell>
  );
}
