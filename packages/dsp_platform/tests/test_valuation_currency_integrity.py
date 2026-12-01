from types import SimpleNamespace

import pytest

from dsp_platform.composition import authenticated_valuation as module


def periods(*currencies):
    return tuple(
        SimpleNamespace(reporting_currency=value)
        for value in currencies
    )


@pytest.mark.parametrize(
    "currency",
    [None, "", " ", 123],
)
def test_missing_or_invalid_statement_currency(currency):
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="statement currency missing",
    ):
        module._validate_currency_set(
            periods("INR", currency),
            "INR",
        )


@pytest.mark.parametrize(
    "currency",
    ["IN", "INRR", "123", "I1R", "₹₹₹"],
)
def test_invalid_statement_currency_code(currency):
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="invalid statement currency",
    ):
        module._validate_currency_set(
            periods(currency),
            "INR",
        )


@pytest.mark.parametrize(
    "currency",
    [None, "", " ", 123],
)
def test_missing_quote_currency(currency):
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="quote currency missing",
    ):
        module._validate_currency_set(
            periods("INR"),
            currency,
        )


@pytest.mark.parametrize(
    "currency",
    ["IN", "INRR", "123", "I1R"],
)
def test_invalid_quote_currency(currency):
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="invalid quote currency",
    ):
        module._validate_currency_set(
            periods("INR"),
            currency,
        )


def test_mixed_reporting_currencies_rejected():
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="mixed statement currencies",
    ):
        module._validate_currency_set(
            periods("INR", "USD"),
            "INR",
        )


def test_reporting_and_trading_currency_mismatch():
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="quote/statement currency mismatch",
    ):
        module._validate_currency_set(
            periods("USD", "USD"),
            "INR",
        )


def test_no_financial_periods_rejected():
    with pytest.raises(
        module.AuthenticatedValuationError,
        match="statement periods missing",
    ):
        module._validate_currency_set((), "INR")


def test_consistent_inr_currency_accepted():
    assert module._validate_currency_set(
        periods("INR", " inr ", "Inr"),
        "INR",
    ) == "INR"


def test_consistent_usd_currency_accepted():
    assert module._validate_currency_set(
        periods("USD", "USD"),
        "USD",
    ) == "USD"


@pytest.mark.parametrize(
    "primary,fallback,expected",
    [
        (0.0, 100.0, 0.0),
        (-10.0, 100.0, -10.0),
        (25.0, 100.0, 25.0),
        (None, 100.0, 100.0),
        (None, 0.0, 0.0),
        (None, None, None),
    ],
)
def test_missing_only_numeric_fallback(
    primary, fallback, expected
):
    assert module._first_available_number(
        primary,
        fallback,
    ) == expected
