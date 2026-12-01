from copy import deepcopy

import pytest

from dsp_platform.research_retrieval.xbrl_fact_selection import (
    select_annual_fact,
    expected_unit,
)


NAMESPACE = "https://example.org/accounting/2026"

CIK = "0001067491"


def record(value="1000000"):

    return {
        "concept_qname": {
            "namespace": NAMESPACE,
            "local_name": "Assets",
        },
        "context": {
            "issuer": CIK,
            "issuer_scheme": "http://www.sec.gov/CIK",
            "instant": "2026-03-31",
            "start_date": None,
            "end_date": None,
            "has_dimensions": False,
            "has_segment_or_scenario": False,
        },
        "unit": expected_unit("USD", "money"),
        "value": value,
    }


def select(records, **overrides):

    kwargs = {
        "namespace": NAMESPACE,
        "concept": "Assets",
        "issuer_cik": CIK,
        "fiscal_year": 2026,
        "currency": "USD",
        "period_type": "instant",
    }

    kwargs.update(overrides)

    return select_annual_fact(records, **kwargs)


def test_valid_fact():

    result = select([record()])

    assert result["status"] == "candidate"
    assert result["value"] == "1000000"


def test_identical_duplicates():

    result = select([record(), record()])

    assert result["status"] == "candidate"
    assert len(result["evidence"]) == 2


def test_conflicting_duplicates():

    result = select([
        record("100"),
        record("200"),
    ])

    assert result["status"] == "conflict"
    assert result["value"] is None


def test_missing_fact():

    result = select([])

    assert result["status"] == "missing"
    assert result["value"] is None


def test_wrong_namespace():

    result = select(
        [record()],
        namespace="https://other.example.org",
    )

    assert result["status"] == "missing"


def test_wrong_issuer():

    result = select(
        [record()],
        issuer_cik="0000000001",
    )

    assert result["status"] == "missing"


def test_wrong_currency():

    result = select(
        [record()],
        currency="INR",
    )

    assert result["status"] == "missing"


def test_wrong_period():

    result = select(
        [record()],
        fiscal_year=2025,
    )

    assert result["status"] == "missing"


def test_dimension_rejected():

    item = record()

    item["context"]["has_dimensions"] = True

    assert select([item])["status"] == "missing"


def test_scenario_rejected():

    item = record()

    item["context"]["has_segment_or_scenario"] = True

    assert select([item])["status"] == "missing"


def test_missing_dimension_metadata_rejected():

    item = record()

    del item["context"]["has_dimensions"]

    assert select([item])["status"] == "missing"


def test_zero_preserved():

    result = select([record("0")])

    assert result["status"] == "candidate"
    assert result["value"] == "0"


@pytest.mark.parametrize(
    "value",
    ["NaN", "Infinity", "-Infinity", "invalid", True],
)
def test_invalid_numeric_value(value):

    result = select([record(value)])

    assert result["status"] == "review_required"
    assert result["value"] is None


def test_invalid_duplicate_blocks_selection():

    result = select([
        record("100"),
        record("NaN"),
    ])

    assert result["status"] == "review_required"


def test_annual_duration():

    item = record()

    item["context"].update({
        "instant": None,
        "start_date": "2025-04-01",
        "end_date": "2026-03-31",
    })

    assert select(
        [item],
        period_type="duration",
    )["status"] == "candidate"


def test_quarter_not_annual():

    item = record()

    item["context"].update({
        "instant": None,
        "start_date": "2026-01-01",
        "end_date": "2026-03-31",
    })

    assert select(
        [item],
        period_type="duration",
    )["status"] == "missing"


def test_share_count():

    item = record("4055591723")

    item["unit"] = expected_unit("USD", "shares")

    result = select(
        [item],
        unit_kind="shares",
    )

    assert result["status"] == "candidate"


def test_fractional_share_count_rejected():

    item = record("100.5")

    item["unit"] = expected_unit("USD", "shares")

    assert select(
        [item],
        unit_kind="shares",
    )["status"] == "review_required"


def test_currency_per_share():

    item = record("0.81")

    item["unit"] = expected_unit("USD", "per_share")

    assert select(
        [item],
        unit_kind="per_share",
    )["status"] == "candidate"


def test_no_valuation_authorization():

    result = select([record()])

    assert result["financial_evidence_verified"] is False
    assert result["authorized_for_valuation"] is False


@pytest.mark.parametrize(
    "value",
    [
        "1_000",
        " 100 ",
        "1,000",
        "1e999",
        "1e-999",
        "9" * 81,
    ],
)
def test_malformed_or_excessive_number_rejected(value):

    result = select([record(value)])

    assert result["status"] == "review_required"
    assert result["value"] is None


@pytest.mark.parametrize(
    "value",
    ["1.6446E+10", "-2.116E+9", "0.00"],
)
def test_valid_decimal_representation(value):

    result = select([record(value)])

    assert result["status"] == "candidate"


def test_future_fiscal_year_rejected():

    with pytest.raises(ValueError, match="Future fiscal year"):

        select([record()], fiscal_year=2100)


@pytest.mark.parametrize(
    "currency",
    ["", "usd", "US", "USDD"],
)
def test_invalid_currency_rejected(currency):

    with pytest.raises(ValueError, match="Invalid currency"):

        select([record()], currency=currency)


@pytest.mark.parametrize(
    "issuer",
    ["", "INFY", "1234", "abcdefghij"],
)
def test_invalid_issuer_cik_rejected(issuer):

    with pytest.raises(ValueError, match="Invalid issuer CIK"):

        select([record()], issuer_cik=issuer)
