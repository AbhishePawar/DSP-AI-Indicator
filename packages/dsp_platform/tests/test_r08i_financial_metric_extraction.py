from dataclasses import replace
from datetime import date
from decimal import Decimal
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.financial_metric_extraction import (
    StatementContext,
    MetricRule,
    extract_financial_metrics,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


def fixture(
    text,
    statement="balance_sheet",
    scale="crore",
):

    digest = sha256(text.encode()).hexdigest()

    page = ExtractedPdfPage(
        page_number=1,
        text=text,
        text_sha256=digest,
        document_sha256="a" * 64,
        extraction_mode="layout",
    )

    context = StatementContext(
        symbol="SYNTHETIC",
        exchange="NSE",
        isin="INE040A01034",
        currency="INR",
        accounting_basis="consolidated",
        statement_type=statement,
        periods=(
            date(2026, 3, 31),
            date(2025, 3, 31),
        ),
        monetary_scale=scale,
        document_sha256="a" * 64,
        physical_page=1,
        text_sha256=digest,
        source_url="https://example.com/report.pdf",
    )

    return page, context


@pytest.mark.parametrize(
    "scale,multiplier",
    [
        ("units", 1),
        ("thousand", 1000),
        ("lakh", 100000),
        ("million", 1000000),
        ("crore", 10000000),
        ("billion", 1000000000),
    ],
)
def test_monetary_normalization(
    scale,
    multiplier,
):

    page, context = fixture(
        "Total assets    100.25    90.50",
        scale=scale,
    )

    rule = MetricRule(
        "total_assets",
        "balance_sheet",
        ("Total assets",),
        False,
    )

    result = extract_financial_metrics(
        page, context, (rule,)
    )

    assert len(result.observations) == 2

    assert result.observations[0].normalized_value == (
        Decimal("100.25") * multiplier
    )

    assert result.observations[1].period_end == (
        date(2025, 3, 31)
    )

    assert result.authorized_for_valuation is False


@pytest.mark.parametrize(
    "statement,label,metric",
    [
        ("income_statement", "Revenue", "revenue"),
        ("balance_sheet", "Deposits", "deposits"),
        ("balance_sheet", "Borrowings", "total_debt"),
        ("cash_flow", "Operating cash flow", "operating_cash_flow"),
        ("distribution", "Distributable cash flow", "dcf_available"),
        ("fund_portfolio", "Net assets", "aum"),
    ],
)
def test_configurable_metric_mapping(
    statement, label, metric
):

    page, context = fixture(
        f"{label}    100    90",
        statement=statement,
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                metric,
                statement,
                (label,),
                False,
            ),
        ),
    )

    assert len(result.observations) == 2

    assert result.observations[0].metric == metric


@pytest.mark.parametrize(
    "value_type,unit",
    [
        ("per_share", "INR/share"),
        ("per_unit", "INR/unit"),
        ("percentage", "%"),
    ],
)
def test_non_monetary_scaling(
    value_type, unit
):

    page, context = fixture(
        "Metric value    12.50    11.20"
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                "metric",
                "balance_sheet",
                ("Metric value",),
                False,
                value_type,
            ),
        ),
    )

    assert result.observations[0].normalized_value == (
        Decimal("12.50")
    )

    assert result.observations[0].normalized_unit == unit


def test_alternative_labels():

    page, context = fixture(
        "Revenue from operations    100    90",
        statement="income_statement",
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                "revenue",
                "income_statement",
                (
                    "Revenue",
                    "Revenue from operations",
                ),
                False,
            ),
        ),
    )

    assert len(result.observations) == 2


def test_conflicting_aliases():

    page, context = fixture(
        "Revenue    100    90\n"
        "Revenue from operations    95    85",
        statement="income_statement",
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                "revenue",
                "income_statement",
                (
                    "Revenue",
                    "Revenue from operations",
                ),
                False,
            ),
        ),
    )

    assert result.conflicting_metrics == ("revenue",)

    assert not result.observations


def test_missing_metric_is_not_zero():

    page, context = fixture(
        "Total assets    100    90"
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                "total_debt",
                "balance_sheet",
                ("Borrowings",),
                False,
            ),
        ),
    )

    assert result.missing_metrics == ("total_debt",)

    assert not result.observations


def test_statement_type_isolation():

    page, context = fixture(
        "Revenue    100    90"
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                "revenue",
                "income_statement",
                ("Revenue",),
                False,
            ),
        ),
    )

    assert not result.observations


@pytest.mark.parametrize(
    "changes",
    [
        {"accounting_basis": "unknown"},
        {"accounting_basis": "ambiguous"},
        {"monetary_scale": "unknown"},
        {"physical_page": 2},
        {"text_sha256": "0" * 64},
        {"document_sha256": "0" * 64},
        {"currency": "unknown"},
    ],
)
def test_invalid_context(changes):

    page, context = fixture(
        "Total assets    100    90"
    )

    context = replace(context, **changes)

    with pytest.raises(ValueError):

        extract_financial_metrics(
            page,
            context,
            (
                MetricRule(
                    "total_assets",
                    "balance_sheet",
                    ("Total assets",),
                    False,
                ),
            ),
        )


def test_provenance_preserved():

    page, context = fixture(
        "Borrowings    100    90"
    )

    result = extract_financial_metrics(
        page,
        context,
        (
            MetricRule(
                "borrowings",
                "balance_sheet",
                ("Borrowings",),
                False,
            ),
        ),
    )

    item = result.observations[0]

    assert item.document_sha256 == (
        context.document_sha256
    )

    assert item.text_sha256 == context.text_sha256

    assert item.source_url == context.source_url

    assert page.text[
        item.text_offset:
        item.text_offset + len(item.excerpt)
    ] == item.excerpt

    assert item.financial_metrics_verified is False

    assert item.authorized_for_valuation is False

