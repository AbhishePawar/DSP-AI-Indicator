import pytest

from contracts.enums import AssetClass
from data_engine.reference_catalog import (
    ReferenceCatalog,
    ReferenceInstrument,
)
from dsp_platform.asset_resolution import (
    AssetResolutionService,
)


@pytest.fixture
def resolver():
    records = [
        ReferenceInstrument(
            instrument_id="NSE_EQ|INE009A01021",
            symbol="INFY",
            name="Infosys Limited",
            exchange="NSE",
            category="equity_candidate",
            source="test_reference",
            isins=("INE009A01021",),
        ),
        ReferenceInstrument(
            instrument_id="BSE_EQ|INE009A01021",
            symbol="INFY",
            name="Infosys Limited",
            exchange="BSE",
            category="listed_unclassified",
            source="test_reference",
            isins=("INE009A01021",),
            exchange_code="500209",
        ),
        ReferenceInstrument(
            instrument_id="NSE_EQ|INE296A01032",
            symbol="BAJFINANCE",
            name="Bajaj Finance Limited",
            exchange="NSE",
            category="equity_candidate",
            source="test_reference",
            isins=("INE296A01032",),
        ),
        ReferenceInstrument(
            instrument_id="NSE_EQ|INE0GGX23010",
            symbol="PGINVIT",
            name="Power Grid Infrastructure InvIT",
            exchange="NSE",
            category="invit_candidate",
            source="test_reference",
            isins=("INE0GGX23010",),
        ),
        ReferenceInstrument(
            instrument_id="NSE_EQ|INF204KB14I2",
            symbol="NIFTYBEES",
            name="Nippon India ETF Nifty BeES",
            exchange="NSE",
            category="listed_fund_candidate",
            source="test_reference",
            isins=("INF204KB14I2",),
        ),
        ReferenceInstrument(
            instrument_id="AMFI:135784",
            symbol="135784",
            name="Mirae Asset ELSS Tax Saver Fund",
            exchange="AMFI",
            category="fund",
            source="test_reference",
            isins=("INF769K01DK3",),
            plan="Regular Plan",
            option="Growth",
        ),
    ]

    return AssetResolutionService(
        reference_catalog=ReferenceCatalog(records)
    )


def test_exact_reference_identity(resolver):
    asset = resolver.resolve(
        "INFY", preferred_exchange="NSE"
    )

    assert asset.symbol == "INFY"
    assert asset.exchange == "NSE"
    assert asset.isin == "INE009A01021"
    assert asset.asset_class is AssetClass.EQUITY
    assert asset.dual_listed is True
    assert asset.identity_verified is False
    assert asset.allows_equity_valuation is False


def test_ambiguous_reference_identity(resolver):
    asset = resolver.resolve("INFY")

    assert asset.ambiguous is True
    assert asset.asset_class is None
    assert len(asset.candidates) == 2
    assert asset.allows_equity_valuation is False

    result = asset.to_dict()

    assert result["asset_class"] is None
    assert not result["analytical_eligibility"]["market_quote"]


def test_newer_reference_overrides_static_master(resolver):
    asset = resolver.resolve(
        "BAJFINANCE",
        preferred_exchange="NSE",
    )

    assert asset.isin == "INE296A01032"
    assert asset.reference_category == "equity_candidate"
    assert not asset.allows_equity_valuation


def test_bse_numeric_identity(resolver):
    asset = resolver.resolve(
        "500209", preferred_exchange="BSE"
    )

    assert asset.symbol == "INFY"
    assert asset.bse_code == "500209"
    assert asset.asset_class is None
    assert not asset.allows_equity_valuation


def test_isin_resolution(resolver):
    asset = resolver.resolve(
        "INE009A01021",
        preferred_exchange="NSE",
    )

    assert asset.symbol == "INFY"


@pytest.mark.parametrize(
    "symbol,category",
    [
        ("PGINVIT", "invit_candidate"),
        ("NIFTYBEES", "listed_fund_candidate"),
    ],
)
def test_non_equity_candidates(resolver, symbol, category):
    asset = resolver.resolve(
        symbol, preferred_exchange="NSE"
    )

    assert asset.reference_category == category
    assert asset.asset_class is None
    assert not asset.allows_equity_valuation
    assert not asset.allows_buffett_analysis


def test_mutual_fund_identity(resolver):
    asset = resolver.resolve(
        "135784", preferred_exchange="AMFI"
    )

    assert asset.asset_class is AssetClass.FUND
    assert asset.fund_plan == "Regular Plan"
    assert asset.fund_option == "Growth"
    assert asset.reference_id == "AMFI:135784"
    assert not asset.allows_equity_valuation


def test_unknown_ticker_not_invented(resolver):
    assert resolver.resolve(
        "DSPUNKNOWN999", preferred_exchange="NSE"
    ) is None


def test_unknown_numeric_code_not_invented(resolver):
    assert resolver.resolve(
        "999999", preferred_exchange="BSE"
    ) is None


def test_wrong_exchange_not_invented(resolver):
    assert resolver.resolve(
        "135784", preferred_exchange="NSE"
    ) is None


def test_wrong_currency_rejected(resolver):
    assert resolver.resolve(
        "INFY",
        preferred_exchange="NSE",
        currency="USD",
    ) is None


def test_commodity_preserved(resolver):
    asset = resolver.resolve("Gold")

    assert asset.asset_class is AssetClass.COMMODITY
    assert asset.allows_commodity_research


def test_commodity_wrong_exchange_rejected(resolver):
    assert resolver.resolve(
        "Gold", preferred_exchange="NSE"
    ) is None


def test_reference_not_authorized_for_market_quote(resolver):
    asset = resolver.resolve(
        "INFY", preferred_exchange="NSE"
    )

    eligibility = asset.to_dict()["analytical_eligibility"]

    assert eligibility["market_quote"] is False
    assert eligibility["buffett_analysis"] is False
    assert eligibility["equity_valuation"] is False


@pytest.mark.parametrize(
    "exchange",
    ["UNKNOWN", "NASDAQ", "MCX", "NYSE"],
)
def test_unsupported_venue_no_equity_fallback(
    resolver, exchange
):
    assert resolver.resolve(
        "INFY",
        preferred_exchange=exchange,
    ) is None


def test_dynamic_registration_cannot_override_reference(
    resolver,
):
    from dsp_platform.asset_resolution import AssetIdentity

    injected = AssetIdentity(
        query="INFY",
        symbol="WRONG",
        name="Incorrect identity",
        asset_class=AssetClass.EQUITY,
        exchange="NSE",
        currency="INR",
        isin="INE296A01032",
        provenance="dsp.asset_resolver.equity_ticker_master",
    )

    resolver.register_dynamic_asset(injected)

    result = resolver.resolve(
        "INFY",
        preferred_exchange="NSE",
    )

    assert result.symbol == "INFY"
    assert result.isin == "INE009A01021"
    assert result.identity_verified is False
    assert result.allows_equity_valuation is False


def test_dynamic_registration_cannot_invent_unknown(
    resolver,
):
    from dsp_platform.asset_resolution import AssetIdentity

    injected = AssetIdentity(
        query="UNKNOWN999",
        symbol="UNKNOWN999",
        name="Unknown identity",
        asset_class=AssetClass.EQUITY,
        exchange="NSE",
        currency="INR",
    )

    resolver.register_dynamic_asset(injected)

    assert resolver.resolve(
        "UNKNOWN999",
        preferred_exchange="NSE",
    ) is None
