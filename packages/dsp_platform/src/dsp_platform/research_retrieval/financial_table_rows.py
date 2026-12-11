"""Deterministic extraction of explicitly mapped two-period layout table rows.

Caller must establish document identity, statement header, currency and period
columns from the retained document. Results are observations, not verified facts.
"""
from dataclasses import dataclass
from decimal import Decimal
import re

_NUMBER = re.compile(r"(?:-?\d[\d,]*(?:\.\d+)?|\(\d[\d,]*(?:\.\d+)?\))\Z")

@dataclass(frozen=True, slots=True)
class TableRow:
    label: str
    values: tuple[Decimal, Decimal]
    excerpt: str
    offset: int

def _number(token):
    if not _NUMBER.fullmatch(token):
        raise ValueError("unsupported numeric cell")
    if token.startswith("("):
        token = "-" + token[1:-1]
    return Decimal(token.replace(",", ""))

def extract_two_period_row(text: str, label: str) -> TableRow | None:
    """Match a unique exact label and exactly two trailing numeric columns.

    Optional intervening schedule column is accepted only if it resembles
    a numeric schedule reference. Dashes are missing values, never zero.
    """
    if not isinstance(text, str) or len(text) > 150000:
        raise ValueError("invalid page text")
    if not isinstance(label, str) or not label.strip() or len(label) > 300:
        raise ValueError("invalid label")
    normalize = lambda s: " ".join(s.casefold().split())
    target = normalize(label)
    matches = []
    offset = 0
    for raw in text.splitlines(keepends=True):
        line = raw.rstrip("\r\n")
        cells = re.split(r"\s{2,}", line.strip())
        if cells and normalize(cells[0]) == target:
            if len(cells) not in (3, 4):
                return None
            if len(cells) == 4 and not re.fullmatch(r"\d+(?:\s*\([\d.]+\))?", cells[1]):
                return None
            try:
                values = (_number(cells[-2]), _number(cells[-1]))
            except ValueError:
                return None
            matches.append(TableRow(label, values, line, offset))
        offset += len(raw)
    return matches[0] if len(matches) == 1 else None
