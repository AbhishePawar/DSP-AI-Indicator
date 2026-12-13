from dataclasses import replace
from datetime import date
from decimal import Decimal

import pytest
from contracts.enums import AssetClass
from dsp_platform.research_retrieval.ai_research_orchestrator import ResearchRequest
from dsp_platform.research_retrieval.financial_reconciliation import (
    MetricRequirement, ContextualEvidence, reconcile,
)
from dsp_platform.research_retrieval.models import (
    ResearchEvidenceRecord, ProvenanceRecord, EvidenceStatus,
    EvidenceFreshness, SourceTier,
)

REQ = ResearchRequest("SYNTHETIC", "NSE", "INR", AssetClass.EQUITY,
                      date(2026, 3, 31))
START = date(2025, 4, 1)
REV = MetricRequirement("revenue", "INR crore", "FY2026", START, "consolidated")
PAT = replace(REV, metric="net_profit")


def evidence(metric="revenue", value=1200, name="a"):
    url = f"https://example.org/{name}.pdf"
    p = ProvenanceRecord(source=name, source_tier=SourceTier.PRIMARY,
                         provider="deterministic", retrieved_at="2026-12-11",
                         canonical_url=url, original_url=url,
                         published_at="2026-05-01", effective_period="FY2026",
                         content_hash="a"*64)
    r = ResearchEvidenceRecord(name, REQ.symbol, "financial fact",
                               EvidenceStatus.VERIFIED, p,
                               EvidenceFreshness.CURRENT, metric,
                               value, "INR crore", "source financial fact")
    return ContextualEvidence(REQ, START, "consolidated", r)


def test_complementary_sources():
    out = reconcile(REQ, (REV, PAT), (evidence(), evidence("net_profit", 200, "b")))
    assert [x.value for x in out.metrics] == [Decimal("1200"), Decimal("200")]
    assert not out.missing_metrics
    assert not out.conflicting_metrics
    assert not out.authorized_for_valuation


def test_missing_metrics():
    out = reconcile(REQ, (REV, PAT), (evidence(),))
    assert out.missing_metrics == ("net_profit",)
    assert out.metrics[1].value is None


def test_conflicting_values_never_averaged():
    out = reconcile(REQ, (REV,), (evidence(), evidence(value=1300, name="b")))
    assert out.conflicting_metrics == ("revenue",)
    assert out.metrics[0].value is None
    assert out.metrics[0].evidence_ids == ("a", "b")


def test_agreement_preserves_provenance():
    out = reconcile(REQ, (REV,), (evidence(), evidence(name="b")))
    assert out.metrics[0].value == Decimal("1200")
    assert len(out.metrics[0].source_urls) == 2


@pytest.mark.parametrize("changes", [
    {"request": replace(REQ, symbol="OTHER")},
    {"request": replace(REQ, exchange="BSE")},
    {"request": replace(REQ, currency="USD")},
    {"request": replace(REQ, period_end=date(2025, 3, 31))},
    {"period_start": date(2026, 1, 1)},
    {"accounting_basis": "standalone"},
])
def test_context_separation(changes):
    out = reconcile(REQ, (REV,), (replace(evidence(), **changes),))
    assert out.missing_metrics == ("revenue",)


@pytest.mark.parametrize("changes", [
    {"status": EvidenceStatus.UNVERIFIED},
    {"freshness": EvidenceFreshness.STALE},
    {"units": "INR million"},
    {"ticker": "OTHER"},
    {"metric_value": float("nan")},
    {"raw_excerpt": ""},
])
def test_existing_eligibility(changes):
    item = evidence()
    item = replace(item, record=replace(item.record, **changes))
    assert reconcile(REQ, (REV,), (item,)).missing_metrics == ("revenue",)


@pytest.mark.parametrize("changes", [
    {"source_tier": SourceTier.SECONDARY},
    {"published_at": None},
    {"content_hash": None},
    {"effective_period": "FY2025"},
])
def test_provenance_requirements(changes):
    item = evidence()
    item = replace(item, record=replace(item.record,
                   provenance=replace(item.record.provenance, **changes)))
    assert reconcile(REQ, (REV,), (item,)).missing_metrics == ("revenue",)


def test_existing_conflict_blocks_metric():
    item = evidence()
    conflict = evidence(name="b")
    conflict = replace(conflict, record=replace(conflict.record, conflicts_with=("a",)))
    assert reconcile(REQ, (REV,), (item, conflict)).conflicting_metrics == ("revenue",)


def test_duplicate_requirements_rejected():
    with pytest.raises(ValueError):
        reconcile(REQ, (REV, REV), ())


def test_zero_is_not_missing():
    out = reconcile(REQ, (REV,), (evidence(value=0),))
    assert out.metrics[0].value == Decimal("0")
