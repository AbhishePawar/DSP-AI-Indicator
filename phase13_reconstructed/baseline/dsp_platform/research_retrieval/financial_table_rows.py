"""Context-aware financial table extraction.

The caller must establish identity, units, period order and
whether a schedule column is present.
"""

from dataclasses import dataclass
from decimal import Decimal
import re

_AMOUNT = re.compile(
    r"(?:-?\d[\d,]*(?:\.\d+)?"
    r"|\(\d[\d,]*(?:\.\d+)?\))\Z"
)

_SCHEDULE = re.compile(
    r"\d+[A-Z]?(?:\s*\([\d.]+\))?",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class TableRow:

    label: str
    values: tuple[Decimal, Decimal]
    excerpt: str
    offset: int


def _normalize_label(value):

    return " ".join(
        value.casefold().split()
    )


def _number(token):

    if not _AMOUNT.fullmatch(token):

        raise ValueError(
            "unsupported numeric cell"
        )

    if token.startswith("("):

        token = "-" + token[1:-1]

    integer = (
        token.lstrip("-").split(".")[0]
    )

    if "," in integer:

        western = re.fullmatch(
            r"\d{1,3}(?:,\d{3})+",
            integer,
        )

        indian = re.fullmatch(
            r"\d{1,2}(?:,\d{2})*,\d{3}",
            integer,
        )

        if not western and not indian:

            raise ValueError(
                "invalid numeric grouping"
            )

    value = Decimal(
        token.replace(",", "")
    )

    if not value.is_finite():

        raise ValueError(
            "nonfinite amount"
        )

    return value


def extract_two_period_row(
    text: str,
    label: str,
    *,
    has_schedule: bool | None = None,
) -> TableRow | None:

    """
    has_schedule=True:
        Explicitly confirmed schedule column.

    has_schedule=False:
        No schedule column permitted.

    has_schedule=None:
        Reject ambiguous numeric schedule references.
        Distinctive references such as 2A or 18 (4)
        may be accepted.
    """

    if (
        not isinstance(text, str)
        or len(text) > 150000
    ):

        raise ValueError("invalid page text")

    if (
        not isinstance(label, str)
        or not label.strip()
        or len(label) > 300
    ):

        raise ValueError("invalid label")

    if (
        has_schedule is not None
        and type(has_schedule) is not bool
    ):

        raise ValueError(
            "invalid schedule mode"
        )

    target = _normalize_label(label)

    matches = []
    offset = 0

    for raw in text.splitlines(
        keepends=True
    ):

        line = raw.rstrip("\r\n")

        cells = re.split(
            r"[ \t]{2,}",
            line.strip(),
        )

        if len(cells) >= 3:

            prefix = cells[:-2]

            direct = (
                _normalize_label(
                    " ".join(prefix)
                ) == target
            )

            scheduled = (
                len(prefix) >= 2
                and _SCHEDULE.fullmatch(
                    prefix[-1]
                ) is not None
                and _normalize_label(
                    " ".join(prefix[:-1])
                ) == target
            )

            if direct:

                if has_schedule is True:

                    return None

            elif scheduled:

                if has_schedule is False:

                    return None

                if (
                    has_schedule is None
                    and prefix[-1].isdigit()
                ):

                    return None

            else:

                offset += len(raw)
                continue

            try:

                values = (
                    _number(cells[-2]),
                    _number(cells[-1]),
                )

            except ValueError:

                return None

            matches.append(
                TableRow(
                    label,
                    values,
                    line,
                    offset,
                )
            )

        offset += len(raw)

    if len(matches) != 1:

        return None

    return matches[0]
