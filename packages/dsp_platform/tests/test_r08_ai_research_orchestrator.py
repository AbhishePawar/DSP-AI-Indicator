from datetime import date
from decimal import Decimal

import pytest

from contracts.enums import AssetClass
from dsp_platform.research_retrieval.ai_research_orchestrator import (
    ResearchRequest, Candidate, collect_candidates,
)


class Provider:
    def __init__(self, provider_id, metric=None, fail=False):
        self.provider_id = provider_id
        self.metric = metric
        self.fail = fail
        self.calls = []

    def collect(self, request, metrics):
        self.calls.append(metrics)
        if self.fail:
            raise RuntimeError("private provider error")
        if self.metric not in metrics:
            return ()
        return (Candidate(request, self.metric, Decimal("1"), "INR",
                          "https://example.org/report.pdf", "page 1", "consolidated"),)


def request(asset=AssetClass.EQUITY, subtype=None):
    return ResearchRequest("SYNTHETIC", "NSE", "INR", asset,
                           date(2026, 3, 31), subtype=subtype)


def test_complementary_providers_and_failure():
    a = Provider("a", "revenue")
    b = Provider("b", fail=True)
    c = Provider("c", "net_profit")
    out = collect_candidates(request(), (a, b, c))
    assert [x.metric for x in out.candidates] == ["revenue", "net_profit"]
    assert "revenue" not in c.calls[0]
    assert out.attempts[1] == ("b", "unavailable")
    assert "total_assets" in out.missing_metrics
    assert not out.authorized_for_valuation
    assert not out.financial_metrics_verified


def test_budget():
    a, b = Provider("a", "revenue"), Provider("b", "net_profit")
    collect_candidates(request(), (a, b), max_calls=1)
    assert not b.calls


@pytest.mark.parametrize("asset", list(AssetClass))
def test_all_canonical_classes(asset):
    req = request(asset)
    assert req.required_metrics()
    assert collect_candidates(req, ()).missing_metrics == req.required_metrics()


@pytest.mark.parametrize("subtype,metric", [
    ("bank", "net_interest_income"), ("nbfc", "aum"),
    ("reit", "occupancy"), ("invit", "distribution_per_unit"),
])
def test_subtype(subtype, metric):
    assert metric in request(subtype=subtype).required_metrics()


def test_wrong_instrument_rejected():
    class Wrong(Provider):
        def collect(self, req, metrics):
            return (Candidate(request(AssetClass.FUND), "revenue", Decimal("1"),
                              "INR", "https://example.org/report.pdf", "page 1",
                              "consolidated"),)
    assert not collect_candidates(request(), (Wrong("wrong"),)).candidates


def test_invalid_budget():
    with pytest.raises(ValueError):
        collect_candidates(request(), (), max_calls=0)
