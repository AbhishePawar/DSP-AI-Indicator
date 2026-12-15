import type { StageSummary } from "@/lib/api/compositionTypes";

export type CanonicalMoatDimensionView = {
  identifier: string;
  name: string;
  displayRating: string;
};

const CANONICAL_MOAT_DIMENSIONS: ReadonlyArray<{
  identifier: string;
  name: string;
}> = [
  { identifier: "brand", name: "Brand" },
  { identifier: "network_effect", name: "Network Effect" },
  { identifier: "switching_costs", name: "Switching Costs" },
  { identifier: "scale", name: "Scale" },
  { identifier: "cost_advantage", name: "Cost Advantage" },
  { identifier: "regulatory_advantage", name: "Regulatory Advantage" },
];

export function mapCanonicalMoatDimensions(
  moatStage: StageSummary | undefined,
): CanonicalMoatDimensionView[] {
  const extra = moatStage as
    | (StageSummary & {
        dimensions?: Record<string, unknown>;
      })
    | undefined;
  const dims =
    extra?.dimensions && typeof extra.dimensions === "object"
      ? extra.dimensions
      : null;

  return CANONICAL_MOAT_DIMENSIONS.map(({ identifier, name }) => {
    const raw = dims?.[identifier];
    const displayRating =
      raw !== null && raw !== undefined && String(raw).trim() !== ""
        ? String(raw)
        : "N/A";
    return {
      identifier,
      name,
      displayRating,
    };
  });
}
