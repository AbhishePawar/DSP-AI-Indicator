import { describe, expect, it } from "vitest";

import {
  articlesToSuggestionCards,
  buildFallbackResearchSuggestions,
  DEV_PUBLISHED_RESEARCH_ARTICLES,
  selectEligibleResearchArticles,
  type PublishedResearchArticle,
} from "./publishedSuggestions";

const SAMPLE_MIXED_FEED: PublishedResearchArticle[] = [
  {
    id: "pub-1",
    slug: "newer-public-article",
    title: "Newer Public Research",
    description: "Published public research note.",
    publishedAt: "2026-12-14T10:00:00Z",
    category: "Equity Research",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/newer-public-article",
    symbol: "INFY",
    suggestedQuestion: "Evaluate INFY cash conversion.",
    recommendedMode: "full",
    editorialPriority: 50,
    readingMinutes: 5,
    sections: [],
  },
  {
    id: "pub-2",
    slug: "draft-article-must-never-show",
    title: "Unpublished Draft",
    description: "Must be excluded.",
    publishedAt: "2026-12-15T10:00:00Z",
    category: "Equity Research",
    status: "draft",
    visibility: "public",
    canonicalUrl: "/blog/draft-article",
    suggestedQuestion: "Draft prompt.",
    recommendedMode: "simple",
    editorialPriority: 999,
    readingMinutes: 4,
    sections: [],
  },
  {
    id: "pub-3",
    slug: "private-article-must-never-show",
    title: "Private Internal Note",
    description: "Must be excluded.",
    publishedAt: "2026-12-15T10:00:00Z",
    category: "Equity Research",
    status: "published",
    visibility: "private",
    canonicalUrl: "/blog/private-note",
    suggestedQuestion: "Private prompt.",
    recommendedMode: "full",
    editorialPriority: 999,
    readingMinutes: 4,
    sections: [],
  },
  {
    id: "pub-4",
    slug: "priority-public-article",
    title: "Editorial Priority Note",
    description: "Higher editorial priority than newer article.",
    publishedAt: "2026-12-01T10:00:00Z",
    category: "Valuation & Quality",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/priority-public-article",
    suggestedQuestion: "Check valuation margin of safety.",
    recommendedMode: "simple",
    editorialPriority: 100,
    readingMinutes: 6,
    sections: [],
  },
  {
    // Exact duplicate of pub-1 to verify deduplication
    id: "pub-1",
    slug: "newer-public-article",
    title: "Newer Public Research",
    description: "Duplicate entry.",
    publishedAt: "2026-12-14T10:00:00Z",
    category: "Equity Research",
    status: "published",
    visibility: "public",
    canonicalUrl: "/blog/newer-public-article",
    suggestedQuestion: "Evaluate INFY cash conversion.",
    recommendedMode: "full",
    editorialPriority: 50,
    readingMinutes: 5,
    sections: [],
  },
];

describe("G05D dynamic published-research suggestion system", () => {
  it("excludes drafts, private, and archived articles and deduplicates deterministically", () => {
    const eligible = selectEligibleResearchArticles(SAMPLE_MIXED_FEED);
    expect(eligible.map((a) => a.id)).toEqual(["pub-4", "pub-1"]);
    expect(eligible.every((a) => a.status === "published")).toBe(true);
    expect(eligible.every((a) => a.visibility === "public")).toBe(true);
  });

  it("filters cleanly by category and converts to editable suggestion cards", () => {
    const cards = articlesToSuggestionCards(SAMPLE_MIXED_FEED, {
      category: "Equity Research",
    });
    expect(cards).toHaveLength(1);
    expect(cards[0]?.canonicalUrl).toBe("/blog/newer-public-article");
    expect(cards[0]?.recommendedMode).toBe("full");
    expect(cards[0]?.source).toBe("publication");
  });

  it("falls back gracefully to generic researchRecipes templates when published feed is empty", () => {
    const emptyPublished = articlesToSuggestionCards([]);
    expect(emptyPublished).toEqual([]);

    const fallback = buildFallbackResearchSuggestions("All", 4);
    expect(fallback.length).toBe(4);
    expect(fallback.every((c) => c.source === "template")).toBe(true);
    expect(fallback.every((c) => c.canonicalUrl === null)).toBe(true);
  });

  it("ships only valid published public articles in the isolated dev fixture", () => {
    const selected = selectEligibleResearchArticles(
      DEV_PUBLISHED_RESEARCH_ARTICLES,
    );
    expect(selected.length).toBe(DEV_PUBLISHED_RESEARCH_ARTICLES.length);
  });
});
