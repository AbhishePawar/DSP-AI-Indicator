from datetime import date
from types import SimpleNamespace

import pytest

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    merge_document_results,
)

from dsp_platform.research_retrieval.unified_financial_research import (
    unify_financial_research,
)

from dsp_platform.research_retrieval.complementary_source_discovery import (
    build_discovery_requirements,
    discover_missing_financial_sources,
    eligible_source,
)


IDENTITY = ResearchIdentity(
    symbol="INFY",
    exchange="NSE",
    isin="INE009A01021",
    currency="INR",
    asset_class="equity",
    accounting_basis="consolidated",
    period_end=date(2026, 3, 31),
)


def research():

    return unify_financial_research(
        IDENTITY,
        merge_document_results(
            IDENTITY,
            (),
        ),
        period_start=date(2025, 4, 1),
    )


def response(*urls):

    return SimpleNamespace(
        status="discovered",
        limitation=None,
        sources=tuple(
            SimpleNamespace(
                url=url,
                title="Financial document",
            )
            for url in urls
        ),
    )


def test_query_identity():

    requirements = build_discovery_requirements(
        research()
    )

    assert requirements

    for item in requirements:

        assert "INFY" in item.query
        assert "INE009A01021" in item.query
        assert "2026-03-31" in item.query
        assert "consolidated" in item.query
        assert "INR" in item.query
        assert len(item.metrics) <= 8


def test_disabled_by_default():

    calls = []

    result = discover_missing_financial_sources(
        research(),
        router=lambda *a, **kw: calls.append(a),
    )

    assert not calls
    assert not result.sources
    assert result.unresolved_metrics


def test_source_discovery():

    result = discover_missing_financial_sources(
        research(),
        allow_discovery=True,
        router=lambda *a, **kw: response(
            "https://example.com/report.pdf"
        ),
    )

    assert len(result.sources) == 1
    assert result.unresolved_metrics
    assert not result.authorized_for_acquisition
    assert not result.authorized_for_valuation

    source = result.sources[0]

    assert not source.source_access_approved
    assert not source.identity_verified
    assert not source.financial_metrics_verified


def test_provider_failure_isolation():

    def fail(*args, **kwargs):

        raise TimeoutError()

    result = discover_missing_financial_sources(
        research(),
        allow_discovery=True,
        router=fail,
        max_queries=2,
    )

    assert result.attempts

    assert all(
        item["status"] == "provider_failed"
        for item in result.attempts
    )


def test_query_limit():

    result = discover_missing_financial_sources(
        research(),
        allow_discovery=True,
        max_queries=1,
        router=lambda *a, **kw: response(
            "https://example.com/report.pdf"
        ),
    )

    assert len(result.attempts) == 1


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com/report.pdf",
        "https://user@example.com/report.pdf",
        "https://example.com:8080/report.pdf",
        "https://vertexaisearch.cloud.google.com/redirect",
        "https://example.com/a b.pdf",
        "https://example.com/a\\b.pdf",
        "",
    ],
)
def test_invalid_source(url):

    assert not eligible_source(
        SimpleNamespace(url=url)
    )


@pytest.mark.parametrize(
    "limit",
    [0, 5, True],
)
def test_invalid_query_limit(limit):

    with pytest.raises(ValueError):

        discover_missing_financial_sources(
            research(),
            max_queries=limit,
        )


def test_complementary_mode_forwarded():

    modes = []

    def router(query, *, mode, eligible):

        modes.append(mode)

        return response(
            "https://example.com/report.pdf"
        )

    discover_missing_financial_sources(
        research(),
        mode="complementary",
        allow_discovery=True,
        max_queries=1,
        router=router,
    )

    assert modes == ["complementary"]


def test_url_does_not_resolve_financial_metric():

    original = research()

    result = discover_missing_financial_sources(
        original,
        allow_discovery=True,
        router=lambda *a, **kw: response(
            "https://example.com/report.pdf"
        ),
    )

    assert set(result.unresolved_metrics) == {
        item.metric
        for item in original.recovery_requirements
    }
