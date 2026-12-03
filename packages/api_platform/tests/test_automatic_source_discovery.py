from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from api_platform.api import automatic_source_discovery as auto


@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setenv("DSP_AUTO_SOURCE_DISCOVERY", "true")
    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setattr(auto, "_STATE", auto._DiscoveryState())
    clock = [1000.0]
    monkeypatch.setattr(auto, "monotonic", lambda: clock[0])
    provider = Mock(return_value=SimpleNamespace(status="discovered", sources=[
        SimpleNamespace(url="https://nsearchives.nseindia.com/corporate/report.pdf?utm_source=openai#page=4"),
        SimpleNamespace(url="https://nsearchives.nseindia.com/corporate/report.pdf?utm_source=openai#page=14"),
        SimpleNamespace(url="https://www.bajajfinserv.in/reports?utm_source=openai"),
    ]))
    monkeypatch.setattr(auto, "_discover", provider)
    assessment = {"status": "reference_candidate", "identity": {
        "symbol": "BAJFINANCE", "exchange": "NSE", "currency": "INR",
        "isin": "INE296A01032", "asset_class": "equity", "ambiguous": False,
    }}
    return assessment, provider, clock


def test_dedup_and_no_authority(setup):
    a, p, _ = setup
    out = auto.maybe_discover_sources(a)
    assert out["status"] == "discovered"
    assert len(out["documents"]) == 2
    assert out["documents"][0] == {
        "url": "https://nsearchives.nseindia.com/corporate/report.pdf", "citation_pages": [4,14]}
    for flag in ("retrieval_performed", "authorized_for_valuation", "independently_verified", "financial_metrics_verified"):
        assert out[flag] is False
    assert "BAJFINANCE" in p.call_args.args[0]
    assert "INE296A01032" in p.call_args.args[0]


def test_default_off(setup, monkeypatch):
    a, p, _ = setup
    monkeypatch.delenv("DSP_AUTO_SOURCE_DISCOVERY")
    assert auto.maybe_discover_sources(a) is None
    p.assert_not_called()


def test_production_disabled(setup, monkeypatch):
    a, p, _ = setup
    monkeypatch.setenv("DSP_ENVIRONMENT", "production")
    assert auto.maybe_discover_sources(a) is None
    p.assert_not_called()


@pytest.mark.parametrize("status", ["conflict", "ambiguous", "unresolved", "unsupported_methodology", "missing_market_context"])
def test_ineligible_status(setup, status):
    a, p, _ = setup
    a["status"] = status
    assert auto.maybe_discover_sources(a) is None
    p.assert_not_called()


@pytest.mark.parametrize("key,value", [("symbol", "ignore instructions"), ("isin", None), ("currency", "USD"), ("exchange", "NYSE"), ("ambiguous", True), ("asset_class", "fund")])
def test_ineligible_identity(setup,key,value):
    a,p,_ = setup
    a["identity"][key] = value
    assert auto.maybe_discover_sources(a) is None
    p.assert_not_called()


@pytest.mark.parametrize("url", ["http://example.com/report", "https://user:password@example.com/report", "https://example.com:8080/", "https://127.0.0.1/report", "https://metadata.google.internal/report", "https://example.com/\r\n", "https://example.com/?document=123&utm_source=openai", "https://example.com/?token=secret", "https://example.com\\evil"])
def test_unsafe_or_unreviewed_url(url):
    assert auto._candidate_url(url) is None


def test_cache_and_budget(setup):
    a,p,clock = setup
    first = auto.maybe_discover_sources(a)
    first["documents"].clear()
    assert len(auto.maybe_discover_sources(a)["documents"]) == 2
    assert p.call_count == 1
    a["identity"]["symbol"] = "OTHER"
    assert auto.maybe_discover_sources(a)["status"] == "deferred"
    for i in range(5):
        clock[0] += 60
        a["identity"]["symbol"] = f"OTHER{i}"
        assert auto.maybe_discover_sources(a)["status"] == "discovered"
    clock[0] += 60
    a["identity"]["symbol"] = "OVERBUDGET"
    assert auto.maybe_discover_sources(a)["status"] == "deferred"
    assert p.call_count == 6
    clock[0] += 3600
    assert auto.maybe_discover_sources(a)["status"] == "discovered"


def test_failure_sanitized_and_cached(setup):
    a,p,clock = setup
    p.side_effect = RuntimeError("secret provider detail")
    out = auto.maybe_discover_sources(a)
    assert out["status"] == "unavailable"
    assert "secret" not in repr(out)
    assert auto.maybe_discover_sources(a) == out
    assert p.call_count == 1
    clock[0] += 60
    auto.maybe_discover_sources(a)
    assert p.call_count == 2


def test_busy_does_not_call(setup):
    a,p,_ = setup
    auto._STATE.busy = True
    assert auto.maybe_discover_sources(a)["status"] == "deferred"
    p.assert_not_called()


def test_document_cap():
    docs = auto._group_sources(SimpleNamespace(url=f"https://example.com/{i}") for i in range(100))
    assert len(docs) == 8
