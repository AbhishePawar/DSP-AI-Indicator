from hashlib import sha256

import pytest

from dsp_platform.research_retrieval import (
    financial_page_discovery as module,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
    SelectivePdfResult,
)


RAW = b"%PDF-test"

DIGEST = sha256(RAW).hexdigest()


def page(text, number=1):

    return ExtractedPdfPage(
        page_number=number,
        text=text,
        text_sha256=sha256(
            text.encode()
        ).hexdigest(),
        document_sha256=DIGEST,
        extraction_mode="plain",
    )


NUMBERS = (
    "\n100.00 90.00 200.00 "
    "180.00 300.00 270.00"
)


@pytest.mark.parametrize(
    "title,rows,expected,basis",
    [
        (
            "Consolidated Balance Sheet",
            "Total assets\nTotal liabilities\nBorrowings",
            "balance_sheet",
            "consolidated",
        ),
        (
            "Standalone Balance Sheet",
            "Share capital\nTotal assets\nBorrowings",
            "balance_sheet",
            "standalone",
        ),
        (
            "Statement of Financial Position",
            "Total assets\nCurrent assets\nBorrowings",
            "balance_sheet",
            "unknown",
        ),
        (
            "Consolidated Profit and Loss Account",
            "Interest earned\nOther income\nNet profit",
            "income_statement",
            "consolidated",
        ),
        (
            "Statement of Profit and Loss",
            "Revenue\nOther income\nNet profit",
            "income_statement",
            "unknown",
        ),
        (
            "Consolidated Cash Flow Statement",
            "Operating activities\nInvesting activities",
            "cash_flow",
            "consolidated",
        ),
        (
            "Statement of Cash Flows",
            "Operating activities\nFinancing activities",
            "cash_flow",
            "unknown",
        ),
        (
            "Portfolio of Investments",
            "ISIN\nMarket value\nNet assets",
            "fund_portfolio",
            "unknown",
        ),
        (
            "Net Distributable Cash Flows",
            "Cash flow\nDistribution\nInterest",
            "distribution",
            "unknown",
        ),
    ],
)
def test_statement_types(
    title, rows, expected, basis
):

    result = module.classify_financial_page(
        page(title + "\n" + rows + NUMBERS)
    )

    assert len(result) == 1

    assert result[0].statement_type == expected

    assert result[0].accounting_basis == basis


@pytest.mark.parametrize(
    "text",
    [
        "Table of Contents\nConsolidated Balance Sheet",
        "What's Inside\nCash Flow Statement",
        "Independent Auditor's Report\nBalance Sheet",
        "Notes to the Financial Statements\nBalance Sheet",
        "Balance Sheet\nNo financial values available",
        "Annual Report\nFinancial Performance",
    ],
)
def test_reject_non_statement_pages(text):

    assert not module.classify_financial_page(
        page(text)
    )


def test_ambiguous_accounting_basis():

    result = module.classify_financial_page(
        page(
            "Standalone and Consolidated Balance Sheet"
            "\nTotal assets\nTotal liabilities"
            + NUMBERS
        )
    )

    assert result[0].accounting_basis == (
        "ambiguous"
    )


def test_page_integrity():

    invalid = ExtractedPdfPage(
        page_number=1,
        text="Modified content",
        text_sha256="0" * 64,
        document_sha256=DIGEST,
        extraction_mode="plain",
    )

    with pytest.raises(ValueError):

        module.classify_financial_page(
            invalid
        )


def test_automatic_discovery(monkeypatch):

    texts = {
        2: (
            "Consolidated Balance Sheet"
            "\nTotal assets\nTotal liabilities"
            + NUMBERS
        ),
        5: (
            "Standalone Cash Flow Statement"
            "\nOperating activities\nInvesting activities"
            + NUMBERS
        ),
    }

    def fake_extract(
        raw, digest, pages, mode
    ):

        return SelectivePdfResult(
            document_sha256=digest,
            total_pdf_pages=6,
            pages=tuple(
                page(
                    texts.get(p, "Annual Report"),
                    p,
                )
                for p in pages
            ),
            unavailable_pages=(),
        )

    monkeypatch.setattr(
        module,
        "extract_selected_pages",
        fake_extract,
    )

    result = module.discover_financial_pages(
        RAW,
        DIGEST,
        max_scan_pages=6,
        batch_size=2,
    )

    assert result.scanned_pages == 6

    assert result.scan_complete is True

    assert {
        c.page_number
        for c in result.candidates
    } == {2, 5}

    assert result.authorized_for_valuation is False


@pytest.mark.parametrize(
    "kwargs",
    [
        {"max_scan_pages": 0},
        {"max_scan_pages": 2001},
        {"batch_size": 41},
        {"batch_size": True},
        {"deadline_seconds": 0},
        {"deadline_seconds": 601},
    ],
)
def test_invalid_limits(kwargs):

    with pytest.raises(ValueError):

        module.discover_financial_pages(
            RAW,
            DIGEST,
            **kwargs,
        )
