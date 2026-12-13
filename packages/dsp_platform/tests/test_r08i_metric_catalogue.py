import pytest

from dsp_platform.research_retrieval.financial_metric_catalogue import (
    CATALOGUE,
    select_metric_rules,
)


@pytest.mark.parametrize(
    "asset,subtype,required",
    [
        (
            "equity",
            None,
            {"revenue", "total_assets", "equity"},
        ),
        (
            "equity",
            "bank",
            {
                "deposits",
                "advances",
                "interest_income",
                "capital_adequacy_ratio",
            },
        ),
        (
            "equity",
            "nbfc",
            {"aum", "borrowings", "interest_income"},
        ),
        (
            "equity",
            "reit",
            {
                "occupancy",
                "distribution_per_unit",
                "net_operating_income",
            },
        ),
        (
            "equity",
            "invit",
            {
                "net_debt",
                "cash_flow_available_for_distribution",
            },
        ),
        (
            "fund",
            None,
            {"nav", "aum", "expense_ratio"},
        ),
        (
            "fund",
            "reit",
            {"occupancy", "distribution_per_unit"},
        ),
        (
            "fund",
            "invit",
            {"cash_flow_available_for_distribution"},
        ),
        (
            "etf",
            None,
            {"nav", "tracking_error", "expense_ratio"},
        ),
        (
            "fixed_income",
            None,
            {"coupon", "yield"},
        ),
    ],
)
def test_asset_specific_catalogue(
    asset, subtype, required
):

    rules = select_metric_rules(
        asset,
        subtype=subtype,
    )

    metrics = {
        item.metric for item in rules
    }

    assert required <= metrics

    assert len(metrics) == len(rules)


@pytest.mark.parametrize(
    "profile",
    tuple(CATALOGUE),
)
def test_unique_catalogue_metrics(profile):

    rules = CATALOGUE[profile]

    assert len({
        item.metric for item in rules
    }) == len(rules)

    assert all(
        item.labels
        for item in rules
    )


def test_statement_filter():

    rules = select_metric_rules(
        "equity",
        subtype="bank",
        statement_type="balance_sheet",
    )

    assert rules

    assert all(
        item.statement_type == "balance_sheet"
        for item in rules
    )


def test_bank_and_general_equity_separation():

    general = select_metric_rules("equity")

    bank = select_metric_rules(
        "equity",
        subtype="bank",
    )

    assert "deposits" not in {
        r.metric for r in general
    }

    assert "deposits" in {
        r.metric for r in bank
    }


@pytest.mark.parametrize(
    "asset,subtype",
    [
        ("unknown", None),
        ("equity", "unknown"),
        ("fund", "bank"),
        ("etf", "bank"),
        ("fixed_income", "reit"),
    ],
)
def test_invalid_profile(asset, subtype):

    with pytest.raises(ValueError):

        select_metric_rules(
            asset,
            subtype=subtype,
        )


def test_per_unit_values_not_monetary():

    rules = select_metric_rules(
        "equity",
        subtype="reit",
    )

    selected = next(
        r for r in rules
        if r.metric == "distribution_per_unit"
    )

    assert selected.value_type == "per_unit"


def test_percentage_values_not_monetary():

    rules = select_metric_rules("etf")

    selected = next(
        r for r in rules
        if r.metric == "tracking_error"
    )

    assert selected.value_type == "percentage"


def test_empty_statement_selection():

    assert select_metric_rules(
        "fund",
        statement_type="cash_flow",
    ) == ()

