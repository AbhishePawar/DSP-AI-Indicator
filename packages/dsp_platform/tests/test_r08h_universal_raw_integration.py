
from hashlib import sha256
from types import SimpleNamespace

import pytest

from dsp_platform.research_retrieval.universal_acquisition import (
    AcquisitionIdentity,
    AcquisitionTarget,
    UniversalDocumentAcquirer,
    MAX_BYTES,
    CONTENT_TYPES,
)

from dsp_platform.research_retrieval.url_safety import (
    DefaultSafeHttpFetcher,
)


URL = "https://example.com/annual-report.pdf"


def identity():

    return AcquisitionIdentity(
        symbol="TEST",
        exchange="NSE",
        isin="INE040A01034",
        currency="INR",
        asset_class="equity",
    )


def target(url=URL):

    return AcquisitionTarget(
        source_id="TEST_SOURCE",
        capability="filings",
        url=url,
    )


class RawFetcher(DefaultSafeHttpFetcher):

    def __init__(
        self,
        raw=b"%PDF-test",
        content_type="application/pdf",
        corrupt=False,
        failures=(),
    ):

        super().__init__()

        self.raw = raw
        self.content_type = content_type
        self.corrupt = corrupt
        self.failures = set(failures)
        self.calls = []

    def fetch_raw(self, url):

        self.calls.append(url)

        if url in self.failures:

            raise TimeoutError(
                "Synthetic timeout"
            )

        document = SimpleNamespace(
            url=url,
            final_url=url,
            status_code=200,
            redirect_chain=(),
            content_type=self.content_type,
            content_hash=(
                "0" * 64
                if self.corrupt else
                sha256(self.raw).hexdigest()
            ),
            fetched_at="2026-12-11T00:00:00Z",
            text_content="",
        )

        return document, self.raw

    def fetch_with_raw(self, url):

        pytest.fail(
            "Legacy parsing interface must not run"
        )

    def parse_raw(self, document, raw):

        pytest.fail(
            "Acquisition must not parse documents"
        )


def engine(fetcher, retained, permitted=True):

    return UniversalDocumentAcquirer(
        access_policy=lambda *args: permitted,
        retain=lambda raw, manifest:
            retained.append((raw, manifest)),
        fetcher=fetcher,
    )


def test_raw_retention_without_parsing():

    retained = []

    fetcher = RawFetcher()

    result = engine(
        fetcher, retained
    ).collect(
        identity(), (target(),)
    )

    assert result["status"] == (
        "retrieved_for_review"
    )

    assert result["documents_retrieved"] == 1

    assert len(retained) == 1

    raw, manifest = retained[0]

    assert raw == fetcher.raw

    assert manifest["content_hash"] == (
        sha256(raw).hexdigest()
    )

    assert manifest["document_parse_status"] == (
        "not_requested"
    )

    assert manifest["identity_verified"] is False

    assert manifest["financial_metrics_verified"] is False

    assert manifest["authorized_for_valuation"] is False

    assert manifest[
        "authorized_for_customer_display"
    ] is False


def test_large_financial_report():

    raw = b"%PDF-" + b"x" * 6_000_000

    retained = []

    result = engine(
        RawFetcher(raw=raw),
        retained,
    ).collect(
        identity(), (target(),)
    )

    assert result["documents_retrieved"] == 1

    assert len(retained[0][0]) == len(raw)


def test_document_size_limit():

    retained = []

    result = engine(
        RawFetcher(
            raw=b"x" * (MAX_BYTES + 1)
        ),
        retained,
    ).collect(
        identity(), (target(),)
    )

    assert result["documents_retrieved"] == 0

    assert not retained


@pytest.mark.parametrize(
    "content_type",
    [
        "application/pdf",
        "text/html",
        "text/plain",
        "application/json",
        "application/xml",
        "text/xml",
    ],
)
def test_supported_financial_content(content_type):

    retained = []

    result = engine(
        RawFetcher(
            content_type=content_type
        ),
        retained,
    ).collect(
        identity(), (target(),)
    )

    assert content_type in CONTENT_TYPES

    assert result["documents_retrieved"] == 1


def test_source_access_policy_preserved():

    retained = []

    fetcher = RawFetcher()

    result = engine(
        fetcher,
        retained,
        permitted=False,
    ).collect(
        identity(), (target(),)
    )

    assert result["documents_retrieved"] == 0

    assert fetcher.calls == []

    assert retained == []


def test_invalid_document_hash():

    retained = []

    result = engine(
        RawFetcher(corrupt=True),
        retained,
    ).collect(
        identity(), (target(),)
    )

    assert result["documents_retrieved"] == 0

    assert not retained


def test_multiple_source_recovery():

    retained = []

    alternative = (
        "https://example.org/report.pdf"
    )

    fetcher = RawFetcher(
        failures=(URL,)
    )

    result = engine(
        fetcher, retained
    ).collect(
        identity(),
        (
            target(),
            target(alternative),
        ),
    )

    assert result["status"] == "partial"

    assert result["documents_retrieved"] == 1

    assert fetcher.calls == [
        URL, alternative
    ]

    assert len(retained) == 1

    assert retained[0][1]["source_url"] == (
        alternative
    )


def test_storage_failure_does_not_authorize():

    def fail_storage(*args):

        raise OSError("Storage unavailable")

    service = UniversalDocumentAcquirer(
        access_policy=lambda *args: True,
        retain=fail_storage,
        fetcher=RawFetcher(),
    )

    result = service.collect(
        identity(), (target(),)
    )

    assert result["documents_retrieved"] == 0

    assert result["authorized_for_valuation"] is False


def test_default_fetcher_configuration():

    service = UniversalDocumentAcquirer(
        access_policy=lambda *args: False,
        retain=lambda *args: None,
    )

    assert service.fetcher.policy.max_body_bytes == (
        20_000_000
    )

    assert service.fetcher.policy.max_redirects == 0

    assert "text/plain" in (
        service.fetcher.policy.allowed_content_types
    )

    assert callable(service.fetcher.fetch_raw)

