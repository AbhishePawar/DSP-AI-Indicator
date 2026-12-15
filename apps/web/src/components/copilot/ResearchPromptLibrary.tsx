"use client";

import { useState } from "react";
import {
  RESEARCH_CATEGORIES,
  recipesFor,
  evidenceAwareQuestion,
  type ResearchCategory,
} from "@/lib/copilot/researchRecipes";

export function ResearchPromptLibrary({
  onChoose,
  disabled,
}: {
  onChoose: (prompt: string) => void;
  disabled?: boolean;
}) {
  const [category, setCategory] = useState<ResearchCategory>("Companies");

  return (
    <section className="mx-auto w-full max-w-3xl space-y-5 py-4" aria-label="Research prompt library">
      <div className="space-y-2 text-center">
        <p className="text-xs font-semibold uppercase tracking-widest text-[var(--muted)]">
          DSP Research
        </p>
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--fg)] sm:text-3xl">
          Understand the investment, not just the price.
        </h2>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          Ask a question or begin with a research template. Edit the security
          and assumptions before sending. Results depend on available evidence
          and enabled research engines.
        </p>
      </div>
      <div role="group" aria-label="Research categories" className="flex flex-wrap justify-center gap-2">
        {RESEARCH_CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={category === item}
            onClick={() => setCategory(item)}
            disabled={disabled}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 disabled:opacity-50 ${
              category === item
                ? "border-[var(--fg)] bg-[var(--fg)] text-[var(--bg)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] hover:bg-[var(--surface-2)]"
            }`}
          >
            {item}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {recipesFor(category).map((recipe) => (
          <button
            key={recipe.id}
            type="button"
            disabled={disabled}
            onClick={() => onChoose(evidenceAwareQuestion(recipe.prompt))}
            className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-colors hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 disabled:opacity-50"
          >
            <span className="block font-medium text-[var(--fg)]">{recipe.title}</span>
            <span className="mt-1 block text-sm leading-relaxed text-[var(--muted)]">
              {recipe.description}
            </span>
          </button>
        ))}
      </div>
      <p className="text-center text-xs text-[var(--muted)]">
        Educational research. Templates request analysis; they do not guarantee data coverage or tool availability.
      </p>
    </section>
  );
}
