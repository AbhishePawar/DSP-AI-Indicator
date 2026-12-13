from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest

from dsp_platform.research_retrieval import research_case as case
from dsp_platform.research_retrieval.multi_document_research import ResearchIdentity
from dsp_platform.research_retrieval.financial_document_pipeline import DocumentPipelineResult
from dsp_platform.research_retrieval.financial_metric_extraction import MetricObservation
from dsp_platform.research_retrieval.unified_research_recovery import RecoveryProvider, ProviderOutput

END = date(2026, 3, 31)
START = date(2025, 4, 1)
ISIN = "INE021A01026"
IDENTITY = ResearchIdentity("ASIANPAINT", "NSE", ISIN, "INR", "equity", END, "consolidated")
HASH = "a" * 64
DOC = "b" * 64
ROWS = (("total_assets", "vendor_total_assets", "BAL", 100),
        ("profit_before_tax", "vendor_profit_before_tax", "INC", 20),
        ("operating_cash_flow", "vendor_operating_cash_flow", "CAS", 30))

@pytest.fixture
def vendor(monkeypatch):
    calls = []
    class Client:
        def stock(self, symbol, *, isin):
            calls.append((symbol, isin))
            return SimpleNamespace(symbol=symbol, payload={
                "companyProfile": {"exchangeCodeNse": symbol, "isInId": isin}})
    snapshot = {"symbol": IDENTITY.symbol, "provider_identity_matched": True,
                "response_sha256": HASH, "financial_metrics_verified": False,
                "authorized_for_valuation": False, "authorized_for_customer_display": False,
                "periods": [{"period_end": str(END), "provider_period_type": "Annual",
                             "duration_months_by_statement": {"INC": "12", "CAS": "12"},
                             "mapped_candidates": {key: {"decimal": str(value), "statement": statement,
                                                         "source_hash": HASH}
                                                   for _, key, statement, value in ROWS}}]}
    monkeypatch.setattr(case, "normalize_stock_snapshot", lambda raw: snapshot)
    return Client(), calls, snapshot

def documents():
    observations = tuple(MetricObservation(
        IDENTITY.symbol, IDENTITY.exchange, ISIN, metric, END, "consolidated",
        Decimal(value), Decimal(value) * 10000000, "INR crore", "INR",
        "https://example.org/annual.pdf", 1, DOC, "c" * 64, metric, 0,
    ) for metric, _, _, value in ROWS)
    return (DocumentPipelineResult(DOC, observations, (), (), (), (), (1,)),)

def test_no_network_by_default(vendor):
    client, calls, _ = vendor
    result = case.run_research_case(IDENTITY, period_start=START, indianapi_client=client)
    assert result.vendor_status == "disabled"
    assert not calls
    assert result.discovery is None

def test_integrated_recovery_and_comparison(vendor):
    client, calls, _ = vendor
    provider = RecoveryProvider("reviewed_documents", ("issuer_annual_report",),
                                lambda identity, requirements: ProviderOutput(documents=documents()))
    result = case.run_research_case(IDENTITY, period_start=START, providers=(provider,),
                                    indianapi_client=client, allow_recovery=True,
                                    vendor_access_authorized=True)
    assert len(calls) == 1
    assert result.vendor_numeric_candidates == 3
    assert result.vendor_comparison["scale_hypothesis"] == "10000000"
    assert result.recovery.attempts[0].status == "coverage_improved"
    assert result.recovery.research.recovery_requirements
    assert not result.authorized_for_valuation
    assert not result.authorized_for_customer_display

def test_vendor_candidates_do_not_close_evidence_gaps(vendor):
    client, _, _ = vendor
    result = case.run_research_case(IDENTITY, period_start=START, indianapi_client=client,
                                    allow_recovery=True, vendor_access_authorized=True)
    assert result.vendor_status == "annual_candidates"
    assert "total_assets" in {r.metric for r in result.recovery.research.recovery_requirements}
    assert result.vendor_comparison["scale_hypothesis"] is None

def test_vendor_failure_does_not_block_documents(vendor, monkeypatch):
    client, _, _ = vendor
    def fail(*args, **kwargs):
        raise RuntimeError("private diagnostic")
    monkeypatch.setattr(client, "stock", fail)
    provider = RecoveryProvider("reviewed_documents", ("issuer_annual_report",),
                                lambda identity, requirements: ProviderOutput(documents=documents()))
    result = case.run_research_case(IDENTITY, period_start=START, indianapi_client=client,
                                    providers=(provider,), allow_recovery=True, vendor_access_authorized=True)
    assert result.vendor_status == "unavailable"
    assert result.recovery.attempts[0].status == "coverage_improved"
    assert "private diagnostic" not in repr(result)

def test_no_vendor_for_wrong_period(vendor):
    client, calls, _ = vendor
    result = case.run_research_case(IDENTITY, indianapi_client=client,
                                    allow_recovery=True, vendor_access_authorized=True)
    assert result.vendor_status == "unsupported_context"
    assert not calls

def test_discovery_only_for_remaining_gaps(vendor, monkeypatch):
    client, _, _ = vendor
    captured = []
    def discover(research, **kwargs):
        captured.extend(r.metric for r in research.recovery_requirements)
        assert kwargs["allow_discovery"] is True
        return "discovery-candidate"
    monkeypatch.setattr(case, "discover_missing_financial_sources", discover)
    result = case.run_research_case(IDENTITY, initial_documents=documents(),
                                    period_start=START, indianapi_client=client,
                                    allow_recovery=True, allow_discovery=True,
                                    vendor_access_authorized=True)
    assert "total_assets" not in captured
    assert "revenue" in captured
    assert result.discovery == "discovery-candidate"
