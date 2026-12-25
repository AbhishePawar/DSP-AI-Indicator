import type { Metadata } from "next";

import { FaqAccordion } from "@/components/marketing/FaqAccordion";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "FAQ",
  description: `Frequently asked questions about ${env.appName}.`,
  alternates: { canonical: "/faq" },
};

export default function MarketingFaqPage() {
  return <FaqAccordion />;
}
