from copy import deepcopy

import pytest
from financial import FinancialEngine
from dsp_platform.research_retrieval import xbrl_statement_adapter as module


def candidate(value):
    return dict(status="candidate", value=str(value), currency="USD",
                unit_kind="money", period_end="2026-03-31",
                issuer_cik="0001067491", authorized_for_valuation=False,
                financial_evidence_verified=False)


@pytest.fixture
def statement(monkeypatch):
    report = dict(ticker="INFY", issuer_cik="0001067491",
                  business_type="non_financial", currency="USD",
                  period_end="2026-03-31", source_url="https://example.invalid/filing",
                  metrics={"operating_cash_flow": candidate(4039000000)},
                  supplemental_metrics={"capital_expenditure": candidate(306000000),
                                        "dividends_paid": candidate(2133000000)})
    monkeypatch.setattr(module, "extract_annual_statements", lambda *a, **k: report)
    monkeypatch.setattr(module, "validate_statement", lambda report: {"status": "pass"})
    return report


def build():
    return module.build_xbrl_financial_statements({}, ticker="INFY", fiscal_year=2026)


def test_engine_integration(statement):
    cf = build().cash_flow
    assert cf.capex == 306000000
    assert cf.dividends_paid == 2133000000
    assert cf.free_cash_flow is None
    result = FinancialEngine().analyze_cash_flow(cf).free_cash_flow
    assert result.free_cash_flow == 3733000000
    assert result.fcf_source == "computed_ocf_minus_abs_capex"


@pytest.mark.parametrize("status", ["missing", "conflict", "review_required"])
def test_missing_capex(statement, status):
    statement["supplemental_metrics"]["capital_expenditure"]["status"] = status
    cf = build().cash_flow
    assert cf.capex is None
    assert FinancialEngine().analyze_cash_flow(cf).free_cash_flow.free_cash_flow is None


@pytest.mark.parametrize("key,value", [("currency", "INR"), ("unit_kind", "shares"),
    ("period_end", "2025-03-31"), ("issuer_cik", "0000000001"),
    ("authorized_for_valuation", True), ("financial_evidence_verified", True),
    ("value", "-1"), ("value", "NaN"), ("value", "Infinity"), ("value", "invalid")])
def test_invalid_evidence(statement, key, value):
    statement["supplemental_metrics"]["capital_expenditure"][key] = value
    with pytest.raises(module.XbrlStatementError):
        build()


def test_zero_capex(statement):
    statement["supplemental_metrics"]["capital_expenditure"]["value"] = "0"
    cf = build().cash_flow
    assert cf.capex == 0
    assert FinancialEngine().analyze_cash_flow(cf).free_cash_flow.free_cash_flow == 4039000000


def test_bank_rejected(statement):
    statement["business_type"] = "bank"
    with pytest.raises(module.XbrlStatementError):
        build()


def test_evidence_immutable(statement):
    before = deepcopy(statement)
    build()
    assert statement == before
