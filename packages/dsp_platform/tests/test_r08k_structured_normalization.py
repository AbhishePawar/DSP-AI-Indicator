from datetime import date
from dataclasses import replace
from decimal import Decimal

import pytest

from dsp_platform.research_retrieval.structured_financial_normalization import (
    normalize_sec_facts,
    structured_coverage,
    amfi_record_rows,
)


START = date(2024, 4, 1)
END = date(2025, 3, 31)
ACCESSION = "0000950170-25-091925"


def dataset(**changes):

    fact = {
        "taxonomy": "ifrs-full",
        "concept": "RevenueFromContractsWithCustomers",
        "unit": "USD",
        "value": "1000000",
        "start": str(START),
        "end": str(END),
        "accession": ACCESSION,
        "filed": "2025-07-01",
    }

    fact.update(changes)

    return {
        "ticker": "INFY",
        "source_url":
            "https://data.sec.gov/api/xbrl/"
            "companyfacts/CIK0001067491.json",
        "content_hash": "a" * 64,
        "filing": {
            "accession": ACCESSION,
            "form": "20-F",
            "filed": "2025-07-01",
            "period_end": str(END),
        },
        "facts": [fact],
    }


def normalize(data):

    return normalize_sec_facts(
        data,
        symbol="INFY",
        period_end=END,
        period_start=START,
    )


def test_currency_preserved():

    item = normalize(dataset())[0]

    assert item.metric == "revenue"
    assert item.unit == "USD"
    assert item.value == Decimal("1000000")
    assert item.accounting_basis == "unknown"
    assert item.authorized_for_valuation is False


@pytest.mark.parametrize(
    "changes",
    [
        {"end": "2024-03-31"},
        {"start": "2025-01-01"},
        {"accession": "wrong"},
        {"filed": "2025-07-02"},
        {"value": "NaN"},
        {"value": "Infinity"},
        {"value": True},
        {"concept": "UnrecognizedConcept"},
        {"taxonomy": "unknown"},
        {"unit": "USD/share"},
    ],
)
def test_ineligible_facts(changes):

    assert not normalize(dataset(**changes))


def test_ifrs_balance_sheet():

    item = normalize(dataset(
        concept="Assets",
        start=None,
    ))[0]

    assert item.metric == "total_assets"
    assert item.period_start is None


def test_us_gaap_mapping():

    item = normalize(dataset(
        taxonomy="us-gaap",
        concept="NetCashProvidedByUsedInOperatingActivities",
        unit="INR",
    ))[0]

    assert item.metric == "operating_cash_flow"
    assert item.taxonomy == "us-gaap"


def test_share_count():

    item = normalize(dataset(
        taxonomy="dei",
        concept="EntityCommonStockSharesOutstanding",
        start=None,
        unit="shares",
        value="1000",
    ))[0]

    assert item.metric == "outstanding_shares"
    assert item.value == Decimal("1000")


def test_conflicting_values():

    first = normalize(dataset())[0]
    second = replace(
        first,
        value=Decimal("999"),
    )

    result = structured_coverage(
        (first, second)
    )[0]

    assert result["status"] == "conflicting"
    assert result["value"] is None


def test_separate_currencies():

    first = normalize(dataset())[0]
    second = replace(first, unit="INR")

    assert len(structured_coverage(
        (first, second)
    )) == 2


def test_separate_taxonomies():

    first = normalize(dataset())[0]

    second = replace(
        first,
        taxonomy="us-gaap",
    )

    assert len(structured_coverage(
        (first, second)
    )) == 2


def test_amfi_mapping_records():

    rows = amfi_record_rows({
        "records": {
            "100": {"scheme_code": "100"},
            "200": {"scheme_code": "200"},
        }
    })

    assert len(rows) == 2
    assert rows[0]["scheme_code"] == "100"


def test_amfi_list_records():

    assert len(amfi_record_rows({
        "records": [{"scheme_code": "100"}]
    })) == 1


def test_amfi_invalid_records():

    with pytest.raises(ValueError):

        amfi_record_rows({
            "records": ["invalid"]
        })


def test_wrong_issuer():

    data = dataset()
    data["ticker"] = "OTHER"

    with pytest.raises(ValueError):

        normalize(data)
