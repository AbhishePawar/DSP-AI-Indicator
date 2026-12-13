from datetime import date
from decimal import Decimal

import pytest

from dsp_platform.research_retrieval.financial_layout_panels import (
    PanelRow,
    split_panel_rows,
    resolve_periods,
    resolve_units,
    parse_number,
    extract_row,
)


def rows(*lines):

    return tuple(
        PanelRow("left", line, 0)
        for line in lines
    )


def test_numeric_dates():

    result = resolve_periods(
        rows("31.03.2026     31.03.2025")
    )

    assert result == (
        date(2026, 3, 31),
        date(2025, 3, 31),
    )


def test_fiscal_year_headers():

    result = resolve_periods(rows(
        "for the year ended 31st March 2026",
        "Year  2025-26  2024-25",
    ))

    assert result == (
        date(2026, 3, 31),
        date(2025, 3, 31),
    )


def test_fiscal_year_without_anchor():

    assert resolve_periods(
        rows("Year 2025-26 2024-25")
    ) is None


def test_reverse_periods_rejected():

    assert resolve_periods(
        rows("31.03.2025  31.03.2026")
    ) is None


def test_conflicting_periods():

    assert resolve_periods(rows(
        "31.03.2026  31.03.2025",
        "31.03.2025  31.03.2024",
    )) is None


def test_native_currency():

    assert resolve_units(
        rows("(₹ in Crores)")
    ) == ("INR", "crore")


def test_unreviewed_glyph():

    assert resolve_units(
        rows("(` in Crores)")
    ) is None


def test_reviewed_glyph():

    assert resolve_units(
        rows("(` in Crores)"),
        reviewed_glyphs=("`",),
    ) == ("INR", "crore")


def test_conflicting_units():

    assert resolve_units(rows(
        "(₹ in Crores)",
        "(₹ in Lakhs)",
    )) is None


@pytest.mark.parametrize(
    "text,expected",
    [
        ("34,534.49", "34534.49"),
        ("(1,334.07)", "-1334.07"),
        ("0.00", "0.00"),
        ("-100.25", "-100.25"),
    ],
)
def test_numbers(text, expected):

    assert parse_number(text) == Decimal(expected)


@pytest.mark.parametrize(
    "text",
    [
        "-",
        "NaN",
        "1,2,3",
        "(100",
        "100)",
        "16, 991. 68",
    ],
)
def test_invalid_numbers(text):

    with pytest.raises(ValueError):

        parse_number(text)


def test_two_panel_offsets():

    text = (
        "Consolidated Balance Sheet".ljust(80)
        + "Consolidated Balance Sheet (Contd.)\n"
        + "TOTAL ASSETS  100  90".ljust(80)
        + "TOTAL LIABILITIES  40  35\n"
    )

    result = split_panel_rows(text)

    assert any(
        row.panel == "right"
        and row.text.startswith("TOTAL LIABILITIES")
        for row in result
    )

    for row in result:

        assert text[
            row.offset:row.offset + len(row.text)
        ] == row.text


def test_single_panel_not_split():

    assert not split_panel_rows(
        "Consolidated Balance Sheet\n"
        "Total assets  100  90"
    )


def test_exact_label():

    match = extract_row(
        rows("TOTAL ASSETS  100.00  90.00"),
        "Total assets",
    )

    assert match[1] == (
        Decimal("100"),
        Decimal("90"),
    )


def test_conflicting_rows():

    assert extract_row(
        rows(
            "Borrowings  100  90",
            "Borrowings  50  40",
        ),
        "Borrowings",
    ) is None
