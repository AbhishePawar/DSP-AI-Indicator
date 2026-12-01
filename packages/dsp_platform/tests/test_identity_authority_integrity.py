from unittest.mock import Mock

import pytest

from contracts.enums import AssetClass

from dsp_platform.asset_resolution import AssetIdentity

from dsp_platform.analysis_identity_policy import (
    IdentityStatus,
    assess_analysis_identity,
)

from dsp_platform.isin_validation import valid_isin


def legacy_identity(**overrides):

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


def test_nested_identity_cannot_claim_authority():

    identity = legacy_identity()

    resolver = Mock()
    resolver.resolve.return_value = identity

    decision = assess_analysis_identity(
        "INFY",
        resolver=resolver,
    )

    public = decision.to_public_dict()

    nested = public["identity"]

    assert nested["identity_verified"] is False

    assert nested["independently_verified"] is False

    assert nested["legacy_identity_verified"] is True

    assert public["allows_authoritative_valuation"] is False

    assert public["allows_authoritative_buffett"] is False

    eligibility = nested["analytical_eligibility"]

    assert eligibility["equity_valuation"] is False
    assert eligibility["buffett_analysis"] is False
    assert eligibility["market_quote"] is False
    assert eligibility["commodity_research"] is False
    assert eligibility["ai_research"] is True

    assert "eligibility" not in nested

    # Original resolver object is not mutated.
    assert identity.identity_verified is True


@pytest.mark.parametrize(
    "exchange",
    ["NSE", "BSE", "AMFI"],
)
def test_indian_currency_guard_without_requested_exchange(
    exchange,
):

    resolver = Mock()

    resolver.resolve.return_value = legacy_identity(
        exchange=exchange,
        currency="USD",
    )

    decision = assess_analysis_identity(
        "INFY",
        currency="USD",
        resolver=resolver,
    )

    assert decision.status is IdentityStatus.CONFLICT


@pytest.mark.parametrize(
    "isin",
    [
        "INE009A01021",
        "INE040A01034",
        "INE467B01029",
        "INE296A01032",
        "INE002A01018",
        "INE736A01011",
        "INE596I01020",
        "INE127D01025",
        "US0378331005",
    ],
)
def test_valid_isin_checksum(isin):
    assert valid_isin(isin)


@pytest.mark.parametrize(
    "isin",
    [
        None,
        "",
        "INFY",
        "INE009A01022",
        "INE009A0102",
        "INE009A0102A",
        "1NE009A01021",
        "INE009A010211",
        "INE009A01@21",
        123456789012,
    ],
)
def test_invalid_isin_checksum(isin):
    assert not valid_isin(isin)


def test_normalized_isin():
    assert valid_isin(" ine009a01021 ")


def test_valid_checksum_does_not_grant_authority():

    identity = legacy_identity()

    assert valid_isin(identity.isin)

    resolver = Mock()
    resolver.resolve.return_value = identity

    decision = assess_analysis_identity(
        "INFY",
        resolver=resolver,
    )

    assert not decision.independently_verified

    assert not decision.allows_authoritative_valuation


def test_reference_candidate_retains_discovery_without_authority():

    resolver = Mock()

    resolver.resolve.return_value = legacy_identity(
        reference_category="equity_candidate",
        reference_source="reference_catalog",
    )

    decision = assess_analysis_identity(
        "INFY",
        resolver=resolver,
    )

    eligibility = decision.to_public_dict()[
        "identity"
    ]["analytical_eligibility"]

    assert eligibility["equity_valuation"] is False
    assert eligibility["buffett_analysis"] is False
    assert eligibility["market_quote"] is False
    assert eligibility["ai_research"] is True


def test_isin_validator_reuses_existing_implementation():

    from dsp_platform.research_retrieval.amfi_identity import (
        valid_isin as existing_validator,
    )

    samples = [
        "INE009A01021",
        "INE040A01034",
        "INE296A01032",
        "US0378331005",
        "INE009A01022",
        "INVALID",
    ]

    for sample in samples:
        assert valid_isin(sample) == existing_validator(sample)
