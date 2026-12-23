import type { Metadata } from "next";

import { StitchBlogDirectory } from "@/components/stitch/StitchBlogDirectory";
import { env } from "@/lib/env";
import { loadPublishedResearchArticles } from "@/lib/research/publicationsServer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Research Publications & Blog",
  description: `Published public research notes and analytical methodology guides from ${env.appName}.`,
  alternates: { canonical: "/blog" },
};

export default async function BlogIndexPage() {
  const { articles, source } = await loadPublishedResearchArticles({ limit: 30 });
  return <StitchBlogDirectory articles={articles} source={source} />;
}
