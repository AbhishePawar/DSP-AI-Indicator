from types import SimpleNamespace as NS

import pytest

from financial.intelligence.aggregator_engine import (
    FinancialAggregatorEngine,
)

from financial.intelligence.aggregator_models import (
    AggregatedQualityFlag,
)

from financial.intelligence.income_models import (
    QualityFlag,
    TrendDirection,
)

from financial.intelligence.balance_models import (
    BalanceQualityFlag,
)

from financial.intelligence.cashflow_models import (
    CashFlowQualityFlag,
)

from financial.intelligence.ratio_models import (
    RatioQualityFlag,
    RatioTrendSummary,
)


def inputs():

    income = NS(
        revenue=NS(revenue_growth=0.10),
        quality_flags=(
            QualityFlag.STRONG_EARNINGS_QUALITY,
        ),
    )

    balance = NS(
        liquidity=NS(current_ratio=2.5),
        leverage=NS(debt_to_equity=0.2),
        working_capital=NS(balance_sheet_strength=0.85),
        quality_flags=(
            BalanceQualityFlag.HEALTHY_BALANCE_SHEET,
            BalanceQualityFlag.STRONG_EQUITY_BASE,
        ),
    )

    cash = NS(
        operating=NS(operating_cash_flow=100),
        free_cash_flow=NS(free_cash_flow=80),
        quality_flags=(
            CashFlowQualityFlag.STRONG_CASH_GENERATION,
        ),
    )

    ratios = NS(
        quality_flags=(
            RatioQualityFlag.EXCELLENT_PROFITABILITY,
        )
    )

    return income, balance, cash, ratios


def flags(items):

    return FinancialAggregatorEngine()._aggregate_flags(
        *items, None
    )


def test_complete_evidence_can_produce_excellent_health():

    assert AggregatedQualityFlag.EXCELLENT_FINANCIAL_HEALTH in (
        flags(inputs())
    )


@pytest.mark.parametrize(
    "index,block,field",
    [
        (0, "revenue", "revenue_growth"),
        (1, "liquidity", "current_ratio"),
        (1, "leverage", "debt_to_equity"),
        (1, "working_capital", "balance_sheet_strength"),
        (2, "operating", "operating_cash_flow"),
        (2, "free_cash_flow", "free_cash_flow"),
    ],
)
def test_missing_core_evidence_blocks_positive_health(
    index, block, field
):

    items = inputs()

    setattr(
        getattr(items[index], block),
        field,
        None,
    )

    result = flags(items)

    assert AggregatedQualityFlag.EXCELLENT_FINANCIAL_HEALTH not in result
    assert AggregatedQualityFlag.HEALTHY_FINANCIAL_POSITION not in result


def test_adverse_flags_preserved_with_missing_evidence():

    items = inputs()

    items[1].leverage.debt_to_equity = None

    items[1].quality_flags = (
        BalanceQualityFlag.WEAK_LIQUIDITY,
    )

    result = flags(items)

    assert AggregatedQualityFlag.LIQUIDITY_CONCERN in result
    assert AggregatedQualityFlag.NEEDS_ATTENTION in result


def test_zero_free_cash_flow_is_available_evidence():

    items = inputs()

    items[2].free_cash_flow.free_cash_flow = 0

    assert FinancialAggregatorEngine._core_evidence_complete(
        *items[:3]
    )


def test_default_ratio_summary_is_not_stable():

    assert set(
        RatioTrendSummary().to_dict().values()
    ) == {TrendDirection.INSUFFICIENT_DATA.value}
