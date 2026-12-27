import type { Metadata } from "next";
import dynamic from "next/dynamic";

import { WorkspaceSkeleton } from "@/components/ui/WorkspaceSkeleton";

export const metadata: Metadata = {
  title: "Portfolio & Watchlist",
  description: "Track portfolio holdings, sector concentration, and research watchlists in DSP AI Indicator.",
};

const StitchPortfolioWatchlistView = dynamic(
  () =>
    import("@/components/stitch/StitchPortfolioWatchlistView").then(
      (m) => m.StitchPortfolioWatchlistView,
    ),
  {
    loading: () => <WorkspaceSkeleton />,
  },
);

export default function PortfolioPage() {
  return <StitchPortfolioWatchlistView />;
}
