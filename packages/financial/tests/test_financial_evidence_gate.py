from types import SimpleNamespace as NS

import pytest

from financial.intelligence.aggregator_engine import (
    FinancialAggregatorEngine,
)

from financial.intelligence.income_models import (
    TrendDirection,
)

from financial.intelligence.balance_engine import (
    _trend_from_delta as balance_trend,
)

from financial.intelligence.cashflow_engine import (
    _trend_from_delta as cash_trend,
)

from financial.intelligence.balance_models import (
    BalanceTrendSummary,
)

from financial.intelligence.cashflow_models import (
    CashFlowTrendSummary,
)


def evidence():

    income = NS(
        revenue=NS(revenue_growth=0.05)
    )

    balance = NS(
        liquidity=NS(current_ratio=2.0),
        leverage=NS(debt_to_equity=0.0),
        working_capital=NS(balance_sheet_strength=0.85),
    )

    cash = NS(
        operating=NS(operating_cash_flow=100),
        free_cash_flow=NS(free_cash_flow=80),
    )

    return income, balance, cash


def test_complete_core_evidence():

    assert FinancialAggregatorEngine._core_evidence_complete(
        *evidence()
    )


def test_missing_nested_objects():

    assert not FinancialAggregatorEngine._core_evidence_complete(
        NS(), NS(), NS()
    )


@pytest.mark.parametrize(
    "value",
    [None, float("nan"), float("inf"), True, "100"],
)
def test_invalid_financial_observation(value):

    income, balance, cash = evidence()

    cash.free_cash_flow.free_cash_flow = value

    assert not FinancialAggregatorEngine._core_evidence_complete(
        income, balance, cash
    )


def test_zero_is_valid_evidence():

    income, balance, cash = evidence()

    cash.free_cash_flow.free_cash_flow = 0

    assert FinancialAggregatorEngine._core_evidence_complete(
        income, balance, cash
    )


@pytest.mark.parametrize(
    "trend",
    [balance_trend, cash_trend],
)
def test_missing_trend_is_not_stable(trend):

    assert trend(None) is TrendDirection.INSUFFICIENT_DATA
    assert trend(0.0) is TrendDirection.STABLE


def test_empty_balance_trends():

    assert set(
        BalanceTrendSummary().to_dict().values()
    ) == {"insufficient_data"}


def test_empty_cashflow_trends():

    assert set(
        CashFlowTrendSummary().to_dict().values()
    ) == {"insufficient_data"}
