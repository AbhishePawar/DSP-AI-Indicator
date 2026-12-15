import { describe, expect, it } from "vitest";
import { RESEARCH_CATEGORIES, RESEARCH_RECIPES, recipesFor, evidenceAwareQuestion } from "./researchRecipes";

describe("DSP conversational research recipes", () => {
  it("has a nonempty template for every category with unique identifiers", () => {
    expect(new Set(RESEARCH_RECIPES.map((r) => r.id)).size).toBe(RESEARCH_RECIPES.length);
    for (const category of RESEARCH_CATEGORIES) {
      const recipes = recipesFor(category);
      expect(recipes.length).toBeGreaterThan(0);
      expect(recipes.every((r) => r.category === category && r.prompt.trim() && r.title.trim())).toBe(true);
    }
  });
  it("preserves the selected question and includes evidence limitations", () => {
    const result = evidenceAwareQuestion("  Research SYNTH_CO  ");
    expect(result.startsWith("Research SYNTH_CO\n\n")).toBe(true);
    expect(result).toContain("accounting basis");
    expect(result).toContain("Do not fabricate");
    expect(result).toContain("unavailable or conflicting");
  });
  it("does not turn an empty question into a request", () => {
    expect(evidenceAwareQuestion(" \n ")).toBe("");
  });
  it("requires existing approved tools rather than invented backtests", () => {
    expect(recipesFor("Backtesting")[0]?.prompt).toContain("approved backtest tool");
    expect(recipesFor("Backtesting")[0]?.prompt).toContain("not simulated results");
  });
  it("requires missing valuation inputs to block valuation", () => {
    expect(recipesFor("Valuation")[0]?.prompt).toContain("Withhold value");
  });
});
