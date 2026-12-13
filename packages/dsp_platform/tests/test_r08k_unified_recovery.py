from datetime import date
from dataclasses import replace

import pytest

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
)

from dsp_platform.research_retrieval.unified_research_recovery import (
    RecoveryProvider,
    ProviderOutput,
    execute_research_recovery,
)


IDENTITY = ResearchIdentity(
    symbol="INFY",
    exchange="NSE",
    isin="INE009A01021",
    currency="INR",
    asset_class="equity",
    accounting_basis="consolidated",
    period_end=date(2026, 3, 31),
)


def provider(name, collect, categories=None):

    return RecoveryProvider(
        provider_id=name,
        source_categories=(
            categories
            or ("issuer_annual_report",)
        ),
        collect=collect,
    )


def execute(providers, **options):

    return execute_research_recovery(
        IDENTITY,
        providers,
        period_start=date(2025, 4, 1),
        **options,
    )


def test_disabled_by_default():

    calls = []

    result = execute((
        provider(
            "test",
            lambda *args: calls.append(args),
        ),
    ))

    assert not calls
    assert not result.attempts


def test_provider_failure_fallback():

    def fail(*args):
        raise TimeoutError()

    result = execute(
        (
            provider("primary", fail),
            provider(
                "fallback",
                lambda *args: ProviderOutput(),
            ),
        ),
        allow_recovery=True,
    )

    assert len(result.attempts) == 2

    assert result.attempts[0].status == (
        "provider_failed"
    )

    assert result.attempts[1].status == (
        "no_candidates"
    )


def test_missing_requirements_forwarded():

    requested = []

    def collect(identity, requirements):

        requested.extend(requirements)

        return ProviderOutput()

    execute(
        (provider("primary", collect),),
        allow_recovery=True,
    )

    assert requested

    assert any(
        item.metric == "revenue"
        for item in requested
    )


def test_provider_limit():

    result = execute(
        tuple(
            provider(
                str(i),
                lambda *args: ProviderOutput(),
            )
            for i in range(5)
        ),
        allow_recovery=True,
        max_provider_calls=2,
    )

    assert len(result.attempts) == 2


def test_unrelated_provider_skipped():

    result = execute(
        (
            provider(
                "amfi",
                lambda *args: ProviderOutput(),
                ("amfi",),
            ),
        ),
        allow_recovery=True,
    )

    assert not result.attempts


def test_invalid_output_rejected():

    result = execute(
        (
            provider(
                "bad",
                lambda *args: {"fake": 100},
            ),
        ),
        allow_recovery=True,
    )

    assert result.attempts[0].status == (
        "provider_failed"
    )


def test_duplicate_provider_rejected():

    first = provider(
        "duplicate",
        lambda *args: ProviderOutput(),
    )

    with pytest.raises(ValueError):

        execute(
            (first, first),
            allow_recovery=True,
        )


@pytest.mark.parametrize(
    "limit",
    [0, 9, -1, True],
)
def test_invalid_call_limits(limit):

    with pytest.raises(ValueError):

        execute(
            (),
            max_provider_calls=limit,
        )


def test_no_automatic_authorization():

    result = execute(
        (),
        allow_recovery=True,
    )

    assert not result.financial_metrics_verified
    assert not result.authorized_for_valuation
    assert not result.authorized_for_customer_display
