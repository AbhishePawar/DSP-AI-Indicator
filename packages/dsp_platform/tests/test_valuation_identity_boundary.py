from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from dsp_platform.composition import authenticated_valuation as module


def statement(
    symbol="INFY",
    exchange="NSE",
    currency="INR",
    reporting_currency="INR",
):
    return SimpleNamespace(
        identity=SimpleNamespace(
            symbol=symbol,
            exchange=exchange,
            currency=currency,
        ),
        reporting_currency=reporting_currency,
    )


def quote(
    symbol="INFY",
    exchange="NSE",
    currency="INR",
):
    return SimpleNamespace(
        symbol=symbol,
        exchange=exchange,
        currency=currency,
    )


@pytest.mark.parametrize(
    "exchange",
    ["BSE", "NASDAQ", None, ""],
)
def test_statement_exchange_mismatch_stops_quote_request(
    monkeypatch, exchange
):
    fetch_statements = Mock(
        return_value=statement(exchange=exchange)
    )

    fetch_quote = Mock()

    monkeypatch.setattr(
        module, "_fetch_statements", fetch_statements
    )

    monkeypatch.setattr(
        module, "_fetch_quote", fetch_quote
    )

    with pytest.raises(
        module.AuthenticatedValuationError,
        match="statement exchange identity mismatch",
    ):
        module.load_authenticated_valuation_bundle(
            "INFY", exchange="NSE"
        )

    fetch_quote.assert_not_called()


def test_statement_symbol_mismatch_stops_quote_request(
    monkeypatch,
):
    monkeypatch.setattr(
        module,
        "_fetch_statements",
        Mock(return_value=statement(symbol="TCS")),
    )

    fetch_quote = Mock()

    monkeypatch.setattr(
        module, "_fetch_quote", fetch_quote
    )

    with pytest.raises(
        module.AuthenticatedValuationError,
        match="statement symbol identity mismatch",
    ):
        module.load_authenticated_valuation_bundle(
            "INFY", exchange="NSE"
        )

    fetch_quote.assert_not_called()


@pytest.mark.parametrize(
    "exchange",
    ["BSE", "NYSE", None, ""],
)
def test_quote_exchange_mismatch_rejected(
    monkeypatch, exchange
):
    monkeypatch.setattr(
        module,
        "_fetch_statements",
        Mock(return_value=statement()),
    )

    monkeypatch.setattr(
        module,
        "_fetch_quote",
        Mock(return_value=quote(exchange=exchange)),
    )

    with pytest.raises(
        module.AuthenticatedValuationError,
        match="quote exchange identity mismatch",
    ):
        module.load_authenticated_valuation_bundle(
            "INFY", exchange="NSE"
        )


@pytest.mark.parametrize(
    "currency",
    ["USD", "EUR", None, ""],
)
def test_indian_quote_currency_mismatch_rejected(
    monkeypatch, currency
):
    monkeypatch.setattr(
        module,
        "_fetch_statements",
        Mock(return_value=statement()),
    )

    monkeypatch.setattr(
        module,
        "_fetch_quote",
        Mock(return_value=quote(currency=currency)),
    )

    with pytest.raises(
        module.AuthenticatedValuationError,
        match="Indian market quote currency must be INR",
    ):
        module.load_authenticated_valuation_bundle(
            "INFY", exchange="NSE"
        )


def test_reporting_currency_does_not_override_nse_quote_currency(
    monkeypatch,
):
    monkeypatch.setattr(
        module,
        "_fetch_statements",
        Mock(return_value=statement(
            currency="USD",
            reporting_currency="USD",
        )),
    )

    class StopAfterQuoteRequest(Exception):
        pass

    fetch_quote = Mock(
        side_effect=StopAfterQuoteRequest
    )

    monkeypatch.setattr(
        module, "_fetch_quote", fetch_quote
    )

    with pytest.raises(StopAfterQuoteRequest):
        module.load_authenticated_valuation_bundle(
            "INFY",
            exchange="NSE",
        )

    assert fetch_quote.call_args.kwargs["currency"] == "INR"


def test_cross_source_exchange_mismatch_without_requested_venue(
    monkeypatch,
):
    monkeypatch.setattr(
        module,
        "_fetch_statements",
        Mock(return_value=statement(exchange="NSE")),
    )

    monkeypatch.setattr(
        module,
        "_fetch_quote",
        Mock(return_value=quote(exchange="BSE")),
    )

    with pytest.raises(
        module.AuthenticatedValuationError,
        match="statement/quote exchange identity mismatch",
    ):
        module.load_authenticated_valuation_bundle("INFY")


@pytest.mark.parametrize(
    "requested,returned",
    [
        ("NSE", "NSE_EQ"),
        ("BSE_EQ", "BSE"),
        (" nse ", "NSE"),
        ("NASDAQ", "NASDAQ"),
    ],
)
def test_equivalent_exchange_identifiers(requested, returned):
    module._assert_valuation_exchange(
        requested,
        returned,
        connector="test",
    )
