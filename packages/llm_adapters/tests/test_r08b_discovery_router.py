import pytest

from llm_adapters.research_discovery_router import (
    route_discovery,
)

from llm_adapters.web_research import (
    WebResearchResult,
    WebResearchSource,
)


class Provider:

    def __init__(self, url, fail=False):
        self.url = url
        self.fail = fail
        self.calls = 0

    def discover(self, query):
        self.calls += 1

        if self.fail:
            raise RuntimeError("synthetic failure")

        return WebResearchResult(
            "discovered",
            (WebResearchSource(self.url, ""),),
        )


@pytest.mark.parametrize(
    "mode,expected_a,expected_b,count",
    [
        ("openai", 1, 0, 1),
        ("gemini", 0, 1, 1),
        ("complementary", 1, 1, 2),
        ("fallback", 1, 0, 1),
        ("invalid", 0, 0, 0),
    ],
)
def test_provider_modes(
    mode, expected_a, expected_b, count
):
    a = Provider("https://example.com/a.pdf")
    b = Provider("https://example.org/b.pdf")

    out = route_discovery(
        "financial documents",
        mode,
        openai_factory=lambda: a,
        gemini_factory=lambda: b,
    )

    assert a.calls == expected_a
    assert b.calls == expected_b
    assert len(out.sources) == count


def test_fallback_after_failure():

    a = Provider(
        "https://example.com/a.pdf",
        fail=True,
    )

    b = Provider("https://example.org/b.pdf")

    out = route_discovery(
        "financial documents",
        "fallback",
        openai_factory=lambda: a,
        gemini_factory=lambda: b,
    )

    assert a.calls == b.calls == 1
    assert out.status == "discovered"
    assert out.sources[0].url == b.url


def test_fallback_after_filtered_citations():

    a = Provider("https://example.com/a.pdf")
    b = Provider("https://example.org/b.pdf")

    out = route_discovery(
        "financial documents",
        "fallback",
        openai_factory=lambda: a,
        gemini_factory=lambda: b,
        eligible=lambda source:
            source.url == b.url,
    )

    assert a.calls == b.calls == 1
    assert out.sources[0].url == b.url


def test_no_duplicate_citations():

    a = Provider("https://example.org/a.pdf")
    b = Provider(a.url)

    out = route_discovery(
        "financial documents",
        "complementary",
        openai_factory=lambda: a,
        gemini_factory=lambda: b,
    )

    assert len(out.sources) == 1


def test_no_provider_available():

    a = Provider("https://example.org/a", fail=True)
    b = Provider("https://example.org/b", fail=True)

    out = route_discovery(
        "financial documents",
        "complementary",
        openai_factory=lambda: a,
        gemini_factory=lambda: b,
    )

    assert out.status == "unavailable"
    assert not out.sources


def test_invalid_query_blocks_calls():

    a = Provider("https://example.org/a")
    b = Provider("https://example.org/b")

    out = route_discovery(
        "",
        "complementary",
        openai_factory=lambda: a,
        gemini_factory=lambda: b,
    )

    assert a.calls == b.calls == 0
    assert out.status == "unavailable"


@pytest.mark.parametrize(
    "mode", ["gemini", "complementary", "fallback"]
)
def test_canonical_discovery_integration(
    monkeypatch, mode
):
    from api_platform.api import (
        automatic_source_discovery as auto,
    )

    from llm_adapters import research_discovery_router

    monkeypatch.setenv(
        "DSP_RESEARCH_DISCOVERY_MODE", mode
    )

    def fake_router(query, selected, *, eligible):

        assert selected == mode

        assert eligible(
            WebResearchSource(
                "https://example.org/report.pdf", ""
            )
        )

        assert not eligible(
            WebResearchSource(
                "http://example.org/report.pdf", ""
            )
        )

        return WebResearchResult(
            "discovered",
            (
                WebResearchSource(
                    "https://example.org/report.pdf",
                    "",
                ),
            ),
        )

    monkeypatch.setattr(
        research_discovery_router,
        "route_discovery",
        fake_router,
    )

    assert auto._discover(
        "financial documents"
    ).status == "discovered"
