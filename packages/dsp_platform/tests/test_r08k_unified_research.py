from datetime import date
from decimal import Decimal
from dataclasses import replace

import pytest

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    merge_document_results,
)

from dsp_platform.research_retrieval.structured_financial_normalization import (
    StructuredCandidate,
)

from dsp_platform.research_retrieval.unified_financial_research import (
    unify_financial_research,
    preferred_sources,
)


END = date(2025, 3, 31)
START = date(2024, 4, 1)

IDENTITY = ResearchIdentity(
    symbol="INFY",
    exchange="NSE",
    isin="INE009A01021",
    currency="INR",
    asset_class="equity",
    period_end=END,
    accounting_basis="consolidated",
)


def candidate(**changes):

    item = StructuredCandidate(
        symbol="INFY",
        metric="revenue",
        value=Decimal("19277000000"),
        unit="USD",
        taxonomy="ifrs-full",
        original_concept="RevenueFromContractsWithCustomers",
        period_start=START,
        period_end=END,
        source_url=(
            "https://data.sec.gov/api/xbrl/"
            "companyfacts/CIK0001067491.json"
        ),
        document_sha256="a" * 64,
        accession="0000950170-25-091925",
        filed=date(2025, 7, 1),
    )

    return replace(item, **changes)


def research(*items):

    documents = merge_document_results(
        IDENTITY,
        (),
    )

    return unify_financial_research(
        IDENTITY,
        documents,
        tuple(items),
        period_start=START,
    )


def test_alternative_context_retained():

    result = research(candidate())

    assert len(result.structured_contexts) == 1

    assert result.status == "partial_candidates"

    assert "different_reporting_currency" in (
        result.structured_limitations
    )


def test_unknown_basis_not_promoted():

    result = research(candidate(unit="INR"))

    assert "accounting_basis_unresolved" in (
        result.structured_limitations
    )

    assert any(
        item.metric == "revenue"
        for item in result.recovery_requirements
    )


def test_historical_period_excluded():

    result = research(candidate(
        period_end=date(2024, 3, 31),
    ))

    assert not result.structured_contexts

    assert "historical_period_excluded" in (
        result.structured_limitations
    )


def test_duration_mismatch():

    result = research(candidate(
        period_start=date(2025, 1, 1),
    ))

    assert not result.structured_contexts

    assert "different_reporting_duration" in (
        result.structured_limitations
    )


def test_mixed_security_rejected():

    with pytest.raises(ValueError):

        research(candidate(symbol="TCS"))


def test_authorized_candidate_rejected():

    with pytest.raises(ValueError):

        research(candidate(
            authorized_for_valuation=True,
        ))


def test_missing_metrics_create_recovery():

    result = research()

    assert result.recovery_requirements

    assert result.status == "unavailable"


def test_conflicting_structured_values():

    result = research(
        candidate(),
        candidate(value=Decimal("999")),
    )

    assert result.structured_contexts[0][
        "status"
    ] == "conflicting"

    assert result.structured_contexts[0][
        "value"
    ] is None


def test_different_currency_isolated():

    result = research(
        candidate(),
        candidate(unit="INR"),
    )

    assert len(result.structured_contexts) == 2


def test_different_taxonomies_isolated():

    result = research(
        candidate(),
        candidate(taxonomy="us-gaap"),
    )

    assert len(result.structured_contexts) == 2


@pytest.mark.parametrize(
    "asset,subtype,metric,expected",
    [
        ("fund", None, "nav", "amfi"),
        ("etf", None, "nav", "amfi"),
        ("equity", "bank", "gross_npa_ratio",
         "regulatory_disclosure"),
        ("equity", "reit", "occupancy",
         "trust_disclosure"),
        ("equity", "invit", "distribution_per_unit",
         "trust_disclosure"),
        ("fixed_income", None, "coupon",
         "issuer_disclosure"),
        ("equity", None, "revenue",
         "issuer_annual_report"),
    ],
)
def test_source_routing(asset, subtype, metric, expected):

    identity = replace(
        IDENTITY,
        asset_class=asset,
        subtype=subtype,
    )

    assert preferred_sources(
        identity, metric
    )[0] == expected


def test_authorization_remains_false():

    result = research(candidate())

    assert not result.authorized_for_valuation

    assert not result.financial_metrics_verified

    assert not result.authorized_for_customer_display
