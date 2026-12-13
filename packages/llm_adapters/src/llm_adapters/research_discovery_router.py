"""Explicit discovery routing; no authority to retrieve or verify documents."""
from llm_adapters.web_research import OpenAIWebResearch, WebResearchResult
from llm_adapters.multi_web_research import GeminiWebResearch, discover_complementary

MODES = frozenset({"openai", "gemini", "complementary", "fallback"})


def route_discovery(query, mode="openai", *, openai_factory=OpenAIWebResearch,
                    gemini_factory=GeminiWebResearch, eligible=None):
    if mode not in MODES:
        return WebResearchResult("unavailable", limitation="invalid_discovery_mode")
    if not isinstance(query, str) or not query.strip() or len(query) > 4000:
        return WebResearchResult("unavailable", limitation="invalid_research_query")

    class Provider:
        def __init__(self, factory):
            self.factory = factory

        def discover(self, query):
            try:
                result = self.factory().discover(query)
                if result.status != "discovered":
                    return result
                sources = tuple(s for s in result.sources[:20]
                                if eligible is None or eligible(s))
                if sources:
                    return WebResearchResult("discovered", sources)
            except Exception:
                pass
            return WebResearchResult("unavailable", limitation="provider_discovery_unavailable")

    a, b = Provider(openai_factory), Provider(gemini_factory)
    if mode == "openai":
        return a.discover(query)
    if mode == "gemini":
        return b.discover(query)
    if mode == "complementary":
        return discover_complementary(query, (a, b))
    first = a.discover(query)
    return first if first.status == "discovered" else b.discover(query)
