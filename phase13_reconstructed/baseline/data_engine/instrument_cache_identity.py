"""Versioned, collision-resistant instrument cache keys."""

from __future__ import annotations

import json

from contracts.domain.instrument import Instrument


def instrument_cache_key(
    namespace: str,
    provider_id: str,
    instrument: Instrument,
    *parameters: object,
) -> str:
    """Separate provider, venue, currency and security identity."""

    def normalize(value: object) -> str:
        return str(value or "").strip().upper()

    asset_class = getattr(
        instrument.asset_class,
        "value",
        instrument.asset_class,
    )

    identity = [
        provider_id,
        normalize(instrument.symbol),
        normalize(instrument.exchange),
        normalize(instrument.currency),
        normalize(asset_class),
        normalize(instrument.isin),
        normalize(instrument.figi),
        normalize(instrument.country),
        *parameters,
    ]

    return (
        namespace
        + ":v2:"
        + json.dumps(
            identity,
            ensure_ascii=True,
            separators=(",", ":"),
        )
    )
