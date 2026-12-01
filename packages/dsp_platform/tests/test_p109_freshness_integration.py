from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from data_engine import (
    FinancialStatementService,
    InMemoryAuthenticatedQuoteAdapter,
    InMemoryAuthenticatedStatementAdapter,
    MarketQuoteService,
)

from dsp_platform.composition import authenticated_valuation as module

from dsp_platform.financial_statements import (
    reset_financial_statement_service_for_tests,
)

from dsp_platform.market_quotes import (
    reset_market_quote_service_for_tests,
)

from dsp_platform.p109_e2e_fixture import (
    P109_FIXTURE_TICKER,
    build_p109_quote,
    build_p109_statements,
    p109_fixture_enabled,
    seed_p109_memory_adapters,
)


@pytest.fixture(autouse=True)
def isolated_services(monkeypatch):
    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setenv("DSP_P109_E2E_FIXTURE", "1")

    yield

    reset_financial_statement_service_for_tests(None)
    reset_market_quote_service_for_tests(None)


def test_fixture_explicit_activation_required():
    assert not p109_fixture_enabled({})
    assert p109_fixture_enabled({
        "DSP_ENVIRONMENT": "test",
        "DSP_P109_E2E_FIXTURE": "1",
    })


@pytest.mark.parametrize(
    "environment",
    ["production", "Production", " production "],
)
def test_production_fixture_activation_refused(environment):
    assert not p109_fixture_enabled({
        "DSP_ENVIRONMENT": environment,
        "DSP_P109_E2E_FIXTURE": "1",
    })


def test_production_seeding_refused(monkeypatch):
    monkeypatch.setenv("DSP_ENVIRONMENT", "production")

    quotes = InMemoryAuthenticatedQuoteAdapter(
        api_key="test-key"
    )
    statements = InMemoryAuthenticatedStatementAdapter(
        api_key="test-key"
    )

    assert seed_p109_memory_adapters(
        quotes, statements
    ) is False


def test_p109_quote_has_fresh_observation():
    quote = build_p109_quote()

    assert quote.provenance.as_of is not None

    assert (
        quote.provenance.as_of
        == quote.provenance.retrieved_at
    )

    assert quote.provenance.as_of.utcoffset() is not None

    age = (
        datetime.now(UTC)
        - quote.provenance.as_of
    ).total_seconds()

    assert 0 <= age < 30

    module._validate_valuation_quote_freshness(quote)


def test_fixture_evidence_class_preserved():
    quote = build_p109_quote()
    statements = build_p109_statements()

    assert (
        quote.provenance.metadata["evidence_class"]
        == "test_fixture"
    )

    assert (
        statements.provenance.metadata["evidence_class"]
        == "test_fixture"
    )


def seed(quote):
    quotes = InMemoryAuthenticatedQuoteAdapter(
        api_key="test-key"
    )

    statements = InMemoryAuthenticatedStatementAdapter(
        api_key="test-key"
    )

    quotes.put(quote)
    statements.put(build_p109_statements())

    reset_market_quote_service_for_tests(
        MarketQuoteService(quotes)
    )

    reset_financial_statement_service_for_tests(
        FinancialStatementService(statements)
    )


def test_full_bundle_preserves_market_observation_date():
    quote = build_p109_quote()

    seed(quote)

    bundle = module.load_authenticated_valuation_bundle(
        P109_FIXTURE_TICKER,
        exchange="NYSE",
    )

    assert bundle.market_snapshot.as_of == (
        module._market_observation_date(quote)
    )


@pytest.mark.parametrize(
    "condition,expected",
    [
        ("missing", "missing required as_of"),
        ("stale", "stale"),
        ("naive", "timezone-aware"),
    ],
)
def test_full_bundle_rejects_invalid_observation(
    monkeypatch, condition, expected
):
    quote = build_p109_quote()

    seed(quote)

    if condition == "missing":
        observed = None

    elif condition == "stale":
        observed = (
            quote.provenance.as_of
            - timedelta(hours=2)
        )

    else:
        observed = (
            quote.provenance.as_of
            .replace(tzinfo=None)
        )

    invalid = replace(
        quote,
        provenance=replace(
            quote.provenance,
            as_of=observed,
        ),
    )

    # Simulate invalid evidence reaching the loader
    # despite upstream validation.
    monkeypatch.setattr(
        module,
        "_fetch_quote",
        lambda *args, **kwargs: invalid,
    )

    with pytest.raises(
        module.AuthenticatedValuationError,
        match=expected,
    ):
        module.load_authenticated_valuation_bundle(
            P109_FIXTURE_TICKER,
            exchange="NYSE",
        )


def test_zero_eps_is_not_replaced_by_nonzero_eps():
    assert module._first_available_number(
        0.0, 2.0
    ) == 0.0


def test_missing_basic_eps_can_use_diluted_eps():
    assert module._first_available_number(
        None, 2.0
    ) == 2.0
