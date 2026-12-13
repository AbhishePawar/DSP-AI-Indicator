from types import SimpleNamespace

from llm_adapters.multi_web_research import (
    GeminiWebResearch,
    discover_complementary,
)

from llm_adapters.web_research import (
    WebResearchSource,
    WebResearchResult,
)


def grounded(*urls):

    return {
        "candidates": [{
            "finishReason": "STOP",
            "groundingMetadata": {
                "webSearchQueries": ["financial reports"],
                "groundingChunks": [
                    {
                        "web": {
                            "uri": url,
                            "title": "Financial filing",
                        }
                    }
                    for url in urls
                ],
            },
        }]
    }


def test_gemini_grounded_citations():

    result = GeminiWebResearch.parse(
        grounded(
            "https://example.com/report.pdf",
            "https://example.org/results.html",
        )
    )

    assert result.status == "discovered"
    assert len(result.sources) == 2


def test_ungrounded_text_rejected():

    result = GeminiWebResearch.parse({
        "candidates": [{
            "finishReason": "STOP",
            "content": {
                "parts": [{
                    "text": "https://example.org/report.pdf"
                }]
            },
        }]
    })

    assert result.status == "unavailable"
    assert not result.sources


def test_unsafe_citations_rejected():

    result = GeminiWebResearch.parse(
        grounded(
            "http://example.org/report.pdf",
            "https://user:pass@example.org/report.pdf",
            "https://example.org/report?token=secret",
            "https://vertexaisearch.cloud.google.com/redirect",
        )
    )

    assert result.status == "unavailable"


def test_duplicate_citations():

    url = "https://example.org/report.pdf"

    result = GeminiWebResearch.parse(
        grounded(url, url)
    )

    assert len(result.sources) == 1


def test_missing_credentials():

    config = SimpleNamespace(
        gemini_api_key=None,
        gemini_model="test-model",
    )

    result = GeminiWebResearch(
        config=config
    ).discover("financial reports")

    assert result.status == "unavailable"
    assert result.limitation == "provider_not_configured"


def test_gemini_request_contract():

    class Client:

        def post(self, url, **kwargs):

            assert url.startswith(
                "https://generativelanguage.googleapis.com/"
            )

            assert kwargs["json"]["tools"] == [
                {"google_search": {}}
            ]

            assert "x-goog-api-key" in kwargs["headers"]

            return SimpleNamespace(
                status_code=200,
                json=lambda: grounded(
                    "https://example.org/report.pdf"
                ),
            )

    config = SimpleNamespace(
        gemini_api_key="synthetic-test-key",
        gemini_model="test-model",
    )

    result = GeminiWebResearch(
        config=config,
        client=Client(),
    ).discover("financial reports")

    assert result.status == "discovered"


class Provider:

    def __init__(self, urls=(), fail=False):

        self.urls = urls
        self.fail = fail
        self.calls = 0

    def discover(self, query):

        self.calls += 1

        if self.fail:
            raise RuntimeError("synthetic provider failure")

        return WebResearchResult(
            "discovered",
            tuple(
                WebResearchSource(url, "")
                for url in self.urls
            ),
        )


def test_complementary_providers():

    a = Provider(["https://example.com/annual.pdf"])
    b = Provider(["https://example.org/cashflow.pdf"])

    result = discover_complementary(
        "financial research", (a, b)
    )

    assert result.status == "discovered"
    assert len(result.sources) == 2
    assert a.calls == b.calls == 1


def test_provider_fallback():

    a = Provider(fail=True)
    b = Provider(["https://example.org/report.pdf"])

    result = discover_complementary(
        "financial research", (a, b)
    )

    assert result.status == "discovered"
    assert len(result.sources) == 1


def test_provider_budget():

    a = Provider()
    b = Provider()
    c = Provider()

    discover_complementary(
        "financial research", (a, b, c)
    )

    assert a.calls == b.calls == 1
    assert c.calls == 0


def test_cross_provider_deduplication():

    url = "https://example.org/report.pdf"

    result = discover_complementary(
        "financial research",
        (Provider([url]), Provider([url])),
    )

    assert len(result.sources) == 1


def test_all_providers_unavailable():

    result = discover_complementary(
        "financial research",
        (Provider(fail=True), Provider(fail=True)),
    )

    assert result.status == "unavailable"
    assert not result.sources
