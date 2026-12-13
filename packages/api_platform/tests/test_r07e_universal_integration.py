import hashlib
import json

from collections import deque
from types import SimpleNamespace

import pytest

from api_platform.api import automatic_document_retrieval as auto

from dsp_platform.research_retrieval import universal_acquisition as acquisition


URL_A = "https://example.com/filings/annual.html"
URL_B = "https://example.org/reports/cashflow.html"

ROUTES = [
    {
        "host": "example.com",
        "path_prefix": "/filings/",
        "source_id": "SOURCE_A",
        "capability": "documents",
    },
    {
        "host": "example.org",
        "path_prefix": "/reports/",
        "source_id": "SOURCE_B",
        "capability": "documents",
    },
]


def assessment(asset="equity"):

    return {
        "status": "reference_candidate",
        "identity": {
            "symbol": "SYNTHETIC",
            "exchange": "NSE",
            "isin": "INE000A01009",
            "currency": "INR",
            "asset_class": asset,
            "ambiguous": False,
        },
    }


def discovery(*urls):

    return {
        "documents": [
            {"url": url}
            for url in urls
        ]
    }


@pytest.fixture
def setup(monkeypatch, tmp_path):

    root = tmp_path / "automatic-research"
    root.mkdir(mode=0o700)

    monkeypatch.setenv(
        "DSP_AUTO_DOCUMENT_RETRIEVAL", "true"
    )

    monkeypatch.setenv(
        "DSP_UNIVERSAL_DOCUMENT_RETRIEVAL", "true"
    )

    monkeypatch.setenv(
        "DSP_UNIVERSAL_SOURCE_ROUTES",
        json.dumps(ROUTES),
    )

    monkeypatch.setenv(
        "DSP_ENVIRONMENT", "test"
    )

    monkeypatch.setenv(
        "DSP_AUTO_EVIDENCE_ROOT", str(root)
    )

    monkeypatch.setattr(auto, "_ATTEMPTS", deque())
    monkeypatch.setattr(auto, "_CACHE", {})

    monkeypatch.setattr(
        auto, "_permitted",
        lambda *args: True,
    )

    calls = []

    class FakeFetcher:

        def __init__(self, *args, **kwargs):
            pass

        def fetch_raw(self, url):

            calls.append(url)

            raw = ("synthetic:" + url).encode()

            return SimpleNamespace(
                url=url,
                final_url=url,
                redirect_chain=(),
                status_code=200,
                content_type="text/html",
                content_hash=hashlib.sha256(raw).hexdigest(),
                fetched_at="2026-12-11T00:00:00Z",
            ), raw

    monkeypatch.setattr(
        acquisition,
        "DefaultSafeHttpFetcher",
        FakeFetcher,
    )

    return root, calls


@pytest.mark.parametrize("asset", [
    "equity",
    "reit",
    "invit",
    "etf",
    "mutual_fund",
    "bond",
])
def test_canonical_multiple_assets(setup, asset):

    root, calls = setup

    out = auto.maybe_retrieve_documents(
        assessment(asset),
        discovery(URL_A, URL_B),
    )

    assert out["documents_retrieved"] == 2
    assert out["status"] == "retrieved_for_review"
    assert calls == [URL_A, URL_B]

    assert len(list(root.glob("*.candidate"))) == 2
    assert len(list(root.glob("*.manifest.json"))) == 2

    assert out["authorized_for_valuation"] is False
    assert out["authorized_for_buffett"] is False
    assert out["financial_metrics_verified"] is False


def test_real_policy_gate(setup, monkeypatch):

    root, calls = setup

    monkeypatch.setattr(
        auto,
        "_permitted",
        lambda *args: False,
    )

    out = auto.maybe_retrieve_documents(
        assessment(),
        discovery(URL_A, URL_B),
    )

    assert calls == []
    assert list(root.iterdir()) == []
    assert out["documents_retrieved"] == 0


def test_unconfigured_host_rejected(setup):

    targets = auto._universal_targets(
        discovery(
            "https://example.com.evil.invalid/filings/a"
        )
    )

    assert targets == ()


def test_unconfigured_path_rejected(setup):

    targets = auto._universal_targets(
        discovery("https://example.com/private/data")
    )

    assert targets == ()


def test_duplicate_url_rejected(setup):

    targets = auto._universal_targets(
        discovery(URL_A, URL_A, URL_B)
    )

    assert len(targets) == 2


def test_partial_policy_failure(setup, monkeypatch):

    root, calls = setup

    monkeypatch.setattr(
        auto,
        "_permitted",
        lambda source, capability, url:
            source == "SOURCE_B",
    )

    out = auto.maybe_retrieve_documents(
        assessment(),
        discovery(URL_A, URL_B),
    )

    assert out["status"] == "partial"
    assert out["documents_retrieved"] == 1
    assert calls == [URL_B]


def test_shared_request_budget(setup):

    auto.maybe_retrieve_documents(
        assessment(),
        discovery(URL_A),
    )

    second = auto.maybe_retrieve_documents(
        assessment(),
        discovery(URL_B),
    )

    assert second["status"] == "deferred"
    assert second["limitation"] == "retrieval_request_budget"


def test_production_disabled(setup, monkeypatch):

    monkeypatch.setenv(
        "DSP_ENVIRONMENT",
        "production",
    )

    assert auto.maybe_retrieve_documents(
        assessment(),
        discovery(URL_A),
    ) is None


def test_ambiguous_identity_rejected(setup):

    a = assessment()
    a["identity"]["ambiguous"] = True

    result = auto.maybe_retrieve_documents(
        a,
        discovery(URL_A),
    )

    assert result["status"] == "blocked"
    assert setup[1] == []


def test_malformed_configuration(setup, monkeypatch):

    monkeypatch.setenv(
        "DSP_UNIVERSAL_SOURCE_ROUTES",
        "not-json",
    )

    assert auto._universal_targets(
        discovery(URL_A)
    ) == ()
