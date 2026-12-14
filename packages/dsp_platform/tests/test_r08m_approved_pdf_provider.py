from dataclasses import asdict, replace
from datetime import date
from hashlib import sha256
from types import SimpleNamespace
from unittest.mock import Mock
import json

import pytest

from dsp_platform.research_retrieval.approved_pdf_provider import (
    ApprovedPdfRoute, approved_pdf_provider, load_approved_routes,
)
from dsp_platform.research_retrieval.multi_document_research import ResearchIdentity
from dsp_platform.research_retrieval.unified_research_recovery import execute_research_recovery
from dsp_platform.research_retrieval.financial_document_pipeline import DocumentPipelineResult
from dsp_platform.research_retrieval.financial_metric_extraction import MetricObservation
from decimal import Decimal

ID = ResearchIdentity("ASIANPAINT", "NSE", "INE021A01026", "INR", "equity",
                      date(2026, 3, 31), "consolidated")
START = date(2025, 4, 1)
RAW = b"%PDF-1.7 fixture"
DIGEST = sha256(RAW).hexdigest()
URL = "https://example.org/annual.pdf"
ROUTE = ApprovedPdfRoute(ID, START, URL, DIGEST, (5, 6), "issuer_annual_report", "reviewed")


def configured():
    return json.dumps([asdict(ROUTE)], default=str)


def fixture_fetcher(raw=RAW, **changes):
    metadata = dict(status_code=200, url=URL, final_url=URL, redirect_chain=(),
                    content_type="application/pdf", content_hash=DIGEST)
    metadata.update(changes)
    client = Mock()
    client.fetch_raw.return_value = (SimpleNamespace(**metadata), raw)
    return client


def test_config_round_trip():
    assert load_approved_routes(configured()) == (ROUTE,)


@pytest.mark.parametrize("changes", [
    {"url": "http://example.org/report.pdf"},
    {"url": "https://example.org/report.pdf?token=1"},
    {"url": "https://user@example.org/report.pdf"},
    {"url": "https://example.org/report.html"},
    {"pages": [0]},
    {"pages": [1, 1]},
    {"pages": list(range(1, 10))},
    {"document_sha256": "bad"},
    {"source_category": "unapproved"},
    {"review_reference": ""},
    {"unexpected": True},
])
def test_invalid_config(changes):
    rows = json.loads(configured())
    rows[0].update(changes)
    with pytest.raises(ValueError):
        load_approved_routes(json.dumps(rows))


def test_duplicate_fields_rejected():
    with pytest.raises(ValueError):
        load_approved_routes('[{"url":"a","url":"b"}]')


def test_duplicate_routes_rejected():
    rows = json.loads(configured())
    with pytest.raises(ValueError):
        load_approved_routes(json.dumps(rows + rows))


@pytest.mark.parametrize("identity,start,known", [
    (replace(ID, accounting_basis="standalone"), START, ()),
    (replace(ID, period_end=date(2025, 3, 31)), date(2024, 4, 1), ()),
    (ID, date(2025, 10, 1), ()),
    (ID, None, ()),
    (ID, START, (DIGEST,)),
])
def test_context_or_cached_hash_skips_network(identity, start, known):
    client = fixture_fetcher()
    assert approved_pdf_provider(identity, start, (ROUTE,), known_hashes=known, fetcher=client) is None
    client.fetch_raw.assert_not_called()


@pytest.mark.parametrize("raw,changes", [
    (b"%PDF-1.7 changed", {}),
    (RAW, {"status_code": 403}),
    (RAW, {"final_url": "https://other.example/report.pdf"}),
    (RAW, {"redirect_chain": (URL,)}),
    (RAW, {"content_type": "text/html"}),
    (RAW, {"content_hash": "b" * 64}),
])
def test_rejected_response_never_extracted(raw, changes):
    client = fixture_fetcher(raw, **changes)
    extract = Mock()
    provider = approved_pdf_provider(ID, START, (ROUTE,), fetcher=client, extractor=extract)
    result = execute_research_recovery(ID, (provider,), period_start=START, allow_recovery=True)
    assert result.attempts[0].status == "provider_failed"
    assert not result.documents
    extract.assert_not_called()


def test_recovery_runs_only_when_enabled_and_reconciles(monkeypatch):
    from dsp_platform.research_retrieval import approved_pdf_provider as module
    client = fixture_fetcher()
    extracted = SimpleNamespace(document_sha256=DIGEST, pages=(), unavailable_pages=(),
                                authorized_for_valuation=False, financial_metrics_verified=False)
    extractor = Mock(return_value=extracted)
    obs = MetricObservation(ID.symbol, ID.exchange, ID.isin, "total_assets", ID.period_end,
                            ID.accounting_basis, Decimal("100"), Decimal("100"), "INR", "INR",
                            URL, 5, DIGEST, "a" * 64, "Total assets 100", 0)
    document = DocumentPipelineResult(DIGEST, (obs,), (), (), (), (), (5,))
    process = Mock(return_value=document)
    monkeypatch.setattr(module, "process_financial_pages", process)
    provider = approved_pdf_provider(ID, START, (ROUTE,), fetcher=client, extractor=extractor)
    offline = execute_research_recovery(ID, (provider,), period_start=START)
    assert not offline.documents
    client.fetch_raw.assert_not_called()
    live = execute_research_recovery(ID, (provider,), period_start=START, allow_recovery=True)
    assert live.documents == (document,)
    assert live.attempts[0].status == "coverage_improved"
    assert "total_assets" not in {r.metric for r in live.research.recovery_requirements}
    assert not live.authorized_for_valuation
    client.fetch_raw.assert_called_once_with(URL)
    extractor.assert_called_once_with(RAW, DIGEST, (5, 6), mode="layout")
