from datetime import date
from decimal import Decimal
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.financial_statement_sections import (
    section_bounds,
    extract_section_totals,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    StatementContext,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


def fixture(text):

    digest = sha256(
        text.encode()
    ).hexdigest()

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
        statement_type="balance_sheet",
        periods=(
            date(2026, 3, 31),
            date(2025, 3, 31),
        ),
        monetary_scale="crore",
        document_sha256="a" * 64,
        physical_page=1,
        text_sha256=digest,
        source_url="https://example.com/report.pdf",
    )

    return page, context


@pytest.mark.parametrize(
    "heading",
    [
        "CAPITAL AND LIABILITIES",
        "CAPITAL & LIABILITIES",
        "EQUITY AND LIABILITIES",
        "EQUITY & LIABILITIES",
    ],
)
def test_section_specific_totals(heading):

    page, context = fixture(
        heading + "\n"
        "Capital    10    10\n"
        "Borrowings    90    80\n"
        "Total    100    90\n"
        "ASSETS\n"
        "Investments    100    90\n"
        "Total    100    90\n"
    )

    observations = extract_section_totals(
        page, context
    )

    assert len(observations) == 4

    assert {
        item.metric
        for item in observations
    } == {
        "total_assets",
        "total_capital_and_liabilities",
    }

    assert not any(
        item.metric == "total_liabilities"
        for item in observations
    )

    for item in observations:

        assert page.text[
            item.text_offset:
            item.text_offset + len(item.excerpt)
        ] == item.excerpt

        assert item.text_sha256 == (
            page.text_sha256
        )

        assert item.authorized_for_valuation is False


def test_missing_section_withheld():

    page, context = fixture(
        "ASSETS\n"
        "Total    100    90\n"
    )

    assert not extract_section_totals(
        page, context
    )


def test_duplicate_section_withheld():

    assert not section_bounds(
        "ASSETS\n"
        "Total    100    90\n"
        "ASSETS\n"
        "Total    200    180\n"
    )


def test_total_not_mislabeled_as_liabilities():

    page, context = fixture(
        "CAPITAL AND LIABILITIES\n"
        "Capital    10    10\n"
        "Total    100    90\n"
        "ASSETS\n"
        "Total    100    90\n"
    )

    result = extract_section_totals(
        page, context
    )

    assert any(
        item.metric == "total_assets"
        and item.normalized_value
            == Decimal("1000000000")
        for item in result
    )

    assert not any(
        item.metric == "total_liabilities"
        for item in result
    )

