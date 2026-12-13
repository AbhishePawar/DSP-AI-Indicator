from collections import deque, OrderedDict
from types import SimpleNamespace

import pytest

from api_platform.api import indianapi_candidate_research as bridge

ASSESSMENT = {
    "status": "reference_candidate",
    "identity": {"symbol": "TCS", "isin": "INE467B01029", "exchange": "NSE",
                 "asset_class": "equity", "currency": "INR", "ambiguous": False},
}

@pytest.fixture
def setup(monkeypatch):
    monkeypatch.setenv("DSP_INDIANAPI_ENABLED", "true")
    monkeypatch.setenv("DSP_INDIANAPI_ACCESS_AUTHORIZED", "true")
    monkeypatch.setenv("DSP_ENVIRONMENT", "staging")
    monkeypatch.setattr(bridge, "_attempts", deque())
    monkeypatch.setattr(bridge, "_cache", OrderedDict())
    monkeypatch.setattr(bridge, "_busy", False)
    calls = []
    class Client:
        def stock(self, symbol, *, isin):
            calls.append((symbol, isin))
            return SimpleNamespace(provider_identity_matched=True, payload={"private": "raw vendor response"})
    monkeypatch.setattr(bridge, "_client", Client())
    monkeypatch.setattr(bridge, "normalize_stock_snapshot", lambda candidate: {
        "periods": [{"mapped_candidates": {"vendor_total_assets": {"decimal": "100"},
                                            "vendor_net_income": {"decimal": None}}}]
    })
    return calls

@pytest.mark.parametrize("name", ["DSP_INDIANAPI_ENABLED", "DSP_INDIANAPI_ACCESS_AUTHORIZED"])
def test_requires_opt_in(setup, monkeypatch, name):
    monkeypatch.setenv(name, "false")
    assert bridge.maybe_indianapi_candidates(ASSESSMENT) is None
    assert not setup

def test_production_disabled(setup, monkeypatch):
    monkeypatch.setenv("DSP_ENVIRONMENT", "production")
    assert bridge.maybe_indianapi_candidates(ASSESSMENT) is None
    assert not setup

def test_status_only_and_reuse(setup):
    result = bridge.maybe_indianapi_candidates(ASSESSMENT)
    assert result["status"] == "candidate_retrieved_for_review"
    assert result["provider_identity_matched"]
    assert not result["authorized_for_customer_display"]
    assert not result["authorized_for_valuation"]
    assert "payload" not in result
    assert result["normalization_status"] == "partial_candidates"
    assert result["normalized_period_count"] == 1
    assert result["numeric_candidate_count"] == 1
    assert "mapped_candidates" not in str(result)
    assert bridge.maybe_indianapi_candidates(ASSESSMENT) == result
    assert len(setup) == 1

def test_ambiguous_identity(setup):
    assessment = {**ASSESSMENT, "identity": {**ASSESSMENT["identity"], "ambiguous": True}}
    assert bridge.maybe_indianapi_candidates(assessment) is None
    assert not setup

def test_failure_is_sanitized(setup, monkeypatch):
    def fail(*args, **kwargs):
        raise RuntimeError("sensitive diagnostic text")
    monkeypatch.setattr(bridge._client, "stock", fail)
    result = bridge.maybe_indianapi_candidates(ASSESSMENT)
    assert result["status"] == "unavailable"
    assert "sensitive" not in str(result)
    assert not result["authorized_for_valuation"]


def test_normalization_failure_preserves_retrieval_and_fallback(setup, monkeypatch):
    def fail(candidate):
        raise ValueError("private vendor data")
    monkeypatch.setattr(bridge, "normalize_stock_snapshot", fail)
    result = bridge.maybe_indianapi_candidates(ASSESSMENT)
    assert result["status"] == "candidate_retrieved_for_review"
    assert result["normalization_status"] == "unavailable"
    assert result["numeric_candidate_count"] == 0
    assert "private" not in str(result)
    assert not result["authorized_for_valuation"]
