import json
from datetime import UTC, datetime
from decimal import Decimal
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient

from contracts.domain.instrument import Instrument
from contracts.enums import AssetClass
from data_engine.market_quote import gateway_app

from data_engine.market_quote.adapters import (
    ConfiguredHttpQuoteAdapter,
    build_quote_from_mapping,
)

from data_engine.market_quote.models import (
    MarketQuoteProvenance,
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
def setup_gateway(monkeypatch):
    monkeypatch.setenv(
        "DSP_UPSTOX_ENABLED", "false"
    )

    monkeypatch.setenv(
        "DSP_MARKET_GATEWAY_API_KEY",
        "gateway-test-only",
    )

    forbidden_upstox = Mock(
        side_effect=AssertionError(
            "Upstox must remain disabled"
        )
    )

    monkeypatch.setattr(
        gateway_app,
        "_upstox",
        forbidden_upstox,
    )

    now = datetime.now(UTC)

    quote = build_quote_from_mapping(
        symbol="INFY",
        payload={
            "symbol": "INFY",
            "exchange": "NSE",
            "currency": "INR",
            "current_price": "1500.25",
        },
        provenance=MarketQuoteProvenance(
            provider_id="test_gateway",
            provider_name="Test Gateway",
            source_type="licensed_vendor",
            retrieved_at=now,
            as_of=now,
            auth_mode="api_key",
        ),
    )

    fallback = Mock()
    fallback.get_quote.return_value = quote

    monkeypatch.setattr(
        gateway_app,
        "_fallback",
        lambda: fallback,
    )

    return (
        TestClient(gateway_app.app),
        quote,
        fallback,
        forbidden_upstox,
    )


def test_gateway_rejects_unauthenticated_request(
    setup_gateway,
):
    client, _, fallback, upstox = setup_gateway

    response = client.get(
        "/quote",
        params={"symbol": "INFY"},
    )

    assert response.status_code == 401
    fallback.get_quote.assert_not_called()
    upstox.assert_not_called()


def test_gateway_rejects_invalid_key(
    setup_gateway,
):
    client, _, fallback, upstox = setup_gateway

    response = client.get(
        "/quote",
        params={"symbol": "INFY"},
        headers={"Authorization": "Bearer invalid"},
    )

    assert response.status_code == 401
    fallback.get_quote.assert_not_called()
    upstox.assert_not_called()


def test_gateway_adapter_roundtrip(
    setup_gateway,
    monkeypatch,
):
    client, original, fallback, upstox = setup_gateway

    response = client.get(
        "/quote",
        params={
            "symbol": "INFY",
            "exchange": "NSE",
            "currency": "INR",
        },
        headers={
            "Authorization": "Bearer gateway-test-only"
        },
    )

    assert response.status_code == 200

    payload = response.json()

    assert payload["gateway"]["selected_source"] == (
        "approved_http_fallback"
    )

    assert payload["gateway"]["fallback_reason"] == (
        "upstox_disabled"
    )

    monkeypatch.setattr(
        "urllib.request.urlopen",
        lambda *args, **kwargs: FakeResponse(payload),
    )

    adapter = ConfiguredHttpQuoteAdapter(
        base_url="https://example.invalid/quote",
        api_key="test-only",
    )

    instrument = Instrument(
        symbol="INFY",
        exchange="NSE",
        currency="INR",
        asset_class=AssetClass.EQUITY,
    )

    result = adapter.get_quote(instrument)

    assert result.symbol == original.symbol
    assert result.exchange == original.exchange
    assert result.currency == original.currency

    assert result.current_price.value == (
        Decimal("1500.25")
    )

    assert result.provenance.as_of == (
        original.provenance.as_of
    )

    assert result.market_cap.available is False

    fallback.get_quote.assert_called_once()
    upstox.assert_not_called()


def test_gateway_unavailable_without_provider(
    setup_gateway,
    monkeypatch,
):
    client, _, _, upstox = setup_gateway

    monkeypatch.setattr(
        gateway_app,
        "_fallback",
        lambda: None,
    )

    response = client.get(
        "/quote",
        params={"symbol": "INFY"},
        headers={
            "Authorization": "Bearer gateway-test-only"
        },
    )

    assert response.status_code == 503
    upstox.assert_not_called()
