from datetime import UTC, datetime, timedelta

import pytest

from data_engine import build_quote_from_mapping
from data_engine.exceptions import InvalidProviderDataError
from data_engine.market_quote.models import MarketQuoteProvenance
from data_engine.market_quote.validation import (
    QuoteFreshnessPolicy,
    validate_authenticated_quote,
)


NOW = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)

STRICT = QuoteFreshnessPolicy(
    max_age_seconds=300,
    allow_market_closed=False,
    max_future_seconds=5,
    require_timestamp=True,
    require_timezone=True,
)


def quote(*, observed=NOW, retrieved=NOW):
    return build_quote_from_mapping(
        symbol="INFY",
        payload={
            "exchange": "NSE",
            "currency": "INR",
            "current_price": 1000.0,
        },
        provenance=MarketQuoteProvenance(
            provider_id="test_provider",
            provider_name="Test Provider",
            source_type="licensed_vendor",
            retrieved_at=retrieved,
            as_of=observed,
            auth_mode="api_key",
        ),
    )


def validate(value, *, evaluated=NOW, policy=STRICT):
    validate_authenticated_quote(
        value,
        freshness_policy=policy,
        evaluation_time=evaluated,
    )


def test_fresh_observation_accepted():
    validate(
        quote(
            observed=NOW - timedelta(seconds=60),
        )
    )


def test_cached_quote_becomes_stale():
    value = quote()

    validate(value)

    with pytest.raises(
        InvalidProviderDataError,
        match="stale",
    ):
        validate(
            value,
            evaluated=NOW + timedelta(hours=5),
        )


def test_exact_age_boundary_accepted():
    validate(
        quote(
            observed=NOW - timedelta(seconds=300),
        )
    )


def test_age_boundary_exceeded():
    with pytest.raises(
        InvalidProviderDataError,
        match="stale",
    ):
        validate(
            quote(
                observed=NOW - timedelta(seconds=301),
            )
        )


def test_missing_observation_rejected():
    with pytest.raises(
        InvalidProviderDataError,
        match="missing required as_of",
    ):
        validate(quote(observed=None))


def test_naive_observation_rejected():
    with pytest.raises(
        InvalidProviderDataError,
        match="as_of timestamp must be timezone-aware",
    ):
        validate(
            quote(
                observed=NOW.replace(tzinfo=None),
            )
        )


def test_naive_retrieval_rejected():
    with pytest.raises(
        InvalidProviderDataError,
        match="retrieved_at timestamp must be timezone-aware",
    ):
        validate(
            quote(
                retrieved=NOW.replace(tzinfo=None),
            )
        )


def test_naive_evaluation_rejected():
    with pytest.raises(
        InvalidProviderDataError,
        match="evaluation_time must be timezone-aware",
    ):
        validate(
            quote(),
            evaluated=NOW.replace(tzinfo=None),
        )


def test_future_retrieval_rejected():
    with pytest.raises(
        InvalidProviderDataError,
        match="retrieved_at timestamp is in the future",
    ):
        validate(
            quote(
                retrieved=NOW + timedelta(seconds=60),
            )
        )


def test_future_observation_rejected():
    with pytest.raises(
        InvalidProviderDataError,
        match="after evaluation time",
    ):
        validate(
            quote(
                observed=NOW + timedelta(seconds=60),
            )
        )


def test_legacy_optional_timestamp_compatibility():
    validate_authenticated_quote(
        quote(observed=None)
    )


def test_freshness_does_not_reset_at_cache_read():
    from dataclasses import replace

    original = quote(
        observed=NOW - timedelta(hours=2),
        retrieved=NOW - timedelta(hours=2),
    )

    cached = replace(
        original,
        provenance=replace(
            original.provenance,
            cache_hit=True,
        ),
    )

    with pytest.raises(
        InvalidProviderDataError,
        match="stale",
    ):
        validate(cached)
