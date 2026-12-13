import hashlib
from types import SimpleNamespace

import pytest

from dsp_platform.research_retrieval.universal_acquisition import (
    AcquisitionIdentity,
    AcquisitionTarget,
    UniversalDocumentAcquirer,
)


class FakeFetcher:

    def __init__(self, failures=(), corrupt=False):
        self.failures = set(failures)
        self.corrupt = corrupt
        self.calls = []

    def fetch_with_raw(self, url):

        self.calls.append(url)

        if url in self.failures:
            raise TimeoutError("Synthetic source failure")

        raw = b"synthetic financial document"

        doc = SimpleNamespace(
            url=url,
            final_url=url,
            status_code=200,
            redirect_chain=(),
            content_type="text/html",
            content_hash=(
                "0" * 64 if self.corrupt else
                hashlib.sha256(raw).hexdigest()
            ),
            fetched_at="2026-12-11T00:00:00Z",
        )

        return doc, raw


def identity(asset="equity", exchange="NSE"):

    return AcquisitionIdentity(
        symbol="SYNTHETIC",
        exchange=exchange,
        isin="INE000A01009",
        currency="INR",
        asset_class=asset,
    )


TARGETS = (
    AcquisitionTarget(
        "SOURCE_A",
        "financial_documents",
        "https://example.com/annual.html",
    ),
    AcquisitionTarget(
        "SOURCE_B",
        "financial_documents",
        "https://example.org/cashflow.html",
    ),
)


def engine(fetcher, allowed=True):

    retained = []

    instance = UniversalDocumentAcquirer(
        fetcher=fetcher,
        access_policy=lambda *args: allowed,
        retain=lambda raw, meta: retained.append(
            (raw, meta)
        ),
    )

    return instance, retained


@pytest.mark.parametrize(
    "asset",
    [
        "equity",
        "reit",
        "invit",
        "etf",
        "mutual_fund",
        "bond",
        "fixed_income",
    ],
)
def test_multi_security_acquisition(asset):

    acquirer, retained = engine(FakeFetcher())

    out = acquirer.collect(
        identity(asset),
        TARGETS,
    )

    assert out["documents_retrieved"] == 2
    assert len(retained) == 2

    assert retained[0][1]["asset_class"] == asset
    assert retained[0][1]["identity_verified"] is False

    assert out["authorized_for_valuation"] is False
    assert out["financial_metrics_verified"] is False


def test_partial_recovery():

    fetcher = FakeFetcher(
        failures=[TARGETS[0].url]
    )

    acquirer, retained = engine(fetcher)

    out = acquirer.collect(identity(), TARGETS)

    assert out["status"] == "partial"
    assert out["documents_retrieved"] == 1
    assert len(fetcher.calls) == 2
    assert len(retained) == 1


def test_source_policy_blocks_network():

    fetcher = FakeFetcher()

    acquirer, retained = engine(
        fetcher,
        allowed=False,
    )

    out = acquirer.collect(identity(), TARGETS)

    assert out["documents_retrieved"] == 0
    assert fetcher.calls == []
    assert retained == []


def test_duplicate_documents():

    fetcher = FakeFetcher()

    acquirer, retained = engine(fetcher)

    out = acquirer.collect(
        identity(),
        [TARGETS[0], TARGETS[0], TARGETS[1]],
    )

    assert len(fetcher.calls) == 2
    assert out["documents_retrieved"] == 2


def test_corrupt_hash_rejected():

    acquirer, retained = engine(
        FakeFetcher(corrupt=True)
    )

    out = acquirer.collect(identity(), TARGETS)

    assert out["documents_retrieved"] == 0
    assert retained == []


@pytest.mark.parametrize("url", [
    "http://example.com/report",
    "https://127.0.0.1/report",
    "https://169.254.169.254/report",
    "https://user:password@example.com/report",
    "https://example.com/report?token=private",
])
def test_unsafe_destination(url):

    fetcher = FakeFetcher()

    acquirer, retained = engine(fetcher)

    target = AcquisitionTarget(
        "SOURCE_A",
        "financial_documents",
        url,
    )

    out = acquirer.collect(identity(), [target])

    assert out["documents_retrieved"] == 0
    assert fetcher.calls == []
    assert retained == []


def test_all_sources_unavailable():

    fetcher = FakeFetcher(
        failures=[t.url for t in TARGETS]
    )

    acquirer, retained = engine(fetcher)

    out = acquirer.collect(identity(), TARGETS)

    assert out["status"] == "unavailable"
    assert out["documents_retrieved"] == 0
    assert retained == []


def test_document_budget():

    fetcher = FakeFetcher()

    acquirer, retained = engine(fetcher)

    targets = [
        AcquisitionTarget(
            "SOURCE_A",
            "financial_documents",
            f"https://example.com/{i}.html",
        )
        for i in range(20)
    ]

    out = acquirer.collect(identity(), targets)

    assert len(fetcher.calls) == 8
    assert out["documents_retrieved"] == 8


def test_invalid_identity():

    with pytest.raises(ValueError):

        AcquisitionIdentity(
            symbol="INVALID",
            exchange="NSE",
            isin="INVALID",
            currency="INR",
            asset_class="equity",
        )
