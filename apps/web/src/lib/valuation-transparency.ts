import type { ResearchView } from "@/lib/research/mapResearchView";

export type ValuationMethodCardView = {
  methodName: string;
  status: "Available" | "Unavailable";
  purpose: string;
  intrinsicValue: string;
  weight: string;
  contributionToConsensus: string;
  confidence: string;
  dataCompleteness: string;
  missingInputs: string;
  assumptionsUsed: string;
  explanation: string;
  sourceField: string;
};

export type ValuationTransparencyView = {
  version: string;
  disclaimer: string;
  executive: {
    overallScoreOutOf10: string;
    grade: string;
    confidence: string;
    currentMarketPrice: string;
    intrinsicValue: string;
    marginOfSafety: string;
    valuationVerdict: string;
  };
  methods: ValuationMethodCardView[];
  consensus: {
    highestValuation: string;
    lowestValuation: string;
    consensusValue: string;
    dispersionIndicator: string;
    numberOfMethodsUsed: string;
  };
  marginOfSafety: {
    currentPrice: string;
    consensusIntrinsicValue: string;
    marginOfSafety: string;
    valuationCategory: string;
  };
};

const VALUATION_METHODS_META: Array<{ name: string; purpose: string }> = [
  { name: "DCF", purpose: "Discounted cash flow intrinsic estimate" },
  { name: "Reverse DCF", purpose: "Implied market growth expectations check" },
  { name: "Residual Income", purpose: "Economic profit over cost of equity" },
  { name: "EPV", purpose: "Earnings power value without growth" },
  {
    name: "Dividend Discount Model",
    purpose: "Present value of sustainable shareholder distributions",
  },
  { name: "Asset Based", purpose: "Net tangible / balance sheet floor value" },
  { name: "Relative Valuation", purpose: "Peer & historical multiple check" },
  {
    name: "Cross Method Consensus",
    purpose: "Cross-method alignment and dispersion",
  },
];

function isMissing(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    !lower ||
    lower === "unavailable" ||
    lower === "data unavailable." ||
    lower === "—"
  );
}

export function mapValuationTransparency(
  view: Omit<ResearchView, "valuationTransparency">,
): ValuationTransparencyView {
  const valModule = view.ratings.modules.valuation;
  const methodStr = view.valuation.method;

  const methods: ValuationMethodCardView[] = VALUATION_METHODS_META.map(
    ({ name, purpose }) => {
      const token = name.toLowerCase().split(" ")[0] ?? "";
      const matched =
        !isMissing(methodStr) &&
        token.length > 0 &&
        methodStr.toLowerCase().includes(token);

      return {
        methodName: name,
        status: matched ? "Available" : "Unavailable",
        purpose,
        intrinsicValue: matched ? view.valuation.intrinsicValue : "Unavailable",
        weight: "Unavailable",
        contributionToConsensus: "Unavailable",
        confidence: matched ? view.valuation.confidence : "Unavailable",
        dataCompleteness: matched ? "Signals attached" : "Unavailable",
        missingInputs: matched
          ? "None reported on summary"
          : "Sub-method inputs not exposed on /analyse summary",
        assumptionsUsed: "Unavailable",
        explanation: matched
          ? `Remapped from valuation stage label "${methodStr}".`
          : "Detailed per-model breakdown is not separately exposed on AnalyseResponse — not fabricated.",
        sourceField: matched
          ? "stage:valuation + valuation_signals"
          : "not_exposed",
      };
    },
  );

  const usedCount = methods.filter((m) => m.status === "Available").length;
  const consensusVal = view.valuation.intrinsicValue;

  return {
    version: "1.0.0",
    disclaimer:
      "Valuation Transparency presents server-supplied valuation signals and stage outputs without recalculating DCF or multiples.",
    executive: {
      overallScoreOutOf10: valModule.scoreOutOf10,
      grade: valModule.grade,
      confidence: valModule.confidence,
      currentMarketPrice: view.valuation.currentPrice,
      intrinsicValue: view.valuation.intrinsicValue,
      marginOfSafety: view.valuation.marginOfSafety,
      valuationVerdict: view.recommendationStage.label,
    },
    methods,
    consensus: {
      highestValuation: usedCount > 0 ? consensusVal : "Unavailable",
      lowestValuation: usedCount > 0 ? consensusVal : "Unavailable",
      consensusValue: consensusVal,
      dispersionIndicator: "Unavailable",
      numberOfMethodsUsed: usedCount > 0 ? String(usedCount) : "Unavailable",
    },
    marginOfSafety: {
      currentPrice: view.valuation.currentPrice,
      consensusIntrinsicValue: consensusVal,
      marginOfSafety: view.valuation.marginOfSafety,
      valuationCategory: view.recommendationStage.label,
    },
  };
}
