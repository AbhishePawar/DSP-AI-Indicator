from types import SimpleNamespace

import pytest

from api_platform.api import automatic_source_discovery as auto


CASES = [
    ("NSE", "TESTEQ", "INR", "equity"),
    ("BSE", "TESTBANK", "INR", "equity"),
    ("NSE", "TESTNBFC", "INR", "equity"),
    ("NSE", "TESTREIT", "INR", "reit"),
    ("NSE", "TESTINVIT", "INR", "invit"),
    ("NSE", "TESTETF", "INR", "etf"),
    ("AMFI", "TESTMF", "INR", "mutual_fund"),
    ("NSE", "TESTBOND", "INR", "bond"),
    ("NASDAQ", "TESTUS", "USD", "equity"),
    ("LSE", "TESTUK", "GBP", "equity"),
]


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setenv(
        "DSP_AUTO_SOURCE_DISCOVERY", "true"
    )
    monkeypatch.setenv(
        "DSP_UNIVERSAL_SOURCE_DISCOVERY", "true"
    )
    monkeypatch.setenv(
        "DSP_ENVIRONMENT", "test"
    )
    monkeypatch.setattr(
        auto, "_STATE", auto._DiscoveryState()
    )

    calls = []

    def discover(query):
        calls.append(query)
        return SimpleNamespace(
            status="discovered",
            sources=[
                SimpleNamespace(
                    url="https://example.com/filing.pdf"
                ),
                SimpleNamespace(
                    url="https://example.org/report.pdf"
                ),
            ],
        )

    monkeypatch.setattr(auto, "_discover", discover)
    return calls


def assessment(venue, symbol, currency, asset):
    return {
        "status": "reference_candidate",
        "identity": {
            "symbol": symbol,
            "exchange": venue,
            "currency": currency,
            "isin": "INE000A01009",
            "asset_class": asset,
            "ambiguous": False,
        },
    }


@pytest.mark.parametrize(
    "venue,symbol,currency,asset", CASES
)
def test_multiple_security_classes(
    setup, venue, symbol, currency, asset
):
    out = auto.maybe_discover_sources(
        assessment(venue, symbol, currency, asset)
    )

    assert out["status"] == "discovered"
    assert len(out["documents"]) == 2

    assert symbol in setup[0]
    assert currency in setup[0]
    assert asset in setup[0]

    assert out["independently_verified"] is False
    assert out["financial_metrics_verified"] is False
    assert out["authorized_for_valuation"] is False
    assert out["retrieval_performed"] is False


@pytest.mark.parametrize("field,value", [
    ("ambiguous", True),
    ("isin", ""),
    ("isin", "INVALID"),
    ("symbol", "../invalid"),
    ("exchange", "https://invalid"),
    ("currency", "RUPEES"),
    ("asset_class", ""),
])
def test_invalid_identity_blocks_discovery(
    setup, field, value
):
    a = assessment("NSE", "TESTEQ", "INR", "equity")
    a["identity"][field] = value

    assert auto.maybe_discover_sources(a) is None
    assert not setup


def test_legacy_mode_preserved(setup, monkeypatch):
    monkeypatch.setenv(
        "DSP_UNIVERSAL_SOURCE_DISCOVERY", "false"
    )

    a = assessment("NSE", "TESTREIT", "INR", "reit")

    assert auto.maybe_discover_sources(a) is None
    assert not setup


def test_production_remains_disabled(
    setup, monkeypatch
):
    monkeypatch.setenv(
        "DSP_ENVIRONMENT", "production"
    )

    a = assessment("NSE", "TESTEQ", "INR", "equity")

    assert auto.maybe_discover_sources(a) is None
    assert not setup


def test_asset_class_cache_separation():
    a = assessment("NSE", "TESTEQ", "INR", "equity")
    b = assessment("NSE", "TESTEQ", "INR", "etf")

    assert (
        auto._universal_discovery_identity(a["identity"])
        !=
        auto._universal_discovery_identity(b["identity"])
    )


def test_currency_cache_separation():
    a = assessment("NSE", "TESTEQ", "INR", "equity")
    b = assessment("NSE", "TESTEQ", "USD", "equity")

    assert (
        auto._universal_discovery_identity(a["identity"])
        !=
        auto._universal_discovery_identity(b["identity"])
    )
