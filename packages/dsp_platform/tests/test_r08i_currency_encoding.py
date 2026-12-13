from dataclasses import replace
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.financial_currency_encoding import (
    CurrencyEncodingProfile,
    recover_encoded_units,
)

from dsp_platform.research_retrieval.financial_statement_context import (
    detect_statement_context,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


PROFILE = CurrencyEncodingProfile(
    document_sha256="a" * 64,
    currency="INR",
    glyphs=("C", "`"),
    review_reference="Synthetic reviewed fixture",
)

IDENTITY = {
    "symbol": "SYNTHETIC",
    "exchange": "NSE",
    "isin": "INE040A01034",
    "expected_currency": "INR",
    "source_url": "https://example.com/report.pdf",
}


def page(
    units,
    digest="a" * 64,
    title="Consolidated Balance Sheet",
):

    text = (
        title + "\n"
        + units + "\n"
        + "31 March 2026    31 March 2025\n"
        + "Total assets    100    90\n"
        + "Total liabilities    60    50\n"
        + "Share capital    40    40\n"
    )

    return ExtractedPdfPage(
        page_number=1,
        text=text,
        text_sha256=sha256(
            text.encode()
        ).hexdigest(),
        document_sha256=digest,
        extraction_mode="layout",
    )


@pytest.mark.parametrize(
    "units,scale",
    [
        ("(C in ‘000)", "thousand"),
        ("(` in ‘000)", "thousand"),
        ("(C in crore)", "crore"),
        ("(` crore)", "crore"),
        ("(C in '000)", "thousand"),
        ("(C in millions)", "million"),
    ],
)
def test_reviewed_currency_recovery(
    units, scale
):

    result = detect_statement_context(
        page(units),
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert result.context is not None

    assert result.context.currency == "INR"

    assert result.context.monetary_scale == scale

    assert result.unit_evidence == units

    assert result.authorized_for_valuation is False


def test_no_global_glyph_assumption():

    result = detect_statement_context(
        page("(C in crore)"),
        **IDENTITY,
    )

    assert result.context is None


def test_wrong_document_profile():

    result = detect_statement_context(
        page(
            "(C in crore)",
            digest="b" * 64,
        ),
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert result.context is None


def test_explicit_currency_conflict():

    result = detect_statement_context(
        page("USD million\n(C in crore)"),
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert result.context is None


def test_explicit_scale_conflict():

    result = detect_statement_context(
        page("INR million\n(C in crore)"),
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert result.context is None


def test_multiple_encoded_units():

    units, _ = recover_encoded_units(
        page("(C in crore)\n(C in ‘000)"),
        PROFILE,
    )

    assert units is None


def test_ambiguous_explicit_units_not_overridden():

    result = detect_statement_context(
        page(
            "INR crore\nINR million\n(C in crore)"
        ),
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert result.context is None


def test_original_evidence_preserved():

    extracted = page("(C in crore)")

    original = extracted.text

    result = detect_statement_context(
        extracted,
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert extracted.text == original

    assert result.context.text_sha256 == (
        extracted.text_sha256
    )


def test_tampered_page_rejected():

    extracted = replace(
        page("(C in crore)"),
        text_sha256="0" * 64,
    )

    units, _ = recover_encoded_units(
        extracted,
        PROFILE,
    )

    assert units is None


def test_standard_currency_still_supported():

    result = detect_statement_context(
        page("INR crore"),
        **IDENTITY,
    )

    assert result.context is not None


def test_supporting_schedule_blocked():

    result = detect_statement_context(
        page(
            "(C in crore)",
            title=(
                "Schedules to the "
                "Consolidated Balance Sheet"
            ),
        ),
        encoding_profile=PROFILE,
        **IDENTITY,
    )

    assert result.context is None
