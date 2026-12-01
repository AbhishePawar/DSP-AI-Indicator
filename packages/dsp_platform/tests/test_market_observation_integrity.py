from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest

from dsp_platform.composition.authenticated_valuation import (
    AuthenticatedValuationError,
    _market_observation_date,
)


def quote(observed, exchange="NSE"):
    return SimpleNamespace(
        exchange=exchange,
        provenance=SimpleNamespace(
            as_of=observed,
            retrieved_at=datetime.now(UTC),
        ),
    )


def test_market_observation_date_preserved():
    observed = datetime(
        2026, 12, 1, 9, 30, tzinfo=UTC
    )

    assert _market_observation_date(
        quote(observed)
    ) == date(2026, 12, 1)


@pytest.mark.parametrize(
    "exchange",
    ["NSE", "BSE", "NSE_EQ", "BSE_EQ"],
)
def test_indian_market_uses_exchange_local_date(exchange):
    observed = datetime(
        2026, 11, 30, 20, 30, tzinfo=UTC
    )

    assert _market_observation_date(
        quote(observed, exchange)
    ) == date(2026, 12, 1)


@pytest.mark.parametrize(
    "exchange",
    ["NYSE", "NASDAQ"],
)
def test_us_market_uses_exchange_local_date(exchange):
    observed = datetime(
        2026, 12, 1, 2, 30, tzinfo=UTC
    )

    assert _market_observation_date(
        quote(observed, exchange)
    ) == date(2026, 11, 30)


def test_missing_timestamp_not_fabricated():
    assert _market_observation_date(
        quote(None)
    ) is None


@pytest.mark.parametrize(
    "invalid",
    [
        datetime(2026, 12, 1, 9, 30),
        date(2026, 12, 1),
        "2026-12-01",
        1796112000,
    ],
)
def test_invalid_observation_timestamp_rejected(invalid):
    with pytest.raises(
        AuthenticatedValuationError,
        match="invalid market observation timestamp",
    ):
        _market_observation_date(
            quote(invalid)
        )


def test_unknown_exchange_preserves_supplied_date():
    observed = datetime(
        2026, 12, 1, 9, 30, tzinfo=UTC
    )

    assert _market_observation_date(
        quote(observed, "UNKNOWN")
    ) == date(2026, 12, 1)
