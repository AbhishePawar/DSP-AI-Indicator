from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from data_engine import build_quote_from_mapping
from data_engine.market_quote.models import MarketQuoteProvenance

from dsp_platform.composition.authenticated_valuation import (
    AuthenticatedValuationError,
    _validate_valuation_quote_freshness,
)


def quote(*, age=0, missing=False, naive=False):

    now = datetime.now(UTC)

    observed = now - timedelta(seconds=age)

    if missing:
        observed = None
    elif naive:
        observed = observed.replace(tzinfo=None)

    # Build structurally valid synthetic data first.
    # Then inject negative-test provenance at the boundary.

    value = build_quote_from_mapping(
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
            retrieved_at=now,
            as_of=now,
            auth_mode="api_key",
        ),
    )

    return replace(
        value,
        provenance=replace(
            value.provenance,
            as_of=observed,
        ),
    )


def test_recent_quote_eligible():
    _validate_valuation_quote_freshness(
        quote(age=30)
    )


@pytest.mark.parametrize(
    "age",
    [301, 3600, 86400, 604800],
)
def test_stale_quote_ineligible(age):

    with pytest.raises(
        AuthenticatedValuationError,
        match="stale",
    ):
        _validate_valuation_quote_freshness(
            quote(age=age)
        )


def test_missing_timestamp_ineligible():

    with pytest.raises(
        AuthenticatedValuationError,
        match="missing required as_of",
    ):
        _validate_valuation_quote_freshness(
            quote(missing=True)
        )


def test_naive_timestamp_ineligible():

    with pytest.raises(
        AuthenticatedValuationError,
        match="timezone-aware",
    ):
        _validate_valuation_quote_freshness(
            quote(naive=True)
        )


def test_future_observation_ineligible():

    with pytest.raises(
        AuthenticatedValuationError,
        match="after evaluation time",
    ):
        _validate_valuation_quote_freshness(
            quote(age=-60)
        )


def test_cached_stale_quote_ineligible():

    value = quote(age=3600)

    cached = replace(
        value,
        provenance=replace(
            value.provenance,
            cache_hit=True,
        ),
    )

    with pytest.raises(
        AuthenticatedValuationError,
        match="stale",
    ):
        _validate_valuation_quote_freshness(cached)


def test_future_retrieval_ineligible():

    value = quote()

    invalid = replace(
        value,
        provenance=replace(
            value.provenance,
            retrieved_at=datetime.now(UTC)
            + timedelta(minutes=10),
        ),
    )

    with pytest.raises(
        AuthenticatedValuationError,
        match="retrieved_at timestamp is in the future",
    ):
        _validate_valuation_quote_freshness(invalid)
