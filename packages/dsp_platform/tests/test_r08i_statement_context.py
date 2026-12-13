from datetime import date
from decimal import Decimal
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.financial_statement_context import (
    detect_statement_context,
    detect_periods,
    detect_units,
    extract_with_detected_context,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricRule,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


IDENTITY = {
    "symbol": "SYNTHETIC",
    "exchange": "NSE",
    "isin": "INE040A01034",
    "expected_currency": "INR",
    "source_url": "https://example.com/report.pdf",
}


def make_page(
    units="INR crore",
    dates="31 March 2026    31 March 2025",
    title="Consolidated Balance Sheet",
):

    text = (
        f"{title}\n"
        f"{units}\n"
        f"{dates}\n"
        "Total assets    100    90\n"
        "Total liabilities    60    50\n"
        "Share capital    40    40\n"
    )

    return ExtractedPdfPage(
        page_number=1,
        text=text,
        text_sha256=sha256(
            text.encode()
        ).hexdigest(),
        document_sha256="a" * 64,
        extraction_mode="layout",
    )


@pytest.mark.parametrize(
    "units,scale",
    [
        ("INR crore", "crore"),
        ("Rs. in thousands", "thousand"),
        ("₹ in lakhs", "lakh"),
        ("INR millions", "million"),
        ("INR billions", "billion"),
        ("INR units", "units"),
        ("Rs in lacs", "lakh"),
    ],
)
def test_reporting_units(units, scale):

    result = detect_statement_context(
        make_page(units=units),
        **IDENTITY,
    )

    assert result.context is not None

    assert result.context.monetary_scale == scale

    assert result.authorized_for_valuation is False


@pytest.mark.parametrize(
    "dates",
    [
        "31 March 2026    31 March 2025",
        "March 31, 2026    March 31, 2025",
        "31 Mar 2026 | 31 Mar 2025",
        "2026-03-31    2025-03-31",
    ],
)
def test_period_formats(dates):

    result = detect_statement_context(
        make_page(dates=dates),
        **IDENTITY,
    )

    assert result.context.periods == (
        date(2026, 3, 31),
        date(2025, 3, 31),
    )


def test_preserve_reverse_column_order():

    result = detect_statement_context(
        make_page(
            dates="31 March 2025    31 March 2026"
        ),
        **IDENTITY,
    )

    assert result.context.periods[0] == (
        date(2025, 3, 31)
    )


@pytest.mark.parametrize(
    "units",
    [
        "",
        "Amount in crore",
        "INR crore and INR million",
        "USD million",
    ],
)
def test_unresolved_or_conflicting_units(units):

    result = detect_statement_context(
        make_page(units=units),
        **IDENTITY,
    )

    assert result.context is None

    assert result.status == "unresolved"


@pytest.mark.parametrize(
    "dates",
    [
        "",
        "FY2026    FY2025",
        "31 February 2026    31 March 2025",
        "31 March 2026    31 March 2026",
        "From 1 April 2025 to 31 March 2026",
    ],
)
def test_unresolved_periods(dates):

    result = detect_statement_context(
        make_page(dates=dates),
        **IDENTITY,
    )

    assert result.context is None


def test_conflicting_period_headers():

    periods, _ = detect_periods([
        "31 March 2026    31 March 2025",
        "31 December 2026    31 December 2025",
    ])

    assert periods is None


def test_standalone_context():

    result = detect_statement_context(
        make_page(
            title="Standalone Balance Sheet"
        ),
        **IDENTITY,
    )

    assert result.context.accounting_basis == (
        "standalone"
    )


def test_unknown_basis_blocked():

    result = detect_statement_context(
        make_page(title="Balance Sheet"),
        **IDENTITY,
    )

    assert result.context is None


def test_integrated_extraction():

    detected, result = (
        extract_with_detected_context(
            make_page(),
            (
                MetricRule(
                    "total_assets",
                    "balance_sheet",
                    ("Total assets",),
                    False,
                ),
            ),
            **IDENTITY,
        )
    )

    assert detected.context is not None

    assert len(result.observations) == 2

    assert result.observations[0].normalized_value == (
        Decimal("1000000000")
    )

    assert result.authorized_for_valuation is False


def test_unresolved_context_blocks_extraction():

    detected, result = (
        extract_with_detected_context(
            make_page(units=""),
            (
                MetricRule(
                    "total_assets",
                    "balance_sheet",
                    ("Total assets",),
                    False,
                ),
            ),
            **IDENTITY,
        )
    )

    assert detected.context is None

    assert result is None
