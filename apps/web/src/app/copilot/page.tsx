import type { Metadata } from "next";
import { Suspense } from "react";

import { StitchCopilotWorkspace } from "@/components/stitch/StitchCopilotWorkspace";

export const metadata: Metadata = {
  title: "AI Research Workspace",
  description: "Conversational Simple Search and Detailed DSP AI Analysis workspace.",
};

export default function CopilotPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-[var(--muted)]">Loading research workspace…</div>}>
      <StitchCopilotWorkspace />
    </Suspense>
  );
}
