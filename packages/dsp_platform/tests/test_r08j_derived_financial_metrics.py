from dataclasses import replace
from datetime import date
from decimal import Decimal

import pytest

from dsp_platform.research_retrieval.derived_financial_metrics import (
    derive_bank_metrics,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricObservation,
)


CURRENT = date(2026, 3, 31)
PREVIOUS = date(2025, 3, 31)


def observation(metric, value, period=CURRENT):

    value = Decimal(str(value))

    return MetricObservation(
        symbol="SYNTHETIC",
        exchange="NSE",
        isin="INE040A01034",
        metric=metric,
        period_end=period,
        accounting_basis="standalone",
        reported_value=value,
        normalized_value=value,
        reported_unit="INR units",
        normalized_unit="INR",
        source_url="https://example.com/report.pdf",
        physical_page=1,
        document_sha256="a" * 64,
        text_sha256="b" * 64,
        excerpt="synthetic fixture",
        text_offset=0,
    )


def inputs():

    data = {
        "interest_income": 100,
        "interest_expense": 40,
        "other_income": 20,
        "operating_expenses": 30,
        "advances": 400,
        "deposits": 500,
        "share_capital": 10,
        "reserves_and_surplus": 100,
        "employee_stock_options": 5,
        "borrowings": 200,
        "other_liabilities": 50,
        "total_assets": 865,
        "total_capital_and_liabilities": 865,
        "net_profit": 30,
    }

    return tuple(
        observation(metric, value, period)
        for period in (CURRENT, PREVIOUS)
        for metric, value in data.items()
    )


def derive(items, **options):

    return derive_bank_metrics(
        items,
        period_end=CURRENT,
        previous_period_end=PREVIOUS,
        accounting_basis="standalone",
        **options,
    )


def result_map(result):

    return {
        item.metric: item.value
        for item in result.metrics
    }


@pytest.mark.parametrize(
    "metric,expected",
    [
        ("net_interest_income", "60"),
        ("net_operating_income_before_provisions", "50"),
        ("cost_to_income_ratio", "37.5"),
        ("credit_to_deposit_ratio", "80"),
        ("shareholders_equity", "115"),
        ("total_equity", "115"),
        ("total_liabilities", "750"),
    ],
)
def test_formulas(metric, expected):

    result = derive(
        inputs(),
        equity_components_reviewed=True,
    )

    assert result_map(result)[metric] == (
        Decimal(expected)
    )


def test_unreviewed_equity_withheld():

    result = derive(inputs())

    assert "total_equity" not in result_map(result)

    assert "total_liabilities" not in result_map(result)


def test_annual_returns():

    result = derive(
        inputs(),
        equity_components_reviewed=True,
        annual_period_reviewed=True,
    )

    values = result_map(result)

    assert values["return_on_assets"].quantize(
        Decimal("0.01")
    ) == Decimal("3.47")

    assert values["return_on_equity"].quantize(
        Decimal("0.01")
    ) == Decimal("26.09")


def test_unreviewed_duration_blocked():

    result = derive(inputs())

    assert "return_on_assets" not in result_map(result)

    assert "return_on_equity" not in result_map(result)


def test_missing_input():

    result = derive(tuple(
        item for item in inputs()
        if item.metric != "interest_income"
    ))

    assert "net_interest_income" not in result_map(result)


def test_zero_denominator():

    result = derive(tuple(
        replace(
            item,
            normalized_value=Decimal("0"),
        )
        if item.metric == "deposits"
        else item
        for item in inputs()
    ))

    assert "credit_to_deposit_ratio" not in result_map(result)


def test_conflicting_values():

    result = derive(
        inputs()
        + (
            observation("interest_income", 999),
        )
    )

    assert "net_interest_income" not in result_map(result)


def test_mixed_identity_rejected():

    with pytest.raises(ValueError):

        derive(
            inputs()
            + (
                replace(
                    observation("deposits", 100),
                    symbol="OTHER",
                ),
            )
        )


def test_equity_component_mismatch():

    items = tuple(
        replace(
            item,
            normalized_value=Decimal("900"),
        )
        if item.metric == "total_assets"
        else item
        for item in inputs()
    )

    result = derive(
        items,
        equity_components_reviewed=True,
    )

    assert "total_equity" not in result_map(result)


def test_inputs_preserved():

    result = derive(inputs())

    item = next(
        item for item in result.metrics
        if item.metric == "net_interest_income"
    )

    assert len(item.inputs) == 2

    assert item.authorized_for_valuation is False

    assert item.financial_metrics_verified is False

    assert result.authorized_for_valuation is False
