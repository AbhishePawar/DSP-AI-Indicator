"""R07B: raw HTTP provider identity and currency must not be invented."""
from copy import deepcopy
import pytest
from contracts.domain.instrument import Instrument
from contracts.enums import AssetClass
from data_engine.exceptions import InvalidProviderDataError
from data_engine.financial_statement.adapters import ConfiguredHttpStatementAdapter
from data_engine.financial_statement.service import StatementQuery


def instrument():
    return Instrument(symbol="INFY", exchange="NSE", currency="INR", asset_class=AssetClass.EQUITY)


def payload():
    return {
        "identity": {"symbol":"INFY", "exchange":"NSE", "currency":"INR"},
        "reporting_currency":"USD",
        "periods":[{"period_type":"annual", "fiscal_year":2025,
                    "period_end":"2025-03-31", "reporting_currency":"USD",
                    "statement_basis":"consolidated", "unit_scale":"actual",
                    "income_statement":{"revenue":100}}],
    }


def adapter(monkeypatch, data):
    monkeypatch.setattr(ConfiguredHttpStatementAdapter, "_request", lambda self, path: deepcopy(data))
    return ConfiguredHttpStatementAdapter(base_url="https://example.invalid", api_key="synthetic-test")


def test_explicit_reporting_currency_not_trading_currency(monkeypatch):
    result=adapter(monkeypatch,payload()).get_statements(StatementQuery(instrument()))
    assert result.identity.exchange=="NSE"
    assert result.reporting_currency=="USD"
    assert result.periods[0].reporting_currency=="USD"


@pytest.mark.parametrize("field", ["symbol", "exchange"])
def test_missing_provider_identity_rejected(monkeypatch,field):
    data=payload(); del data["identity"][field]
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))


@pytest.mark.parametrize("field,value", [("symbol","TCS"),("exchange","BSE")])
def test_wrong_provider_identity_rejected(monkeypatch,field,value):
    data=payload(); data["identity"][field]=value
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))


def test_conflicting_top_and_nested_identity(monkeypatch):
    data=payload(); data["symbol"]="TCS"
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))


def test_missing_period_currency(monkeypatch):
    data=payload(); del data["periods"][0]["reporting_currency"]
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))


def test_conflicting_reporting_currency(monkeypatch):
    data=payload(); data["reporting_currency"]="INR"
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))


def test_invalid_currency(monkeypatch):
    data=payload(); data["periods"][0]["reporting_currency"]="123"
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))


def test_resolution_does_not_manufacture_identity(monkeypatch):
    with pytest.raises(InvalidProviderDataError):
        adapter(monkeypatch,{}).resolve_company(instrument())


def test_explicit_top_level_identity(monkeypatch):
    data=payload(); del data["identity"]; data.update(symbol="INFY",exchange="NSE")
    result=adapter(monkeypatch,data).get_statements(StatementQuery(instrument()))
    assert result.identity.symbol=="INFY"
    assert result.reporting_currency=="USD"
