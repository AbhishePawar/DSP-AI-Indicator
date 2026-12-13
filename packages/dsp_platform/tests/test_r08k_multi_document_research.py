from dataclasses import replace
from datetime import date
from decimal import Decimal

import pytest

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    merge_document_results,
)

from dsp_platform.research_retrieval.financial_document_pipeline import (
    DocumentPipelineResult,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricObservation,
)


PERIOD = date(2026, 3, 31)

IDENTITY = ResearchIdentity(
    symbol="SYNTHETIC",
    exchange="NSE",
    isin="INE040A01034",
    currency="INR",
    asset_class="equity",
    period_end=PERIOD,
    accounting_basis="consolidated",
)


def observation(
    metric,
    value,
    digest="a" * 64,
    source="https://example.com/report.pdf",
):

    value = Decimal(str(value))

    return MetricObservation(
        symbol=IDENTITY.symbol,
        exchange=IDENTITY.exchange,
        isin=IDENTITY.isin,
        metric=metric,
        period_end=PERIOD,
        accounting_basis="consolidated",
        reported_value=value,
        normalized_value=value,
        reported_unit="INR units",
        normalized_unit="INR",
        source_url=source,
        physical_page=1,
        document_sha256=digest,
        text_sha256="c" * 64,
        excerpt="synthetic fixture",
        text_offset=0,
    )


def document(*items):

    return DocumentPipelineResult(
        document_sha256=items[0].document_sha256,
        observations=tuple(items),
        missing_metrics=(),
        conflicting_keys=(),
        withheld_pages=(),
        unavailable_pages=(),
        resolved_pages=(1,),
    )


def coverage(result, metric):

    return next(
        item
        for item in result.coverage
        if item.metric == metric
    )


def test_complementary_documents():

    first = document(
        observation("revenue", 100)
    )

    second = document(
        observation(
            "net_profit",
            20,
            "b" * 64,
            "https://exchange.example/results.pdf",
        )
    )

    result = merge_document_results(
        IDENTITY,
        (first, second),
    )

    assert len(result.observations) == 2

    assert coverage(
        result, "revenue"
    ).value == Decimal("100")

    assert coverage(
        result, "net_profit"
    ).value == Decimal("20")


def test_multiple_document_agreement():

    first = document(
        observation("revenue", 100)
    )

    second = document(
        observation(
            "revenue",
            100,
            "b" * 64,
            "https://exchange.example/results.pdf",
        )
    )

    result = merge_document_results(
        IDENTITY,
        (first, second),
    )

    item = coverage(result, "revenue")

    assert item.status == (
        "multiple_documents_agree"
    )

    assert len(item.document_hashes) == 2

    assert item.financial_metrics_verified is False


def test_conflicting_documents():

    first = document(
        observation("revenue", 100)
    )

    second = document(
        observation(
            "revenue",
            105,
            "b" * 64,
        )
    )

    result = merge_document_results(
        IDENTITY,
        (first, second),
    )

    item = coverage(result, "revenue")

    assert item.status == "conflicting"

    assert item.value is None

    assert not result.observations


def test_missing_value_not_zero():

    result = merge_document_results(
        IDENTITY,
        (),
    )

    assert coverage(
        result, "revenue"
    ).value is None

    assert "revenue" in result.missing_metrics


def test_duplicate_document_not_independent():

    first = document(
        observation("revenue", 100)
    )

    second = document(
        observation(
            "revenue",
            100,
            source="https://mirror.example/report.pdf",
        )
    )

    result = merge_document_results(
        IDENTITY,
        (first, second),
    )

    assert coverage(
        result, "revenue"
    ).status == "single_document_candidate"


@pytest.mark.parametrize(
    "changes",
    [
        {"symbol": "OTHER"},
        {"exchange": "BSE"},
        {"isin": "INE009A01021"},
        {"accounting_basis": "standalone"},
        {"normalized_unit": "USD"},
        {"authorized_for_valuation": True},
        {"financial_metrics_verified": True},
        {"normalized_value": Decimal("NaN")},
        {"metric": "unsupported_metric"},
    ],
)
def test_invalid_context(changes):

    item = replace(
        observation("revenue", 100),
        **changes,
    )

    with pytest.raises(ValueError):

        merge_document_results(
            IDENTITY,
            (document(item),),
        )


def test_original_conflict_preserved():

    item = observation("revenue", 100)

    first = document(item)

    second = replace(
        document(
            observation(
                "revenue", 100, "b" * 64
            )
        ),
        observations=(),
        conflicting_keys=((
            IDENTITY.symbol,
            IDENTITY.exchange,
            IDENTITY.isin,
            IDENTITY.accounting_basis,
            PERIOD,
            "revenue",
        ),),
    )

    result = merge_document_results(
        IDENTITY,
        (first, second),
    )

    assert "revenue" in (
        result.conflicting_metrics
    )

    assert coverage(
        result, "revenue"
    ).value is None


def test_historical_period_not_current():

    item = replace(
        observation("revenue", 100),
        period_end=date(2025, 3, 31),
    )

    result = merge_document_results(
        IDENTITY,
        (document(item),),
    )

    assert "revenue" in result.missing_metrics


@pytest.mark.parametrize(
    "asset,subtype,metric",
    [
        ("equity", "bank", "deposits"),
        ("equity", "nbfc", "aum"),
        ("equity", "reit", "occupancy"),
        ("equity", "invit", "distribution_per_unit"),
        ("fund", None, "nav"),
        ("etf", None, "tracking_error"),
        ("fixed_income", None, "coupon"),
    ],
)
def test_asset_specific_coverage(
    asset, subtype, metric
):

    identity = replace(
        IDENTITY,
        asset_class=asset,
        subtype=subtype,
    )

    result = merge_document_results(
        identity,
        (),
    )

    assert metric in result.missing_metrics


def test_no_automatic_authorization():

    result = merge_document_results(
        IDENTITY,
        (
            document(
                observation("revenue", 100)
            ),
        ),
    )

    assert result.financial_metrics_verified is False

    assert result.authorized_for_valuation is False

    assert result.authorized_for_customer_display is False
