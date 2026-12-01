from dataclasses import replace

from contracts.enums import AssetClass
from dsp_platform.asset_resolution import (
    AssetIdentity,
    AssetResolutionService,
)


def test_unknown_ticker_not_eligible_for_valuation():
    service = AssetResolutionService()

    asset = service.resolve("DSPUNKNOWN999")

    assert asset is not None
    assert asset.identity_verified is False
    assert asset.allows_equity_valuation is False
    assert asset.allows_buffett_analysis is False


def test_unknown_bse_code_not_eligible():
    service = AssetResolutionService()

    asset = service.resolve("999999")

    assert asset is not None
    assert asset.identity_verified is False
    assert asset.allows_equity_valuation is False


def test_ambiguous_asset_not_eligible():
    service = AssetResolutionService()

    asset = service.resolve("Tata")

    assert asset is not None
    assert asset.ambiguous is True
    assert asset.identity_verified is False
    assert asset.allows_equity_valuation is False
    assert asset.allows_buffett_analysis is False


def test_known_master_equity_retains_eligibility():
    service = AssetResolutionService()

    asset = service.resolve("INFY")

    assert asset is not None
    assert asset.asset_class is AssetClass.EQUITY
    assert asset.identity_verified is True
    assert asset.allows_equity_valuation is True


def test_missing_isin_not_eligible():
    service = AssetResolutionService()

    asset = service.resolve("INFY")

    invalid = replace(asset, isin=None)

    assert invalid.identity_verified is False
    assert invalid.allows_equity_valuation is False


def test_ambiguity_overrides_master_provenance():
    service = AssetResolutionService()

    asset = service.resolve("INFY")

    ambiguous = replace(asset, ambiguous=True)

    assert ambiguous.identity_verified is False
    assert ambiguous.allows_equity_valuation is False


def test_unproven_dynamic_asset_not_eligible():
    asset = AssetIdentity(
        query="UNKNOWN",
        symbol="UNKNOWN",
        name="Unknown",
        asset_class=AssetClass.EQUITY,
        exchange="NSE",
        currency="INR",
        isin="INE009A01021",
        provenance="unverified_external_discovery",
    )

    assert asset.identity_verified is False
    assert asset.allows_equity_valuation is False


def test_currency_cache_isolation():
    service = AssetResolutionService()

    first = service.resolve(
        "DSPUNKNOWN999",
        preferred_exchange="NSE",
        currency="INR",
    )

    second = service.resolve(
        "DSPUNKNOWN999",
        preferred_exchange="NSE",
        currency="USD",
    )

    assert first.currency == "INR"
    assert second.currency == "USD"


def test_cache_bounded():
    service = AssetResolutionService()

    for index in range(4200):
        service.resolve(f"DSPTEST{index:05d}")

    assert len(service._dynamic_cache) <= 4096


def test_public_eligibility_matches_identity():
    service = AssetResolutionService()

    asset = service.resolve("DSPUNKNOWN999")

    result = asset.to_dict()

    assert result["identity_verified"] is False

    assert (
        result["analytical_eligibility"]["equity_valuation"]
        is False
    )


def test_commodity_research_preserved():
    service = AssetResolutionService()

    asset = service.resolve("Gold")

    assert asset.allows_commodity_research is True
    assert asset.allows_equity_valuation is False
