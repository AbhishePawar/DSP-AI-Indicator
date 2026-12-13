
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.financial_page_discovery import (
    classify_financial_page,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


def classify(text):

    return classify_financial_page(
        ExtractedPdfPage(
            page_number=1,
            text=text,
            text_sha256=sha256(
                text.encode()
            ).hexdigest(),
            document_sha256="a" * 64,
            extraction_mode="plain",
        )
    )


@pytest.mark.parametrize(
    "title,rows,statement",
    [
        (
            "Standalone Balance Sheet",
            "Capital & liabilities\nBorrowings\nAdvances",
            "balance_sheet",
        ),
        (
            "Standalone Profit & Loss Account",
            "Interest earned\nInterest expended\nNet profit",
            "income_statement",
        ),
        (
            "Standalone Cash Flow Statement",
            "Operating activities\nInvesting activities\n"
            "Financing activities",
            "cash_flow",
        ),
        (
            "Standalone Statement of Financial Position",
            "Equity and liabilities\nFixed assets\nBorrowings",
            "balance_sheet",
        ),
        (
            "Standalone Statement of Assets and Liabilities",
            "Total assets\nOther liabilities\nInvestments",
            "balance_sheet",
        ),
        (
            "Standalone Statement of Profit & Loss",
            "Total income\nTotal expenditure\nNet profit",
            "income_statement",
        ),
        (
            "Standalone Statement of Cashflows",
            "Cash generated from operations\n"
            "Cash used in investing\n"
            "Cash used in financing",
            "cash_flow",
        ),
    ],
)
def test_integer_financial_statements(
    title,
    rows,
    statement,
):

    text = (
        title
        + "\n"
        + rows
        + "\n1,00,000 90,000 200,000 "
          "180,000 30,000 27,000"
    )

    result = classify(text)

    assert any(
        item.statement_type == statement
        and item.accounting_basis == "standalone"
        for item in result
    )


@pytest.mark.parametrize(
    "numbers",
    [
        "100 90 200 180 300 270",
        "100.50 90.50 200.50 180.50 300.50 270.50",
        "1,00,000 90,000 2,00,000 1,80,000 300 270",
        "(100) (90) 200 180 300 270",
    ],
)
def test_numeric_formats(numbers):

    result = classify(
        "Consolidated Balance Sheet\n"
        "Total assets\nTotal liabilities\n"
        + numbers
    )

    assert result

    assert result[0].accounting_basis == (
        "consolidated"
    )


@pytest.mark.parametrize(
    "title",
    [
        "Table of Contents",
        "What's Inside",
        "Independent Auditor's Report",
        "Notes to the Financial Statements",
    ],
)
def test_navigation_pages_remain_excluded(title):

    assert not classify(
        title
        + "\nBalance Sheet\n"
        "Total assets\nTotal liabilities\n"
        "100 200 300 400 500 600"
    )


def test_unknown_basis_not_inferred():

    result = classify(
        "Balance Sheet\n"
        "Total assets\nTotal liabilities\n"
        "100 200 300 400 500 600"
    )

    assert result

    assert result[0].accounting_basis == "unknown"

