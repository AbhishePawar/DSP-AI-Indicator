import {
  DEV_PUBLISHED_RESEARCH_ARTICLES,
  selectEligibleResearchArticles,
  type PublishedResearchArticle,
  type ResearchSuggestionCategory,
} from "./publishedSuggestions";

export interface PublicationsFeedResult {
  source: "backend" | "dev-fixture" | "unconfigured";
  articles: PublishedResearchArticle[];
}

function allowDevPublicationsFallback(): boolean {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.NEXT_PUBLIC_PREVIEW_MODE === "true" ||
    process.env.DSP_ALLOW_DEV_PUBLICATIONS === "true"
  );
}

/**
 * Fetches live published public DSP research articles from the configured
 * backend endpoint (no-store, zero frontend rebuild required when articles
 * are published, edited, unpublished, or deleted).
 *
 * In production without a configured backend publications endpoint, returns an
 * empty list so no dev-fixture articles ever surface in production; callers
 * gracefully fall back to generic researchRecipes.ts templates.
 */
function parseAllowedPublicationsUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "169.254.169.254" ||
      host === "metadata.google.internal" ||
      host === "metadata.goog"
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function loadPublishedResearchArticles(options?: {
  category?: ResearchSuggestionCategory;
  limit?: number;
}): Promise<PublicationsFeedResult> {
  const configuredEndpoint = parseAllowedPublicationsUrl(
    process.env.DSP_PUBLICATIONS_API_URL?.trim(),
  );

  if (configuredEndpoint) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(configuredEndpoint, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
        cache: "no-store",
      });
      if (res.ok) {
        const payload = (await res.json()) as
          | PublishedResearchArticle[]
          | {
              items?: PublishedResearchArticle[];
              articles?: PublishedResearchArticle[];
            };
        const list = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.articles)
            ? payload.articles
            : Array.isArray(payload?.items)
              ? payload.items
              : null;
        if (list) {
          return {
            source: "backend",
            articles: selectEligibleResearchArticles(list, options),
          };
        }
      }
    } catch {
      // Fall through cleanly below.
    } finally {
      clearTimeout(timer);
    }
  }

  if (allowDevPublicationsFallback()) {
    return {
      source: "dev-fixture",
      articles: selectEligibleResearchArticles(
        DEV_PUBLISHED_RESEARCH_ARTICLES,
        options,
      ),
    };
  }

  return {
    source: "unconfigured",
    articles: [],
  };
}

export async function loadPublishedArticleBySlug(
  slug: string,
): Promise<PublishedResearchArticle | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  const { articles } = await loadPublishedResearchArticles({ limit: 100 });
  return articles.find((a) => a.slug.toLowerCase() === normalized) ?? null;
}
