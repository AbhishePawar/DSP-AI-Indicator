"""Authenticated market quote adapters (EPIC-D001)."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from threading import Lock
from typing import Any
from urllib.parse import urlencode

from contracts.domain.instrument import Instrument
from data_engine.exceptions import ProviderRequestError
from data_engine.market_quote.models import (
    AuthenticatedMarketQuote,
    MarketQuoteProvenance,
    QuoteField,
    utc_now,
)
from data_engine.market_quote.service import MarketQuotePort, QuoteProviderHealth
from data_engine.market_quote.validation import validate_authenticated_quote

__all__ = [
    "ConfiguredHttpQuoteAdapter",
    "InMemoryAuthenticatedQuoteAdapter",
    "NullAuthenticatedQuoteAdapter",
    "build_quote_from_mapping",
]


def build_quote_from_mapping(
    *,
    symbol: str,
    payload: Mapping[str, Any],
    provenance: MarketQuoteProvenance,
) -> AuthenticatedMarketQuote:
    """Map a vendor-neutral field dict → AuthenticatedMarketQuote."""

    def q(key: str) -> QuoteField:
        return QuoteField.of(payload.get(key))

    quote = AuthenticatedMarketQuote(
        symbol=symbol.strip().upper(),
        exchange=(str(payload["exchange"]) if payload.get("exchange") else None),
        currency=(str(payload["currency"]) if payload.get("currency") else None),
        current_price=q("current_price"),
        open=q("open"),
        high=q("high"),
        low=q("low"),
        previous_close=q("previous_close"),
        week_52_high=q("week_52_high"),
        week_52_low=q("week_52_low"),
        volume=q("volume"),
        average_volume=q("average_volume"),
        market_cap=q("market_cap"),
        enterprise_value=q("enterprise_value"),
        shares_outstanding=q("shares_outstanding"),
        dividend_yield=q("dividend_yield"),
        beta=q("beta"),
        provenance=provenance,
    )
    validate_authenticated_quote(quote)
    return quote


@dataclass
class NullAuthenticatedQuoteAdapter(MarketQuotePort):
    """Always unavailable — safe default when no feed is configured."""

    _provider_id: str = "null_market_quote"

    @property
    def provider_id(self) -> str:
        return self._provider_id

    def get_quote(self, instrument: Instrument) -> AuthenticatedMarketQuote | None:
        return None

    def health(self) -> QuoteProviderHealth:
        return QuoteProviderHealth(
            provider_id=self.provider_id,
            healthy=True,
            authenticated=False,
            detail="null provider — no market feed configured",
        )


@dataclass
class InMemoryAuthenticatedQuoteAdapter(MarketQuotePort):
    """Explicitly seeded authenticated quotes only — never invents symbols."""

    api_key: str | None = None
    _provider_id: str = "memory_authenticated_quote"
    _quotes: dict[str, AuthenticatedMarketQuote] = field(default_factory=dict)
    _lock: Lock = field(default_factory=Lock, repr=False)

    @property
    def provider_id(self) -> str:
        return self._provider_id

    def put(self, quote: AuthenticatedMarketQuote) -> None:
        validate_authenticated_quote(quote)
        with self._lock:
            self._quotes[quote.symbol.upper()] = quote

    def get_quote(self, instrument: Instrument) -> AuthenticatedMarketQuote | None:
        if not self.api_key:
            raise ProviderRequestError(
                "memory quote adapter requires api_key (authentication)"
            )
        with self._lock:
            return self._quotes.get(instrument.symbol.strip().upper())

    def health(self) -> QuoteProviderHealth:
        return QuoteProviderHealth(
            provider_id=self.provider_id,
            healthy=True,
            authenticated=bool(self.api_key),
            detail=(
                "seeded in-memory authenticated quotes"
                if self.api_key
                else "missing api_key"
            ),
        )


@dataclass
class ConfiguredHttpQuoteAdapter(MarketQuotePort):
    """Authenticated HTTP JSON quote adapter.

    Expects the remote to return JSON with RS-002 field names (or nested under
    ``fields``). Requires ``api_key``. Rejects invalid payloads.
    """

    base_url: str
    api_key: str
    timeout_seconds: float = 10.0
    _provider_id: str = "configured_http_quote"
    provider_name: str = "Configured HTTP Market Quote"
    header_name: str = "Authorization"
    header_template: str = "Bearer {api_key}"

    @property
    def provider_id(self) -> str:
        return self._provider_id

    def get_quote(self, instrument: Instrument) -> AuthenticatedMarketQuote | None:
        if not self.api_key.strip():
            raise ProviderRequestError("market quote api_key required")
        symbol = instrument.symbol.strip().upper()
        params = {"symbol": symbol}
        if instrument.exchange:
            params["exchange"] = str(instrument.exchange).strip().upper()
        if instrument.currency:
            params["currency"] = str(instrument.currency).strip().upper()
        url = f"{self.base_url.rstrip('/')}?{urlencode(params)}"
        req = urllib.request.Request(
            url,
            headers={
                self.header_name: self.header_template.format(api_key=self.api_key),
                "Accept": "application/json",
                "User-Agent": "dsp-data-engine-market-quote/1.0",
            },
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_seconds) as resp:
                raw = resp.read().decode("utf-8")
                status = getattr(resp, "status", 200)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return None
            raise ProviderRequestError(
                f"market quote HTTP {exc.code}: {exc.reason}"
            ) from exc
        except Exception as exc:  # noqa: BLE001
            raise ProviderRequestError(f"market quote request failed: {exc}") from exc

        if status == 204:
            return None
        try:
            payload = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise ProviderRequestError("market quote response is not JSON") from exc

        if not isinstance(payload, dict):
            raise ProviderRequestError("market quote JSON must be an object")
        if payload.get("unavailable") is True:
            return None
        fields = payload.get("fields")
        data = fields if isinstance(fields, dict) else payload
        gateway = payload.get("gateway")
        upstream = payload.get("provenance")
        # Never manufacture provider identity from the request.
        returned_symbols = [
            block["symbol"]
            for block in (payload, data)
            if "symbol" in block
        ]

        if not returned_symbols or any(
            not isinstance(value, str)
            or value.strip().upper() != symbol
            for value in returned_symbols
        ):
            raise ProviderRequestError(
                "market quote provider symbol missing or mismatched"
            )

        # Validate identity fields against the requested instrument.
        for field_name in ("exchange", "currency"):
            expected = getattr(instrument, field_name, None)

            supplied = [
                block[field_name]
                for block in (payload, data)
                if field_name in block
            ]

            if not supplied or any(
                not isinstance(value, str)
                or not value.strip()
                for value in supplied
            ):
                raise ProviderRequestError(
                    f"market quote provider {field_name} missing"
                )

            normalized = {
                value.strip().upper()
                for value in supplied
            }

            if len(normalized) != 1:
                raise ProviderRequestError(
                    f"market quote provider {field_name} conflicts"
                )

            actual = next(iter(normalized))

            if expected and actual != str(expected).strip().upper():
                raise ProviderRequestError(
                    f"market quote provider {field_name} mismatched"
                )

            # Preserve validated identity in the field mapping.
            data = dict(data)
            data[field_name] = actual

        # Market observation time is distinct from retrieval time.
        timestamp_values = [
            block["as_of"]
            for block in (payload, data, upstream)
            if isinstance(block, Mapping)
            and "as_of" in block
            and block["as_of"] is not None
        ]

        if not timestamp_values:
            raise ProviderRequestError(
                "market quote observation timestamp missing"
            )

        observed_times = []

        for value in timestamp_values:
            if not isinstance(value, str):
                raise ProviderRequestError(
                    "market quote observation timestamp invalid"
                )

            try:
                observed = datetime.fromisoformat(
                    value.strip().replace("Z", "+00:00")
                )

                if observed.utcoffset() is None:
                    raise ValueError("timezone missing")

                observed = observed.astimezone(UTC)

            except (ValueError, OverflowError) as exc:
                raise ProviderRequestError(
                    "market quote observation timestamp invalid"
                ) from exc

            observed_times.append(observed)

        if len(set(observed_times)) != 1:
            raise ProviderRequestError(
                "market quote observation timestamps conflict"
            )

        observed_at = observed_times[0]

        provenance_metadata = {"base_url": self.base_url}
        if isinstance(upstream, Mapping):
            for key in ("provider_id", "provider_name", "as_of", "retrieved_at"):
                value = upstream.get(key)
                if value is not None:
                    provenance_metadata[f"upstream_{key}"] = str(value)
        if isinstance(gateway, Mapping):
            for key in ("selected_source", "fallback_used", "fallback_reason"):
                value = gateway.get(key)
                if value is not None:
                    provenance_metadata[f"gateway_{key}"] = str(value)
        provenance = MarketQuoteProvenance(
            provider_id=self.provider_id,
            provider_name=self.provider_name,
            source_type="licensed_vendor",
            retrieved_at=utc_now(),
            as_of=observed_at,
            auth_mode="api_key",
            metadata=provenance_metadata,
        )
        quote = build_quote_from_mapping(
            symbol=symbol, payload=data, provenance=provenance
        )

        validate_authenticated_quote(
            quote,
            requested_instrument=instrument,
        )

        return quote

    def health(self) -> QuoteProviderHealth:
        ok = bool(self.api_key.strip() and self.base_url.strip())
        return QuoteProviderHealth(
            provider_id=self.provider_id,
            healthy=ok,
            authenticated=bool(self.api_key.strip()),
            detail="configured" if ok else "missing base_url or api_key",
        )


def build_default_quote_adapter_from_env() -> MarketQuotePort:
    """Select quote adapter from environment (no fabricated data).

    P1-03: production requires authenticated HTTP credentials; Null/memory
    cannot silently become the production provider.

    A configured, authenticated HTTP source is the only built-in live quote
    route. Explicit development memory remains test-only.
    """
    from data_engine.connector_framework.production_profile import (
        ConnectorConfigurationError,
        memory_adapter_allowed,
        require_authenticated_http_adapter,
    )

    if os.getenv("DSP_INVESTMENT_DATA_PROVIDER", "").strip().lower() == "indianapi":
        from data_engine.indianapi_reviewed import configured_pair
        return configured_pair().quotes

    selected_provider = (
        os.environ.get("DSP_INVESTMENT_DATA_PROVIDER", "").strip().lower()
    )
    from data_engine.upstox.availability import upstox_enabled

    if selected_provider == "upstox" and upstox_enabled():
        from data_engine.connector_framework.production_profile import (
            ConnectorConfigurationError,
        )
        from data_engine.market_quote.upstox_adapter import UpstoxQuoteAdapter

        # Prefer the canonical application credential. Legacy aliases remain
        # supported for existing deployments; values are never logged.
        token = (
            os.environ.get("DSP_UPSTOX_ANALYTICS_TOKEN", "").strip()
            or os.environ.get("DSP_UPSTOX_ACCESS_TOKEN", "").strip()
            or os.environ.get("UPSTOX_ACCESS_TOKEN", "").strip()
        )
        if not token:
            raise ConnectorConfigurationError(
                "Upstox selected but credentials are missing; set "
                "DSP_UPSTOX_ANALYTICS_TOKEN."
            )
        return UpstoxQuoteAdapter(access_token=token)

    from data_engine.investment_data_provider import resolve_investment_data_provider

    resolve_investment_data_provider()

    memory_adapter_allowed("DSP_MARKET_QUOTE_MEMORY", connector="market_quote")
    api_key = os.environ.get("DSP_MARKET_QUOTE_API_KEY", "").strip()
    base_url = os.environ.get("DSP_MARKET_QUOTE_BASE_URL", "").strip()
    require_authenticated_http_adapter(
        connector="market_quote",
        api_key=api_key,
        base_url=base_url,
        api_key_env="DSP_MARKET_QUOTE_API_KEY",
        base_url_env="DSP_MARKET_QUOTE_BASE_URL",
    )
    if api_key and base_url:
        return ConfiguredHttpQuoteAdapter(base_url=base_url, api_key=api_key)
    if os.environ.get("DSP_MARKET_QUOTE_MEMORY", "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }:
        return InMemoryAuthenticatedQuoteAdapter(api_key=api_key or "dev-memory-key")
    return NullAuthenticatedQuoteAdapter()
