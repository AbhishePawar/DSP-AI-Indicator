"""Extract financial rows from side-by-side PDF layouts.

All extracted values remain financial candidates.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from hashlib import sha256
import re


TITLE = re.compile(
    r"(?i)\b(?:consolidated|standalone)\s+"
    r"(?:balance sheet|"
    r"statement of profit and loss|"
    r"statement of cash flows)\b"
)

DATE_PATTERN = re.compile(
    r"\b(\d{2})[./](\d{2})[./](20\d{2})\b"
)

FY_PATTERN = re.compile(
    r"\b(20\d{2})[-–](\d{2})\b"
)

END_PATTERN = re.compile(
    r"(?i)(?:as at|year ended)\s+"
    r"(\d{1,2})(?:st|nd|rd|th)?\s+"
    r"(January|February|March|April|May|June|July|"
    r"August|September|October|November|December)"
    r"\s+(20\d{2})"
)

NUMBER = re.compile(
    r"(?:\(\s*|\-)?"
    r"(?:\d{1,3}(?:,\d{3})+|\d+)"
    r"(?:\.\d+)?"
    r"(?:\s*\))?"
)

MONTHS = {
    name: index
    for index, name in enumerate(
        (
            "January", "February", "March",
            "April", "May", "June",
            "July", "August", "September",
            "October", "November", "December",
        ),
        1,
    )
}


@dataclass(frozen=True, slots=True)
class PanelRow:

    panel: str
    text: str
    offset: int


@dataclass(frozen=True, slots=True)
class LayoutCandidate:

    metric: str
    value: Decimal
    period_end: date
    currency: str
    scale: str
    accounting_basis: str
    physical_page: int
    panel: str
    excerpt: str
    text_offset: int
    document_sha256: str
    text_sha256: str
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False


def normalize(value):

    return " ".join(
        value.casefold().split()
    )


def split_panel_rows(text):

    if (
        not isinstance(text, str)
        or not text
        or len(text) > 150000
    ):
        raise ValueError("Invalid statement text")

    lines = text.splitlines(keepends=True)

    boundary = None

    for line in lines[:10]:

        titles = list(TITLE.finditer(line))

        if len(titles) != 2:
            continue

        if (
            normalize(titles[0].group())
            != normalize(titles[1].group())
        ):
            continue

        left_end = titles[0].end()
        right_start = titles[1].start()

        if right_start - left_end < 40:
            continue

        boundary = right_start

        break

    if boundary is None:

        return ()

    rows = []
    offset = 0

    for line in lines:

        raw = line.rstrip("\r\n")

        if len(raw) <= boundary:

            parts = (("left", raw, 0),)

        else:

            # Use the whitespace gutter nearest
            # the detected second-panel heading.
            gaps = [
                match
                for match in re.finditer(
                    r" {3,}", raw
                )
                if match.start() <= boundary + 10
                and match.end() >= boundary - 10
            ]

            if not gaps:

                # A row crossing the panel boundary
                # without a usable gutter is ambiguous.
                offset += len(line)

                continue

            gap = min(
                gaps,
                key=lambda item: abs(
                    item.end() - boundary
                ),
            )

            parts = (
                (
                    "left",
                    raw[:gap.start()],
                    0,
                ),
                (
                    "right",
                    raw[gap.end():],
                    gap.end(),
                ),
            )

        for panel, part, start in parts:

            stripped = part.strip()

            if not stripped:
                continue

            leading = (
                len(part) - len(part.lstrip())
            )

            position = offset + start + leading

            assert text[
                position:position + len(stripped)
            ] == stripped

            rows.append(
                PanelRow(
                    panel,
                    stripped,
                    position,
                )
            )

        offset += len(line)

    return tuple(rows)


def resolve_periods(rows):

    headers = tuple(
        row.text for row in rows[:15]
    )

    periods = set()

    for line in headers:

        matches = DATE_PATTERN.findall(line)

        if len(matches) == 2:

            try:

                pair = tuple(
                    date(int(year), int(month), int(day))
                    for day, month, year in matches
                )

            except ValueError:

                continue

            periods.add(pair)

    explicit = set()

    for line in headers:

        for day, month, year in END_PATTERN.findall(line):

            try:

                explicit.add(
                    date(
                        int(year),
                        MONTHS[month.title()],
                        int(day),
                    )
                )

            except ValueError:

                continue

    # Fiscal-year labels require an explicit
    # year-ending date from the statement.
    if len(explicit) == 1:

        end = next(iter(explicit))

        for line in headers:

            matches = FY_PATTERN.findall(line)

            if len(matches) != 2:
                continue

            resolved = []

            for start, suffix in matches:

                year = int(start) + 1

                if year % 100 != int(suffix):

                    resolved = []

                    break

                try:

                    resolved.append(
                        date(
                            year,
                            end.month,
                            end.day,
                        )
                    )

                except ValueError:

                    resolved = []

                    break

            if (
                len(resolved) == 2
                and resolved[0] == end
            ):

                periods.add(tuple(resolved))

    if len(periods) != 1:

        return None

    pair = next(iter(periods))

    if pair[0] <= pair[1]:

        return None

    if explicit and pair[0] not in explicit:

        return None

    return pair


def resolve_units(rows, *, reviewed_glyphs=()):

    symbols = {"₹", "INR", "Rs.", "Rs"}

    symbols.update(reviewed_glyphs)

    units = set()

    for row in rows[:15]:

        for symbol in symbols:

            pattern = (
                r"\(\s*"
                + re.escape(symbol)
                + r"\s+in\s+"
                r"(crores?|lakhs?|thousands?|millions?)"
                r"\s*\)"
            )

            for value in re.findall(
                pattern,
                row.text,
                flags=re.IGNORECASE,
            ):

                units.add(
                    ("INR", value.lower().rstrip("s"))
                )

    if len(units) != 1:

        return None

    return next(iter(units))


def parse_number(value):

    value = value.strip()

    if not NUMBER.fullmatch(value):

        raise ValueError("Invalid financial number")

    if value.startswith("(") != value.endswith(")"):

        raise ValueError("Unbalanced sign")

    if value.startswith("("):

        value = "-" + value[1:-1].strip()

    return Decimal(
        value.replace(",", "")
    )


def extract_row(rows, label):

    matched = []

    for row in rows:

        cells = re.split(
            r"\s{2,}", row.text
        )

        if len(cells) not in (3, 4):

            continue

        if normalize(cells[0]) != normalize(label):

            continue

        if len(cells) == 4 and not re.fullmatch(
            r"\d+[A-Z]?", cells[1]
        ):

            continue

        try:

            values = tuple(
                parse_number(value)
                for value in cells[-2:]
            )

        except ValueError:

            continue

        matched.append((row, values))

    if not matched:

        return None

    if len({
        values for _, values in matched
    }) != 1:

        return None

    return matched[0]


def extract_panel_candidates(
    page,
    rules,
    *,
    expected_period,
    accounting_basis,
    reviewed_currency_glyphs=(),
    reviewed_document_hash=None,
):

    if sha256(
        page.text.encode()
    ).hexdigest() != page.text_sha256:

        raise ValueError("Invalid page text hash")

    if reviewed_currency_glyphs and (
        reviewed_document_hash
        != page.document_sha256
    ):

        raise ValueError("Currency review mismatch")

    rows = split_panel_rows(page.text)

    results = []

    for panel in ("left", "right"):

        selected = tuple(
            row for row in rows
            if row.panel == panel
        )

        if not selected:

            continue

        heading = TITLE.match(
            selected[0].text
        )

        if not heading:

            continue

        title = normalize(heading.group())

        if not title.startswith(
            accounting_basis + " "
        ):

            continue

        if "balance sheet" in title:

            statement = "balance_sheet"

        elif "profit and loss" in title:

            statement = "income_statement"

        else:

            statement = "cash_flow"

        periods = resolve_periods(selected)

        units = resolve_units(
            selected,
            reviewed_glyphs=reviewed_currency_glyphs,
        )

        if (
            periods is None
            or units is None
            or periods[0] != expected_period
        ):

            continue

        currency, scale = units

        for metric, expected_statement, label in rules:

            if statement != expected_statement:

                continue

            match = extract_row(selected, label)

            if match is None:

                continue

            row, values = match

            for period, value in zip(
                periods, values, strict=True
            ):

                results.append(
                    LayoutCandidate(
                        metric=metric,
                        value=value,
                        period_end=period,
                        currency=currency,
                        scale=scale,
                        accounting_basis=accounting_basis,
                        physical_page=page.page_number,
                        panel=panel,
                        excerpt=row.text,
                        text_offset=row.offset,
                        document_sha256=page.document_sha256,
                        text_sha256=page.text_sha256,
                    )
                )

    return tuple(results)
