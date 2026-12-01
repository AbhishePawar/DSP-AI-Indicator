import json

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from contracts.domain.instrument import (
    Instrument,
    AssetClass,
)

from data_engine.exceptions import (
    ProviderRequestError,
    InvalidProviderDataError,
)

from data_engine.market_quote.adapters import (
    ConfiguredHttpQuoteAdapter,
)


class FakeResponse:

    status = 200

    def __init__(self, payload):
        self.payload = payload

    def read(self, *args):
        return json.dumps(self.payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


@pytest.fixture
def instrument():

    return Instrument(
        symbol="INFY",
        exchange="NSE",
        currency="INR",
        asset_class=AssetClass.EQUITY,
    )


@pytest.fixture
def adapter():

    return ConfiguredHttpQuoteAdapter(
        base_url="https://example.invalid/quote",
        api_key="test-only",
    )


@pytest.fixture
def payload():

    return {
        "symbol": "INFY",
        "exchange": "NSE",
        "currency": "INR",
        "current_price": "1500.25",
        "as_of": datetime.now(UTC).isoformat(),
    }


def mock_http(monkeypatch, payload):

    monkeypatch.setattr(
        "urllib.request.urlopen",
        lambda *args, **kwargs: FakeResponse(payload),
    )


def test_valid_quote(
    monkeypatch, adapter, instrument, payload
):

    mock_http(monkeypatch, payload)

    result = adapter.get_quote(instrument)

    assert result.symbol == "INFY"
    assert result.exchange == "NSE"
    assert result.currency == "INR"

    assert result.current_price.value == Decimal("1500.25")

    assert result.provenance.as_of == (
        datetime.fromisoformat(payload["as_of"])
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("symbol", "TCS"),
        ("symbol", ""),
        ("symbol", 123),
        ("exchange", "BSE"),
        ("exchange", ""),
        ("currency", "USD"),
        ("currency", ""),
    ],
)
def test_invalid_identity(
    monkeypatch, adapter, instrument, payload, field, value
):

    payload[field] = value

    mock_http(monkeypatch, payload)

    with pytest.raises(ProviderRequestError):

        adapter.get_quote(instrument)


@pytest.mark.parametrize(
    "field",
    [
        "symbol",
        "exchange",
        "currency",
        "as_of",
    ],
)
def test_missing_required_field(
    monkeypatch, adapter, instrument, payload, field
):

    del payload[field]

    mock_http(monkeypatch, payload)

    with pytest.raises(ProviderRequestError):

        adapter.get_quote(instrument)


@pytest.mark.parametrize(
    "timestamp",
    [
        None,
        "",
        "invalid",
        "2026-12-01",
        "2026-12-01T10:30:00",
        1796112000,
        True,
    ],
)
def test_invalid_timestamp(
    monkeypatch, adapter, instrument, payload, timestamp
):

    payload["as_of"] = timestamp

    mock_http(monkeypatch, payload)

    with pytest.raises(ProviderRequestError):

        adapter.get_quote(instrument)


def test_nested_fields(
    monkeypatch, adapter, instrument, payload
):

    timestamp = payload.pop("as_of")

    nested = {
        "fields": payload,
        "provenance": {"as_of": timestamp},
    }

    mock_http(monkeypatch, nested)

    result = adapter.get_quote(instrument)

    assert result.symbol == "INFY"

    assert result.provenance.as_of == (
        datetime.fromisoformat(timestamp)
    )


@pytest.mark.parametrize(
    "field,value",
    [
        ("symbol", "TCS"),
        ("exchange", "BSE"),
        ("currency", "USD"),
    ],
)
def test_conflicting_nested_identity(
    monkeypatch, adapter, instrument, payload, field, value
):

    nested = {
        **payload,
        "fields": {
            **payload,
            field: value,
        },
    }

    mock_http(monkeypatch, nested)

    with pytest.raises(ProviderRequestError):

        adapter.get_quote(instrument)


def test_conflicting_timestamps(
    monkeypatch, adapter, instrument, payload
):

    payload["provenance"] = {
        "as_of": (
            datetime.now(UTC) - timedelta(days=1)
        ).isoformat(),
    }

    mock_http(monkeypatch, payload)

    with pytest.raises(ProviderRequestError):

        adapter.get_quote(instrument)


def test_equivalent_timezone_offsets(
    monkeypatch, adapter, instrument, payload
):

    from datetime import timezone

    observed = datetime.now(UTC)

    payload["as_of"] = observed.isoformat()

    payload["provenance"] = {
        "as_of": observed.astimezone(
            timezone(timedelta(hours=5, minutes=30))
        ).isoformat(),
    }

    mock_http(monkeypatch, payload)

    result = adapter.get_quote(instrument)

    assert result.provenance.as_of == observed


def test_missing_optional_fields_not_fabricated(
    monkeypatch, adapter, instrument, payload
):

    mock_http(monkeypatch, payload)

    result = adapter.get_quote(instrument)

    assert result.market_cap.available is False
    assert result.shares_outstanding.available is False
    assert result.previous_close.available is False


def test_unavailable_quote(
    monkeypatch, adapter, instrument
):

    mock_http(monkeypatch, {"unavailable": True})

    assert adapter.get_quote(instrument) is None


def test_future_timestamp_rejected(
    monkeypatch, adapter, instrument, payload
):

    payload["as_of"] = (
        datetime.now(UTC) + timedelta(days=1)
    ).isoformat()

    mock_http(monkeypatch, payload)

    with pytest.raises(
        (ProviderRequestError, InvalidProviderDataError)
    ):

        adapter.get_quote(instrument)
