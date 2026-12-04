"""Critical E12 guards must survive Python optimization."""

import os
import subprocess
import sys

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def expect_error(error_type, action):
    try:
        action()
    except error_type:
        return

    raise RuntimeError(
        "Expected explicit rejection: "
        + error_type.__name__
    )


def oauth_guard():
    from auth.exceptions import OAuthChallengeError
    from auth.oauth_challenges import OAuthChallengeStore

    persistence = Mock()
    persistence.atomic_consume_unexpired.return_value = None

    store = OAuthChallengeStore(
        persistence_service=persistence
    )

    # Simulate a rejection helper unexpectedly returning.
    # The defensive guard must still reject the challenge.
    with patch(
        "auth.oauth_challenges.challenge_id_for_state",
        return_value="test-challenge",
    ), patch.object(
        store,
        "_reject_unconsumed",
        return_value=None,
    ):
        expect_error(
            OAuthChallengeError,
            lambda: store.consume(
                provider="google",
                state="mock-state",
                redirect_uri="https://example.invalid/callback",
            ),
        )


def rollback_guard():
    from persistence.exceptions import TransactionError
    from persistence.transactions import TransactionManager

    storage = Mock()

    manager = TransactionManager(storage)

    manager._active = True
    manager._checkpoint = None

    expect_error(
        TransactionError,
        manager.rollback,
    )

    require(
        not storage.restore_state.called,
        "Invalid checkpoint reached storage"
    )


def retry_guard():
    from data_engine.market_quote.service import RetryPolicy

    action = Mock()

    policy = RetryPolicy(max_attempts=0)

    expect_error(
        RuntimeError,
        lambda: policy.run(action),
    )

    require(
        not action.called,
        "Invalid retry policy invoked provider"
    )


def dcf_guard():
    from valuation.exceptions import ValuationError
    from valuation.dcf_intelligence.engine import (
        DiscountedCashFlowEngine,
    )

    inputs = SimpleNamespace(
        terminal=SimpleNamespace(
            perpetual_growth=0.04,
            method="gordon",
        ),
        forecast=SimpleNamespace(tax_rate=0.25),
        capm=None,
        cost_of_debt=None,
        capital_structure=None,
    )

    result = SimpleNamespace(
        wacc=SimpleNamespace(value=None)
    )

    with patch(
        "valuation.dcf_intelligence.engine.compute_wacc",
        return_value=result,
    ):
        expect_error(
            ValuationError,
            lambda: DiscountedCashFlowEngine().analyze(
                inputs
            ),
        )


def terminal_guard():
    from valuation.exceptions import ValuationError
    from valuation.dcf_intelligence.terminal import (
        compute_terminal_value,
    )

    assumptions = SimpleNamespace(
        method="invalid_method"
    )

    expect_error(
        ValuationError,
        lambda: compute_terminal_value(
            last_fcff=100.0,
            last_ebitda=150.0,
            wacc=0.12,
            assumptions=assumptions,
        ),
    )


def workspace_guard():
    from dsp_platform.research_workspace.service import (
        WorkspaceForbiddenError,
        run_research_workspace,
    )

    store = Mock()

    with patch(
        "dsp_platform.research_workspace.service."
        "get_research_workspace_store",
        return_value=store,
    ):
        expect_error(
            WorkspaceForbiddenError,
            lambda: run_research_workspace(
                "list_notes",
                payload={},
            ),
        )

    require(
        not store.list_notes.called,
        "Unauthenticated workspace read reached storage"
    )


CASES = {
    "oauth": oauth_guard,
    "rollback": rollback_guard,
    "retry": retry_guard,
    "dcf": dcf_guard,
    "terminal": terminal_guard,
    "workspace": workspace_guard,
}


@pytest.mark.parametrize("case", sorted(CASES))
def test_guards_survive_optimization(case):

    env = dict(os.environ)

    env.update({
        "DSP_ENVIRONMENT": "test",
        "DSP_INFRA_OFFLINE": "true",
        "DSP_UPSTOX_ENABLED": "false",
        "DSP_AUTO_DOCUMENT_RETRIEVAL": "false",
    })

    result = subprocess.run(
        [
            sys.executable,
            "-O",
            "-B",
            str(Path(__file__).resolve()),
            case,
        ],
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )

    if result.returncode != 0:
        pytest.fail(
            result.stdout + "\n" + result.stderr
        )

    if f"OPTIMIZED GUARD PASS: {case}" not in result.stdout:
        pytest.fail("Missing optimized guard acceptance")


if __name__ == "__main__":

    require(
        sys.flags.optimize >= 1 and not __debug__,
        "Actual Python optimization required"
    )

    root = Path(__file__).resolve().parents[3]

    sys.path[:0] = [
        str(path)
        for path in sorted(
            root.glob("packages/*/src")
        )
    ]

    case = sys.argv[1]

    CASES[case]()

    print("OPTIMIZED GUARD PASS:", case)
