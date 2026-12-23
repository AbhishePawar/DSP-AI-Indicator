import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { StitchBlogArticleReader } from "@/components/blog/StitchBlogArticleReader";
import { loadPublishedResearchArticles } from "@/lib/research/publicationsServer";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { articles } = await loadPublishedResearchArticles({ category: "All", limit: 30 });
  const article = articles.find((a) => a.slug === slug);
  if (!article) return { title: "Publication Not Found" };
  return {
    title: article.title,
    description: article.description,
    openGraph: {
      title: article.title,
      description: article.description,
      type: "article",
      publishedTime: article.publishedAt,
    },
  };
}

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { articles } = await loadPublishedResearchArticles({ category: "All", limit: 30 });
  const article = articles.find((a) => a.slug === slug);
  if (!article) notFound();

  const related = articles.filter((a) => a.slug !== slug).slice(0, 2);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.description,
    datePublished: article.publishedAt,
    dateModified: article.updatedAt ?? article.publishedAt,
    publisher: {
      "@type": "Organization",
      name: "DSP AI Indicator",
      url: "https://dspaiindicator.com",
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <StitchBlogArticleReader article={article} related={related} />
    </>
  );
}
