"""Offline reviewed-source acquisition boundary tests."""
from dataclasses import replace
import hashlib

import pytest
from dsp_platform.research_retrieval.models import FetchedDocument
from dsp_platform.research_retrieval.reviewed_documents import (
    ReviewedDocumentError, acquire_reviewed_document, reviewed_sources,
)


class FakeFetcher:
    def __init__(self, source, **changes):
        self.raw = b"<html>Synthetic test content</html>"
        doc = FetchedDocument(
            url=source.url, final_url=source.url, status_code=200,
            content_type="text/html",
            text_content="TCS Tata Consultancy Services INE467B01029 March 31, 2026",
            content_hash=hashlib.sha256(self.raw).hexdigest(),
            fetched_at="2026-12-11T00:00:00+00:00",
        )
        self.doc = replace(doc, **changes)
        self.calls = []

    def fetch_with_raw(self, url):
        self.calls.append(url)
        return self.doc, self.raw


def test_only_reviewed_listing():
    assert len(reviewed_sources(" tcs ", "nse")) == 2
    for ticker, exchange in (("TCS", "BSE"), ("INFY", "NSE")):
        with pytest.raises(ReviewedDocumentError, match="ISSUER_NOT_REVIEWED"):
            reviewed_sources(ticker, exchange)


def test_candidate_preserves_hash_and_denies_authority():
    for source in reviewed_sources("TCS", "NSE"):
        fetcher = FakeFetcher(source)
        meta, raw = acquire_reviewed_document(source, fetcher=fetcher)
        assert fetcher.calls == [source.url]
        assert meta["source_hash"] == hashlib.sha256(raw).hexdigest()
        assert meta["expected_period_end"] == source.period_end
        assert meta["identity_status"] == "review_required"
        for flag in ("financial_evidence_verified", "authenticated_provider",
                     "authorized_for_valuation", "authorized_for_buffett",
                     "authorized_for_recommendation", "authorized_for_customer_display"):
            assert meta[flag] is False


def test_unreviewed_url_never_fetched():
    source = reviewed_sources("TCS", "NSE")[0]
    fetcher = FakeFetcher(source)
    with pytest.raises(ReviewedDocumentError, match="SOURCE_NOT_REVIEWED"):
        acquire_reviewed_document(replace(source, url="https://example.invalid/"), fetcher=fetcher)
    assert fetcher.calls == []


@pytest.mark.parametrize("changes", [
    {"final_url": "https://example.invalid/"},
    {"redirect_chain": ("https://www.tcs.com/",)},
    {"status_code": 403},
    {"content_type": "application/json"},
])
def test_wrong_transport_rejected(changes):
    source = reviewed_sources("TCS", "NSE")[0]
    with pytest.raises(ReviewedDocumentError, match="DOCUMENT_TRANSPORT_MISMATCH"):
        acquire_reviewed_document(source, fetcher=FakeFetcher(source, **changes))


def test_wrong_hash_rejected():
    source = reviewed_sources("TCS", "NSE")[0]
    with pytest.raises(ReviewedDocumentError, match="DOCUMENT_HASH_MISMATCH"):
        acquire_reviewed_document(source, fetcher=FakeFetcher(source, content_hash="0" * 64))


def test_wrong_identity_rejected():
    source = reviewed_sources("TCS", "NSE")[0]
    with pytest.raises(ReviewedDocumentError, match="ISIN_MARKER_MISSING"):
        acquire_reviewed_document(source, fetcher=FakeFetcher(source, text_content="TCS Tata Consultancy Services"))


def test_wrong_period_rejected():
    source = reviewed_sources("TCS", "NSE")[1]
    with pytest.raises(ReviewedDocumentError, match="REPORTING_PERIOD_MARKER_MISSING"):
        acquire_reviewed_document(source, fetcher=FakeFetcher(source, text_content="TCS Tata Consultancy Services March 31, 2025"))
