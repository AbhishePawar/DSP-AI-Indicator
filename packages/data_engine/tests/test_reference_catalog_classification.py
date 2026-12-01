import pytest

from data_engine.reference_catalog import (
    ReferenceCatalog,
    ReferenceInstrument,
    listed_category,
)


@pytest.mark.parametrize(
    "isin",
    [
        "INE009A01021",
        "INE040A01034",
        "INE467B01029",
        "INE296A01032",
        "INE021A01026",
        "INE736A01011",
        "INE596I01020",
        "INE127D01025",
    ],
)
def test_nse_equity_candidates(isin):
    assert listed_category({
        "exchange": "NSE",
        "instrument_type": "EQ",
        "isin": isin,
    }) == "equity_candidate"


@pytest.mark.parametrize(
    "isin",
    ["INF204KB14I2", "INF204KB17I5"],
)
def test_listed_funds_not_equities(isin):
    assert listed_category({
        "exchange": "NSE",
        "instrument_type": "EQ",
        "isin": isin,
    }) == "listed_fund_candidate"


@pytest.mark.parametrize(
    "isin",
    ["INE0GGX23010", "INE219X23014"],
)
def test_infrastructure_trust_candidates(isin):
    assert listed_category({
        "exchange": "NSE",
        "instrument_type": "IV",
        "isin": isin,
    }) == "invit_candidate"


@pytest.mark.parametrize(
    "exchange,series,isin",
    [
        ("BSE", "A", "INE009A01021"),
        ("BSE", "B", "INE009A01021"),
        ("NSE", "N1", "INE009A01021"),
        ("NSE", "EQ", "INE009A23021"),
        ("NSE", "EQ", ""),
        ("NSE", "EQ", "INE009A"),
        ("NSE", "IV", "INVALID"),
        ("UNKNOWN", "EQ", "INE009A01021"),
    ],
)
def test_unproven_identity_not_equity(
    exchange, series, isin
):
    assert listed_category({
        "exchange": exchange,
        "instrument_type": series,
        "isin": isin,
    }) == "listed_unclassified"


def test_exchange_ambiguity_preserved():
    records = [
        ReferenceInstrument(
            instrument_id="NSE_EQ|INE009A01021",
            symbol="INFY",
            name="Infosys Limited",
            exchange="NSE",
            category="equity_candidate",
            source="reference_test",
            isins=("INE009A01021",),
        ),
        ReferenceInstrument(
            instrument_id="BSE_EQ|INE009A01021",
            symbol="INFY",
            name="Infosys Limited",
            exchange="BSE",
            category="listed_unclassified",
            source="reference_test",
            isins=("INE009A01021",),
        ),
    ]

    catalog = ReferenceCatalog(records)

    assert len(catalog.resolve("INFY")) == 2
    assert len(catalog.resolve("INFY", "NSE")) == 1
    assert len(catalog.resolve("INFY", "BSE")) == 1
    assert catalog.resolve("UNKNOWN_TEST") == ()
