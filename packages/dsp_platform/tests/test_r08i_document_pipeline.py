from datetime import date
from decimal import Decimal
from hashlib import sha256
from dataclasses import replace

import pytest

from dsp_platform.research_retrieval.financial_document_pipeline import (
    process_financial_pages,
    reconcile_observations,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


DIGEST = "a" * 64

IDENTITY = {
    "document_sha256": DIGEST,
    "symbol": "SYNTHETIC",
    "exchange": "NSE",
    "isin": "INE040A01034",
    "currency": "INR",
    "asset_class": "equity",
    "source_url": "https://example.com/report.pdf",
    "period_end": date(2026, 3, 31),
}


def page(
    value="100",
    basis="Consolidated",
    number=1,
    units="INR crore",
    dates="31 March 2026    31 March 2025",
):

    text = (
        f"{basis} Balance Sheet\n"
        f"{units}\n"
        f"{dates}\n"
        f"Total assets    {value}    90\n"
        "Total liabilities    60    50\n"
        "Total equity    40    40\n"
    )

    return ExtractedPdfPage(
        page_number=number,
        text=text,
        text_sha256=sha256(
            text.encode()
        ).hexdigest(),
        document_sha256=DIGEST,
        extraction_mode="layout",
    )


def test_integrated_extraction():

    result = process_financial_pages(
        (page(),),
        **IDENTITY,
    )

    assert len(result.observations) == 6

    assert result.resolved_pages == (1,)

    assert result.authorized_for_valuation is False


def test_accounting_basis_isolation():

    result = process_financial_pages(
        (
            page(),
            page(
                value="200",
                basis="Standalone",
                number=2,
            ),
        ),
        **IDENTITY,
    )

    assert len(result.observations) == 6

    assert all(
        item.accounting_basis == "consolidated"
        for item in result.observations
    )

    assert len(result.withheld_pages) == 1


def test_unresolved_units_withheld():

    result = process_financial_pages(
        (page(units="unknown"),),
        **IDENTITY,
    )

    assert not result.observations

    assert result.withheld_pages

    assert "total_assets" in result.missing_metrics


def test_missing_metric_not_zero():

    result = process_financial_pages(
        (page(),),
        **IDENTITY,
    )

    assert "borrowings" in result.missing_metrics

    assert not any(
        item.metric == "borrowings"
        for item in result.observations
    )


def test_conflicting_pages():

    result = process_financial_pages(
        (
            page("100", number=1),
            page("105", number=2),
        ),
        **IDENTITY,
    )

    assert result.conflicting_keys

    assert not any(
        item.metric == "total_assets"
        and item.period_end == date(2026, 3, 31)
        for item in result.observations
    )

    assert "total_assets" in result.missing_metrics


def test_corroborating_pages_retained():

    result = process_financial_pages(
        (
            page("100", number=1),
            page("100", number=2),
        ),
        **IDENTITY,
    )

    assert not result.conflicting_keys

    assert len(result.observations) == 12


def test_exact_duplicates_removed():

    original = page()

    result = process_financial_pages(
        (original, original),
        **IDENTITY,
    )

    assert len(result.observations) == 6


def test_period_mismatch_withheld():

    result = process_financial_pages(
        (
            page(
                dates=(
                    "31 March 2024    "
                    "31 March 2023"
                ),
            ),
        ),
        **IDENTITY,
    )

    assert not result.observations

    assert result.withheld_pages


def test_original_document_mismatch():

    with pytest.raises(ValueError):

        process_financial_pages(
            (
                replace(
                    page(),
                    document_sha256="b" * 64,
                ),
            ),
            **IDENTITY,
        )


def test_empty_document_result():

    result = process_financial_pages(
        (),
        **IDENTITY,
    )

    assert not result.observations

    assert result.missing_metrics


def test_reporting_units_normalized():

    result = process_financial_pages(
        (page(),),
        **IDENTITY,
    )

    item = next(
        item
        for item in result.observations
        if item.metric == "total_assets"
        and item.period_end == date(2026, 3, 31)
    )

    assert item.normalized_value == Decimal(
        "1000000000"
    )


def test_authorized_observation_rejected():

    result = process_financial_pages(
        (page(),),
        **IDENTITY,
    )

    invalid = replace(
        result.observations[0],
        authorized_for_valuation=True,
    )

    with pytest.raises(ValueError):

        reconcile_observations((invalid,))


def test_unavailable_pages_preserved():

    result = process_financial_pages(
        (page(),),
        unavailable_pages=(2, 3),
        **IDENTITY,
    )

    assert result.unavailable_pages == (2, 3)


def test_evidence_locations_preserved():

    original = page()

    result = process_financial_pages(
        (original,),
        **IDENTITY,
    )

    for item in result.observations:

        assert original.text[
            item.text_offset:
            item.text_offset + len(item.excerpt)
        ] == item.excerpt

        assert item.document_sha256 == DIGEST

        assert item.financial_metrics_verified is False

        assert item.authorized_for_valuation is False

