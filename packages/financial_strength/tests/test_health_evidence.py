from types import SimpleNamespace as NS

import pytest

from financial_strength.rules import evaluate_resilience


def evaluate(health):

    analysis = NS(
        balance_sheet=NS(
            liquidity=NS(cash_ratio=None),
            leverage=NS(debt_to_equity=None),
        ),
        overall_summary=NS(
            health_label=health
        ),
    )

    return evaluate_resilience(
        analysis,
        NS(),
        weight=1.0,
    )


@pytest.mark.parametrize(
    "health",
    [
        None,
        "",
        "insufficient_data",
        "unknown",
        "unhealthy_unknown_status",
        "excellent_but_unverified",
        "not_healthy",
    ],
)
def test_unsupported_health_is_not_scored(health):

    result = evaluate(health)

    assert result.score.value is None

    assert result.score.status == "insufficient_data"

    assert result.confidence.value == 0.0


@pytest.mark.parametrize(
    "health,expected",
    [
        ("excellent_financial_health", 95.0),
        ("healthy_financial_position", 80.0),
        ("financial_deterioration", 30.0),
        ("needs_attention", 45.0),
        ("liquidity_concern", 25.0),
        ("leverage_concern", 30.0),
        ("cash_flow_concern", 30.0),
    ],
)
def test_recognized_health_scores_preserved(
    health,
    expected,
):

    result = evaluate(health)

    assert result.score.value == pytest.approx(
        expected
    )

    assert 0 < result.confidence.value <= 0.40
