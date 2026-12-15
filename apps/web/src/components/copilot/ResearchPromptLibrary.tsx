"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";

import {
  RESEARCH_CATEGORIES,
  recipesFor,
  type ResearchCategory,
  type ResearchRecipe,
} from "@/lib/copilot/researchRecipes";
import {
  modeForRecipeCategory,
  resolveCompleteDspUrl,
  type ResearchModeId,
} from "@/lib/copilot/researchModes";

export function ResearchPromptLibrary({
  onChoose,
  disabled,
  activeTicker,
}: {
  onChoose: (prompt: string, suggestedMode?: ResearchModeId, recipe?: ResearchRecipe) => void;
  disabled?: boolean;
  activeTicker?: string | null;
}) {
  const completeLinkRef = useRef<HTMLAnchorElement | null>(null);
  const [category, setCategory] = useState<ResearchCategory>("Companies");
  const [symbolInput, setSymbolInput] = useState(activeTicker ?? "");

  const effectiveSymbol = symbolInput.trim() || activeTicker?.trim() || null;
  const completeDspHref = resolveCompleteDspUrl(effectiveSymbol);

  function handleCompleteDspSubmit(event: FormEvent) {
    event.preventDefault();
    completeLinkRef.current?.click();
  }

  return (
    <section
      className="mx-auto w-full max-w-3xl space-y-6 py-3"
      aria-label="Research prompt library"
    >
      <div className="space-y-2 text-center">
        <p className="text-xs font-medium tracking-wide text-[var(--muted)]">
          DSP Research Workspace
        </p>
        <h2 className="mx-auto max-w-2xl text-2xl font-semibold tracking-tight text-[var(--fg)] [text-wrap:balance] sm:text-3xl">
          Understand the investment, not just the price.
        </h2>
        <p className="mx-auto max-w-xl text-sm leading-relaxed text-[var(--muted)]">
          Run the authoritative Complete DSP Analysis protocol or start a focused
          research conversation backed by verified evidence.
        </p>
      </div>

      {/* Flagship Complete DSP Analysis entry point */}
      <div
        data-testid="complete-dsp-analysis-panel"
        className="rounded-xl border border-[#c8a24a]/40 bg-[var(--surface-2)]/70 p-4 sm:p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--fg)]">
              <ShieldCheck
                className="size-4 shrink-0 text-[#c8a24a]"
                aria-hidden="true"
              />
              <span>Complete DSP Analysis</span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              Authoritative full DSP protocol: Financial Health, Business Quality,
              Economic Moat, Management, DCF Valuation, and Investment Committee.
            </p>
          </div>

          <form
            onSubmit={handleCompleteDspSubmit}
            className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={symbolInput}
              onChange={(e) => setSymbolInput(e.target.value)}
              placeholder="Ticker (e.g. INFY, TCS)"
              aria-label="Symbol for Complete DSP Analysis"
              data-testid="complete-dsp-symbol-input"
              className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-mono text-xs text-[var(--fg)] placeholder:text-[var(--muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c8a24a] sm:w-44"
            />
            <Link
              ref={completeLinkRef}
              href={completeDspHref}
              data-testid="complete-dsp-analysis-cta"
              className="inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#c8a24a]/60 bg-[#0f172a] px-4 py-2 text-xs font-semibold text-[#f8fafc] transition-colors hover:border-[#c8a24a] hover:bg-[#1e293b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c8a24a]"
            >
              <span>Run Complete DSP Analysis</span>
              <ArrowRight className="size-3.5 shrink-0 text-[#c8a24a]" aria-hidden="true" />
            </Link>
          </form>
        </div>
      </div>

      {/* Category selector */}
      <div className="space-y-3">
        <div
          role="group"
          aria-label="Research categories"
          className="flex flex-wrap justify-center gap-1.5"
        >
          {RESEARCH_CATEGORIES.map((item) => {
            const active = category === item;
            return (
              <button
                key={item}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(item)}
                disabled={disabled}
                className={`min-h-9 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 disabled:opacity-50 ${
                  active
                    ? "border-[#c8a24a]/70 bg-[#0f172a] text-[#f8fafc]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-2)]"
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>

        {/* Concise editable templates (guardrails applied cleanly on submit) */}
        <div className="grid gap-3 sm:grid-cols-2">
          {recipesFor(category).map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              disabled={disabled}
              data-testid={`research-recipe-${recipe.id}`}
              onClick={() =>
                onChoose(recipe.prompt, modeForRecipeCategory(recipe.category), recipe)
              }
              className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[#c8a24a]/50 hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
            >
              <span className="block text-sm font-medium text-[var(--fg)]">
                {recipe.title}
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-[var(--muted)]">
                {recipe.description}
              </span>
            </button>
          ))}
        </div>
      </div>

      <p className="text-center text-xs text-[var(--muted)]">
        Educational research · Edit the security and assumptions before sending ·
        Evidence guardrails apply automatically on submission.
      </p>
    </section>
  );
}
