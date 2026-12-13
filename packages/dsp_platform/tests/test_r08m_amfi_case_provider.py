from copy import deepcopy
from datetime import date
from decimal import Decimal
from dataclasses import replace
from unittest.mock import Mock
import pytest

from dsp_platform.research_retrieval.amfi_case_provider import (
    AmfiCaseProvider, select_amfi_candidate,
)
from dsp_platform.research_retrieval.amfi_nav import AMFI_URL
from dsp_platform.research_retrieval.multi_document_research import ResearchIdentity
from dsp_platform.research_retrieval.research_case import run_research_case

DAY = date(2025, 12, 1)
FUND = ResearchIdentity("122639", "AMFI", "INF879O01027", "INR", "fund", DAY, "instrument")
ETF = ResearchIdentity("NIFTYBEES", "NSE", "INF204KB14I2", "INR", "etf", DAY, "instrument")

def dataset():
    return {
        "source": "AMFI", "source_url": AMFI_URL,
        "authorized_for_valuation": False, "content_hash": "a" * 64,
        "retrieved_at": "2025-12-01T22:00:00+05:30", "conflicting_scheme_codes": [],
        "records": {
            "122639": {
                "scheme_code": "122639", "scheme_name": "Example Fund Direct Growth",
                "isin_growth_or_payout": FUND.isin, "isin_reinvestment": None,
                "currency": "INR", "nav_date": DAY.isoformat(), "nav": "123.4567",
            },
            "105036": {
                "scheme_code": "105036", "scheme_name": "Example Nifty ETF",
                "isin_growth_or_payout": ETF.isin, "isin_reinvestment": None,
                "currency": "INR", "nav_date": DAY.isoformat(), "nav": "250.12",
            },
        },
    }

def test_scheme_code_and_isin_exact():
    result = select_amfi_candidate(FUND, dataset())
    assert result.nav == Decimal("123.4567")
    assert result.identity_match == "scheme_code_and_isin"
    assert not result.identity_independently_verified
    assert not result.financial_metrics_verified
    assert not result.authorized_for_valuation
    assert not result.authorized_for_customer_display

def test_etf_isin_does_not_verify_exchange_ticker():
    result = select_amfi_candidate(ETF, dataset())
    assert result.scheme_code == "105036"
    assert result.identity_match == "isin_only"
    assert not result.identity_independently_verified

@pytest.mark.parametrize("field,value", [
    ("nav_date", "2025-11-28"), ("currency", "USD"),
    ("scheme_code", "999999"), ("nav", "NaN"),
    ("nav", "-1"), ("nav", "0"),
])
def test_invalid_or_mismatched_row(field, value):
    data = dataset()
    data["records"]["122639"][field] = value
    assert select_amfi_candidate(FUND, data) is None

def test_no_substitution_for_plan_or_reinvestment():
    data = dataset()
    data["records"]["122639"]["isin_reinvestment"] = FUND.isin
    data["records"]["122639"]["isin_growth_or_payout"] = ETF.isin
    assert select_amfi_candidate(FUND, data) is None

def test_duplicate_isin_rejected():
    data = dataset()
    data["records"]["999999"] = dict(data["records"]["122639"], scheme_code="999999")
    assert select_amfi_candidate(FUND, data) is None

def test_conflicting_scheme_rejected():
    data = dataset()
    data["conflicting_scheme_codes"] = ["122639"]
    assert select_amfi_candidate(FUND, data) is None

def test_provenance_required():
    data = dataset()
    data["source_url"] = "https://example.org/nav"
    with pytest.raises(ValueError):
        select_amfi_candidate(FUND, data)

def test_unsupported_context_does_not_fetch():
    service = Mock()
    assert AmfiCaseProvider(service).collect(replace(FUND, currency="USD")) is None
    service.acquire.assert_not_called()

def test_workflow_offline_and_online():
    service = Mock()
    service.acquire.return_value = dataset()
    provider = AmfiCaseProvider(service)
    offline = run_research_case(FUND, amfi_provider=provider)
    assert offline.amfi_status == "disabled"
    service.acquire.assert_not_called()
    online = run_research_case(FUND, amfi_provider=provider, allow_recovery=True)
    assert online.amfi_status == "nav_candidate"
    assert online.amfi_candidate.nav == Decimal("123.4567")
    assert not online.authorized_for_valuation
    assert any(r.metric == "nav" for r in online.recovery.research.recovery_requirements)
    service.acquire.assert_called_once()

def test_amfi_failure_isolated():
    service = Mock()
    service.acquire.side_effect = RuntimeError("provider unavailable")
    result = run_research_case(FUND, amfi_provider=AmfiCaseProvider(service), allow_recovery=True)
    assert result.amfi_status == "unavailable"
    assert result.amfi_candidate is None
    assert result.recovery.research.recovery_requirements
