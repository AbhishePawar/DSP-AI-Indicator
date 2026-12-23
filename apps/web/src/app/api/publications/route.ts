import { NextRequest, NextResponse } from "next/server";

import { loadPublishedResearchArticles } from "@/lib/research/publicationsServer";
import {
  SUGGESTION_CATEGORIES,
  type ResearchSuggestionCategory,
} from "@/lib/research/publishedSuggestions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseCategory(raw: string | null): ResearchSuggestionCategory {
  if (!raw) return "All";
  const match = SUGGESTION_CATEGORIES.find(
    (c) => c.toLowerCase() === raw.trim().toLowerCase(),
  );
  return match ?? "All";
}

/**
 * Dynamic read-only public publications feed used by homepage suggestion cards
 * and /blog. Always reads live published articles from DSP_PUBLICATIONS_API_URL
 * with cache: "no-store" so publish, edit, unpublish, and delete updates take
 * effect immediately without rebuilding the frontend.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const category = parseCategory(searchParams.get("category"));
  const rawLimit = Number(searchParams.get("limit") ?? "12");
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 30) : 12;

  const { source, articles } = await loadPublishedResearchArticles({
    category,
    limit,
  });

  return NextResponse.json(
    {
      source,
      category,
      count: articles.length,
      articles,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
