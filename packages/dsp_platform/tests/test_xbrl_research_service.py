from types import SimpleNamespace as NS

import pytest

from dsp_platform import xbrl_research_service as module


class NoStorage:

    def get(self, key):
        raise AssertionError("Unexpected storage access")


@pytest.fixture
def service(monkeypatch):

    # These tests isolate routing; supplemental extraction has its own tests.
    monkeypatch.setattr(module, "_supplemental_history", lambda *a, **k: {"test": "evidence"})
    return module.PublicXbrlResearchService(
        NoStorage()
    )


def test_supported_issuers(service):

    assert service.supported_issuers() == (
        "HDFCBANK",
        "INFY",
    )


@pytest.mark.parametrize(
    "ticker,exchange,year",
    [
        ("UNKNOWN", "NSE", 2026),
        ("INFY", "BSE", 2026),
        ("INFY", "UNKNOWN", 2026),
        ("INFY", "NSE", 2025),
        ("INFY", "NSE", 2027),
        ("INFY", "NSE", True),
        ("INFY", "NSE", "2026"),
        (None, "NSE", 2026),
        ("INFY", None, 2026),
        ("", "NSE", 2026),
    ],
)
def test_invalid_request_rejected(
    service, ticker, exchange, year
):

    with pytest.raises(module.PublicXbrlResearchError):

        service.analyze(
            ticker,
            exchange=exchange,
            fiscal_year=year,
        )


def test_nonfinancial_routing(service, monkeypatch):

    source = {"example": "financial evidence"}

    calls = []

    monkeypatch.setattr(
        service._evidence,
        "load_normalized_source",
        lambda ticker: source,
    )

    def build(data, *, ticker, fiscal_year):

        assert data is source
        assert ticker == "INFY"

        calls.append(fiscal_year)

        return fiscal_year

    monkeypatch.setattr(
        module,
        "build_xbrl_financial_statements",
        build,
    )

    class Engine:

        def analyze_financials(self, statements):

            assert statements == (2025, 2026)

            return NS(
                to_dict=lambda: {"test": "financial"}
            )

    monkeypatch.setattr(
        module,
        "FinancialEngine",
        Engine,
    )

    result = service.analyze(
        " infy ",
        exchange=" nse ",
        fiscal_year=2026,
    )

    assert result["supplemental_evidence"] == {"test": "evidence"}
    assert calls == [2025, 2026]
    assert result["ticker"] == "INFY"
    assert result["currency"] == "USD"
    assert result["accounting_basis"] == "IFRS"

    assert result["analysis_mode"] == (
        "canonical_financial_analysis"
    )

    assert result["analysis"] == {
        "test": "financial"
    }


def test_banking_routing(service, monkeypatch):

    source = {"example": "banking evidence"}

    monkeypatch.setattr(
        service._evidence,
        "load_normalized_source",
        lambda ticker: source,
    )

    def banking(data, *, ticker, fiscal_year):

        assert data is source
        assert ticker == "HDFCBANK"
        assert fiscal_year == 2026

        return {"test": "banking"}

    monkeypatch.setattr(
        module,
        "analyze_banking_history",
        banking,
    )

    result = service.analyze(
        "HDFCBANK",
        exchange="NSE",
        fiscal_year=2026,
    )

    assert result["supplemental_evidence"] == {"test": "evidence"}
    assert result["currency"] == "INR"
    assert result["accounting_basis"] == "US_GAAP"

    assert result["analysis_mode"] == (
        "banking_historical_analysis"
    )

    assert result["analysis"] == {
        "test": "banking"
    }


def test_valuation_authorization_remains_false(
    service, monkeypatch
):

    monkeypatch.setattr(
        service._evidence,
        "load_normalized_source",
        lambda ticker: {},
    )

    monkeypatch.setattr(
        module,
        "analyze_banking_history",
        lambda *a, **k: {},
    )

    result = service.analyze(
        "HDFCBANK",
        exchange="NSE",
        fiscal_year=2026,
    )

    for key in (
        "authorized_for_valuation",
        "authenticated_provider",
        "financial_evidence_verified",
        "taxonomy_validated",
    ):

        assert result[key] is False

    assert result["source_url"].startswith(
        "https://www.sec.gov/"
    )

    assert len(result["source_hash"]) == 64
    assert result["limitations"]


def test_storage_error_not_converted_into_success(
    service, monkeypatch
):

    def unavailable(ticker):

        raise OSError("Storage unavailable")

    monkeypatch.setattr(
        service._evidence,
        "load_normalized_source",
        unavailable,
    )

    with pytest.raises(OSError):

        service.analyze(
            "INFY",
            exchange="NSE",
            fiscal_year=2026,
        )
