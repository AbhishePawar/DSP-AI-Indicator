"""Opt-in multi-provider citation discovery; never financial verification."""
from dataclasses import dataclass
import re
from urllib.parse import urlsplit

import httpx
from llm_adapters.config import load_llm_config
from llm_adapters.web_research import WebResearchResult, WebResearchSource


class GeminiWebResearch:
    def __init__(self, *, config=None, client=None):
        self.config = config or load_llm_config()
        self.client = client

    def discover(self, query):
        if not isinstance(query, str) or not query.strip() or len(query) > 4000:
            return WebResearchResult("unavailable", limitation="invalid_query")
        if not self.config.gemini_api_key:
            return WebResearchResult("unavailable", limitation="provider_not_configured")
        model = self.config.gemini_model
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", model):
            return WebResearchResult("unavailable", limitation="invalid_model")
        endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        payload = {
            "contents": [{"role": "user", "parts": [{"text": query}]}],
            "tools": [{"google_search": {}}],
            "generationConfig": {"maxOutputTokens": 2000},
        }
        headers = {"x-goog-api-key": self.config.gemini_api_key}
        try:
            if self.client is not None:
                response = self.client.post(endpoint, json=payload, headers=headers, timeout=30.0)
            else:
                with httpx.Client(timeout=30.0, follow_redirects=False) as client:
                    response = client.post(endpoint, json=payload, headers=headers)
            if response.status_code != 200:
                return WebResearchResult("unavailable", limitation="provider_http_error")
            return self.parse(response.json())
        except (httpx.HTTPError, ValueError, TypeError):
            return WebResearchResult("unavailable", limitation="research_request_failed")

    @staticmethod
    def parse(data):
        sources = {}
        if isinstance(data, dict):
            candidates = data.get("candidates")
            if isinstance(candidates, list):
                for candidate in candidates[:4]:
                    if not isinstance(candidate, dict) or candidate.get("finishReason") != "STOP":
                        continue
                    meta = candidate.get("groundingMetadata")
                    if not isinstance(meta, dict) or not meta.get("webSearchQueries"):
                        continue
                    chunks = meta.get("groundingChunks")
                    if not isinstance(chunks, list):
                        continue
                    for chunk in chunks[:20]:
                        web = chunk.get("web") if isinstance(chunk, dict) else None
                        if not isinstance(web, dict):
                            continue
                        uri = web.get("uri")
                        if not isinstance(uri, str) or len(uri) > 4096 or any(ord(c) <= 32 or ord(c) == 127 or c == chr(92) for c in uri):
                            continue
                        try:
                            p = urlsplit(uri)
                            if p.scheme != "https" or not p.hostname or p.username is not None or p.password is not None or p.port not in (None,443) or p.query:
                                continue
                            # Opaque Google redirects are not reviewed publisher URLs.
                            if p.hostname == "vertexaisearch.cloud.google.com":
                                continue
                        except ValueError:
                            continue
                        title = web.get("title")
                        sources.setdefault(uri, WebResearchSource(uri, title[:300] if isinstance(title,str) else ""))
                        if len(sources) >= 20:
                            return WebResearchResult("discovered", tuple(sources.values()))
        return WebResearchResult("discovered", tuple(sources.values())) if sources else WebResearchResult("unavailable", limitation="no_direct_grounded_citations")


def discover_complementary(query, providers):
    """At most two provider calls; deduplicate and interleave citation candidates."""
    batches = []
    for provider in providers[:2]:
        try:
            result = provider.discover(query)
            if result.status == "discovered":
                batches.append(tuple(result.sources[:10]))
        except Exception:
            continue
    unique = {}
    for index in range(10):
        for batch in batches:
            if index < len(batch):
                source = batch[index]
                if isinstance(source, WebResearchSource):
                    unique.setdefault(source.url, source)
    return WebResearchResult("discovered", tuple(unique.values())) if unique else WebResearchResult("unavailable", limitation="all_providers_unavailable")
