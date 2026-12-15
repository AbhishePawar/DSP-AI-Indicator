/** Session portfolio domain types — presentation only, no live P&L engine. */

export type AllocationSegment = {
  name: string;
  percent: number;
  count?: number;
};

export type PortfolioHolding = {
  id?: string;
  company: string;
  ticker: string;
  sector: string;
  marketCap?: string;
  geography?: string;
  allocationPercent: number;
  recommendation: string;
  researchAvailable: boolean;
  addedAt?: string;
};

export type PortfolioActivity = {
  id: string;
  label: string;
  timestamp: string;
};

export type AddHoldingInput = {
  company: string;
  ticker: string;
  sector: string;
  recommendation?: string;
  researchAvailable?: boolean;
};

export type PortfolioSummary = {
  totalHoldings: number;
  sectorCount: number;
  researchCoverage: string;
  portfolioStatus: string;
  portfolioValue: string;
  cashAllocation: string;
  averageQualityScore: string;
  averageRecommendation: string;
};

export type PortfolioView = {
  holdings: PortfolioHolding[];
  activities: PortfolioActivity[];
  summary: PortfolioSummary;
  allocations: {
    bySector: AllocationSegment[];
    byMarketCap: AllocationSegment[];
    byGeography: AllocationSegment[];
  };
};
