import type { Metadata } from "next";

import { StitchPortfolioWatchlistView } from "@/components/stitch/StitchPortfolioWatchlistView";

export const metadata: Metadata = {
  title: "Portfolio & Watchlist",
  description: "Track portfolio holdings, sector concentration, and research watchlists in DSP AI Indicator.",
};

export default function PortfolioPage() {
  return <StitchPortfolioWatchlistView />;
}
