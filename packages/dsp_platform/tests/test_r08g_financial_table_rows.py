from decimal import Decimal
import pytest

from dsp_platform.research_retrieval.financial_table_rows import (
    extract_two_period_row,
)


@pytest.mark.parametrize(
    "line,label,mode,expected",
    [
        (
            "Revenue    13    1,25,000.50    100,000.25",
            "Revenue", True,
            ("125000.50", "100000.25"),
        ),
        (
            "Employees stock options  /  units outstanding"
            "    18 (4)    4,545.11    3,805.19",
            "Employees stock options / units outstanding",
            True,
            ("4545.11", "3805.19"),
        ),
        (
            "Net cash flow from  /  (used in) investing activities"
            "    6,362.72    (3,850.64)",
            "Net cash flow from / (used in) investing activities",
            False,
            ("6362.72", "-3850.64"),
        ),
        (
            "Minority interest    2A    22,384.96    16,359.04",
            "Minority interest", None,
            ("22384.96", "16359.04"),
        ),
        (
            "Revenue    100    90",
            "Revenue", False,
            ("100", "90"),
        ),
        (
            "Purchase of fixed assets    (300)    (250)",
            "Purchase of fixed assets", None,
            ("-300", "-250"),
        ),
        (
            "Revenue    100    90    80",
            "Revenue", True,
            ("90", "80"),
        ),
        (
            "Revenue    18 (4)    100    90",
            "Revenue", None,
            ("100", "90"),
        ),
    ],
)
def test_valid_row(line, label, mode, expected):

    row = extract_two_period_row(
        line,
        label,
        has_schedule=mode,
    )

    assert row is not None

    assert row.values == tuple(
        Decimal(x) for x in expected
    )

    assert row.excerpt == line


@pytest.mark.parametrize(
    "line,mode",
    [
        ("Revenue    -    100", None),
        ("Revenue    100    -", None),
        ("Revenue    1,2,3    100", None),
        ("Other revenue    100    90", None),
        (
            "Revenue    100    90\nRevenue    110    95",
            None,
        ),
        ("Revenue    100    90    80", None),
        ("Revenue    100    90    80", False),
        ("Revenue    13    100    90", None),
        ("Revenue    13    100    90", False),
        ("Revenue    100    90", True),
        ("Revenue    unknown    100    90", True),
        ("Revenue    18 (4)    100    90", False),
        ("Revenue    1    2    100    90", True),
    ],
)
def test_invalid_row(line, mode):

    assert extract_two_period_row(
        line,
        "Revenue",
        has_schedule=mode,
    ) is None


def test_excerpt_integrity():

    text = (
        "Header\n"
        "Employees stock options  /  units outstanding"
        "    18 (4)    100    90\n"
        "Footer"
    )

    row = extract_two_period_row(
        text,
        "Employees stock options / units outstanding",
        has_schedule=True,
    )

    assert row is not None

    assert text[
        row.offset:
        row.offset + len(row.excerpt)
    ] == row.excerpt


def test_invalid_schedule_mode():

    with pytest.raises(ValueError):

        extract_two_period_row(
            "Revenue    100    90",
            "Revenue",
            has_schedule="yes",
        )
