from copy import deepcopy

import pytest

from dsp_platform.research_retrieval import (
    xbrl_banking_analysis as banking,
)


def metric(value, kind="money"):

    return {
        "status": "candidate",
        "currency": None if kind == "shares" else "INR",
        "unit_kind": kind,
        "value": str(value),
        "evidence": [{"decimals": "INF"}],
    }


def statement(year):

    current = year == 2026

    return {
        "ticker": "HDFCBANK",
        "isin": "INE040A01034",
        "issuer_cik": "0001144967",
        "currency": "INR",
        "accounting_basis": "US_GAAP",
        "business_type": "bank",
        "fiscal_year": year,
        "period_end": f"{year}-03-31",
        "source_url": "https://www.sec.gov/example",
        "source_hash": "a" * 64,
        "metrics": {
            "total_assets": metric(1200 if current else 1000),
            "total_liabilities": metric(960 if current else 800),
            "total_equity": metric(240 if current else 200),
            "parent_equity": metric(220 if current else 180),
            "parent_income": metric(22 if current else 20),
            "net_income": metric(24 if current else 22),
            "interest_income": metric(100 if current else 90),
            "interest_expense": metric(60 if current else 55),
            "net_interest_income": metric(40 if current else 35),
            "deposits": metric(850 if current else 750),
            "outstanding_shares": metric(10, "shares"),
            "goodwill": metric(30),
        },
    }


@pytest.fixture
def periods(monkeypatch):

    data = {
        2025: statement(2025),
        2026: statement(2026),
    }

    def extract(source, *, ticker, fiscal_year):

        return deepcopy(data[fiscal_year])

    monkeypatch.setattr(
        banking,
        "extract_annual_statements",
        extract,
    )

    return data


def analyze():

    return banking.analyze_banking_history(
        {},
        ticker="HDFCBANK",
        fiscal_year=2026,
    )


def test_parent_roe(periods):

    assert analyze()["metrics"]["parent_roe"] == pytest.approx(
        22 / 200
    )


def test_consolidated_roa(periods):

    assert analyze()["metrics"]["consolidated_roa"] == pytest.approx(
        24 / 1100
    )


def test_nii_growth(periods):

    assert analyze()["metrics"]["net_interest_income_growth"] == (
        pytest.approx(5 / 35)
    )


def test_parent_profit_growth(periods):

    assert analyze()["metrics"]["parent_income_growth"] == (
        pytest.approx(2 / 20)
    )


def test_deposit_growth(periods):

    assert analyze()["metrics"]["deposit_growth"] == (
        pytest.approx(100 / 750)
    )


def test_historical_book_value(periods):

    assert analyze()["metrics"]["reported_book_value_per_share"] == 22


def test_goodwill_concentration(periods):

    assert analyze()["metrics"]["goodwill_to_assets"] == (
        pytest.approx(30 / 1200)
    )


def test_missing_share_count(periods):

    del periods[2026]["metrics"]["outstanding_shares"]

    assert analyze()["metrics"]["reported_book_value_per_share"] is None


def test_zero_share_count(periods):

    periods[2026]["metrics"]["outstanding_shares"] = metric(
        0, "shares"
    )

    assert analyze()["metrics"]["reported_book_value_per_share"] is None


def test_missing_parent_equity(periods):

    del periods[2025]["metrics"]["parent_equity"]

    assert analyze()["metrics"]["parent_roe"] is None


def test_negative_parent_equity(periods):

    periods[2025]["metrics"]["parent_equity"] = metric(-180)

    assert analyze()["metrics"]["parent_roe"] is None


def test_non_banking_issuer(periods):

    periods[2026]["business_type"] = "non_financial"

    with pytest.raises(banking.BankingEvidenceError):

        analyze()


def test_accounting_failure(periods):

    periods[2026]["metrics"]["total_assets"] = metric(1300)

    with pytest.raises(banking.BankingEvidenceError):

        analyze()


def test_incompatible_accounting_basis(periods):

    periods[2025]["accounting_basis"] = "IFRS"

    with pytest.raises(banking.BankingEvidenceError):

        analyze()


def test_incompatible_issuer(periods):

    periods[2025]["issuer_cik"] = "0001067491"

    with pytest.raises(banking.BankingEvidenceError):

        analyze()


def test_no_unsupported_valuation(periods):

    result = analyze()

    assert result["authorized_for_valuation"] is False
    assert result["financial_evidence_verified"] is False
    assert result["authenticated_provider"] is False

    assert "intrinsic_value" in result["unavailable_metrics"]
    assert "net_interest_margin" in result["unavailable_metrics"]
    assert "current_market_price" in result["unavailable_metrics"]


def test_zero_profit_is_not_missing(periods):

    periods[2026]["metrics"]["parent_income"] = metric(0)

    assert analyze()["metrics"]["parent_roe"] == 0
    assert analyze()["metrics"]["parent_income_growth"] == -1
