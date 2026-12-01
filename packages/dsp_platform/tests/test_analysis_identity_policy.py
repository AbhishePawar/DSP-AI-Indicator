from unittest.mock import Mock

import pytest

from contracts.enums import AssetClass

from dsp_platform.asset_resolution import AssetIdentity

from dsp_platform.analysis_identity_policy import (
    IdentityStatus,
    assess_analysis_identity,
    canonical_exchange,
)


def identity(**overrides):

    values = {
        "query": "INFY",
        "symbol": "INFY",
        "name": "Infosys",
        "asset_class": AssetClass.EQUITY,
        "exchange": "NSE",
        "currency": "INR",
        "isin": "INE009A01021",
        "provenance": (
            "dsp.asset_resolver.equity_ticker_master"
        ),
    }

    values.update(overrides)

    return AssetIdentity(**values)


def assess(value, **kwargs):

    resolver = Mock()

    resolver.resolve.return_value = value

    decision = assess_analysis_identity(
        "INFY",
        resolver=resolver,
        **kwargs,
    )

    assert not decision.independently_verified

    assert not decision.allows_authoritative_valuation

    assert not decision.allows_authoritative_buffett

    return decision


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("NSE", "NSE"),
        (" nse ", "NSE"),
        ("NSE_EQ", "NSE"),
        ("BSE_EQ", "BSE"),
        ("NYSE", "NYSE"),
        (None, ""),
    ],
)
def test_canonical_exchange(raw, expected):
    assert canonical_exchange(raw) == expected


def test_unresolved_identity():
    decision = assess(None)

    assert decision.status is IdentityStatus.UNRESOLVED

    assert decision.requires_identity_research


def test_ambiguous_identity():
    decision = assess(
        identity(
            ambiguous=True,
            asset_class=None,
        )
    )

    assert decision.status is IdentityStatus.AMBIGUOUS


def test_exchange_conflict():
    decision = assess(
        identity(exchange="BSE"),
        exchange="NSE",
    )

    assert decision.status is IdentityStatus.CONFLICT


def test_indian_trading_currency_conflict():
    decision = assess(
        identity(),
        exchange="NSE",
        currency="USD",
    )

    assert decision.status is IdentityStatus.CONFLICT


def test_resolved_currency_conflict():
    decision = assess(
        identity(currency="USD"),
        currency="INR",
    )

    assert decision.status is IdentityStatus.CONFLICT


def test_asset_class_conflict():
    decision = assess(
        identity(),
        requested_asset_class=AssetClass.FUND,
    )

    assert decision.status is IdentityStatus.CONFLICT


def test_static_identity_not_independently_verified():

    value = identity()

    assert value.identity_verified

    decision = assess(value)

    assert decision.status is IdentityStatus.LEGACY_IDENTITY

    assert decision.requires_identity_research


def test_reference_equity_candidate_not_promoted():
    decision = assess(
        identity(
            reference_category="equity_candidate",
            reference_source="reference_catalog",
        )
    )

    assert (
        decision.status
        is IdentityStatus.REFERENCE_CANDIDATE
    )


@pytest.mark.parametrize(
    "category,asset_class",
    [
        ("fund", AssetClass.FUND),
        ("listed_fund_candidate", None),
        ("invit_candidate", None),
        ("reit_candidate", None),
        ("unclassified", None),
    ],
)
def test_non_equity_reference_methodology(
    category, asset_class
):
    decision = assess(
        identity(
            asset_class=asset_class,
            reference_category=category,
        )
    )

    assert (
        decision.status
        is IdentityStatus.UNSUPPORTED_METHODOLOGY
    )


@pytest.mark.parametrize(
    "asset_class",
    [
        AssetClass.COMMODITY,
        AssetClass.INDEX,
        AssetClass.FUND,
        AssetClass.ETF,
    ],
)
def test_non_equity_methodology(asset_class):
    decision = assess(
        identity(asset_class=asset_class)
    )

    assert (
        decision.status
        is IdentityStatus.UNSUPPORTED_METHODOLOGY
    )


def test_unverified_ticker_fallback_rejected():
    decision = assess(
        identity(
            isin=None,
            provenance="dsp.asset_resolver.fallback",
        )
    )

    assert decision.status is IdentityStatus.UNRESOLVED


def test_empty_query_does_not_call_resolver():

    resolver = Mock()

    decision = assess_analysis_identity(
        " ",
        resolver=resolver,
    )

    assert decision.status is IdentityStatus.UNRESOLVED

    resolver.resolve.assert_not_called()


def test_public_policy_preserves_non_authority():

    decision = assess(identity())

    payload = decision.to_public_dict()

    assert payload["independently_verified"] is False

    assert payload["allows_authoritative_valuation"] is False

    assert payload["allows_authoritative_buffett"] is False


def test_canonical_exchange_forwarded_to_resolver():

    resolver = Mock()

    resolver.resolve.return_value = identity()

    assess_analysis_identity(
        "INFY",
        exchange=" nse_eq ",
        currency=" inr ",
        resolver=resolver,
    )

    resolver.resolve.assert_called_once_with(
        "INFY",
        preferred_exchange="NSE",
        currency="INR",
    )
