import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { StitchBlogArticleReader } from "@/components/stitch/StitchBlogArticleReader";
import { loadPublishedArticleBySlug } from "@/lib/research/publicationsServer";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const article = await loadPublishedArticleBySlug(slug);
  if (!article) {
    return { title: "Publication Not Found" };
  }
  return {
    title: article.title,
    description: article.description,
    alternates: { canonical: `/blog/${article.slug}` },
  };
}

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const article = await loadPublishedArticleBySlug(slug);
  if (!article) {
    notFound();
  }
  return <StitchBlogArticleReader article={article} />;
}
