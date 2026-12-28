"""Conservative detection of financial statement context.

Detected context is provisional. It does not independently
verify security identity or authorize valuation.
"""

from dataclasses import dataclass
from datetime import date
from hashlib import sha256
import re

from dsp_platform.research_retrieval.financial_page_discovery import (
    classify_financial_page,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    StatementContext,
    extract_financial_metrics,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


MONTHS = {
    name: number
    for number, name in enumerate(
        (
            "january", "february", "march", "april",
            "may", "june", "july", "august",
            "september", "october", "november",
            "december",
        ),
        1,
    )
}

MONTHS.update({
    name[:3]: number
    for name, number in tuple(MONTHS.items())
})

MONTH_PATTERN = "|".join(
    sorted(MONTHS, key=len, reverse=True)
)

DATE_PATTERN = re.compile(
    rf"\b(?:(?P<day1>\d{{1,2}})\s+"
    rf"(?P<month1>{MONTH_PATTERN})"
    rf"\s*,?\s*(?P<year1>20\d{{2}})"
    rf"|(?P<month2>{MONTH_PATTERN})\s+"
    rf"(?P<day2>\d{{1,2}})\s*,?\s*"
    rf"(?P<year2>20\d{{2}})"
    rf"|(?P<iso>20\d{{2}}-\d{{2}}-\d{{2}}))\b",
    re.IGNORECASE,
)

UNIT_PATTERN = re.compile(
    r"(?<!\w)"
    r"(?P<currency>INR|Rs\.?|₹|USD|EUR|GBP)"
    r"\s*(?:in\s+)?"
    r"(?P<scale>thousands?|lakhs?|lacs?|"
    r"millions?|crores?|billions?|units?)\b",
    re.IGNORECASE,
)

CURRENCY_MAP = {
    "rs": "INR",
    "rs.": "INR",
    "₹": "INR",
    "inr": "INR",
    "usd": "USD",
    "eur": "EUR",
    "gbp": "GBP",
}


@dataclass(frozen=True, slots=True)
class DetectedContext:

    status: str

    context: StatementContext | None

    reasons: tuple[str, ...]

    period_evidence: str = ""

    unit_evidence: str = ""

    authorized_for_valuation: bool = False


def _parse_date(match):

    if match.group("iso"):

        return date.fromisoformat(
            match.group("iso")
        )

    day = (
        match.group("day1")
        or match.group("day2")
    )

    month = (
        match.group("month1")
        or match.group("month2")
    )

    year = (
        match.group("year1")
        or match.group("year2")
    )

    return date(
        int(year),
        MONTHS[month.casefold()],
        int(day),
    )


def detect_periods(header_lines):

    candidates = {}

    for index, line in enumerate(header_lines):

        matches = list(
            DATE_PATTERN.finditer(line)
        )

        if len(matches) != 2:

            continue

        try:

            periods = tuple(
                _parse_date(match)
                for match in matches
            )

        except ValueError:

            continue

        if periods[0] == periods[1]:

            continue

        # Do not interpret a "from ... to ..."
        # duration as two comparison columns.

        if re.search(
            r"\bfrom\b.*\bto\b",
            line,
            re.IGNORECASE,
        ):

            continue

        between = line[
            matches[0].end():
            matches[1].start()
        ]

        if not re.search(r"\s{2,}|\|", between):

            continue

        candidates[periods] = line

    if len(candidates) != 1:

        return None, ""

    periods, evidence = next(
        iter(candidates.items())
    )

    return periods, evidence


def detect_units(header_lines):

    candidates = {}

    for line in header_lines:

        for match in UNIT_PATTERN.finditer(line):

            currency = CURRENCY_MAP[
                match.group("currency").casefold()
            ]

            scale = (
                match.group("scale")
                .casefold()
                .rstrip("s")
            )

            if scale == "lac":

                scale = "lakh"

            if scale == "unit":

                scale = "units"

            candidates[(currency, scale)] = (
                match.group(0)
            )

    if len(candidates) != 1:

        return None, ""

    units, evidence = next(
        iter(candidates.items())
    )

    return units, evidence


from dsp_platform.research_retrieval.financial_currency_encoding import (
    recover_encoded_units,
)


def detect_statement_context(
    page,
    *,
    symbol,
    exchange,
    isin,
    expected_currency,
    source_url,
    encoding_profile=None,
):

    if not isinstance(page, ExtractedPdfPage):

        raise ValueError("Invalid page")

    if (
        page.extraction_mode != "layout"
        or len(page.text) > 150000
        or sha256(page.text.encode()).hexdigest()
            != page.text_sha256
    ):

        raise ValueError("Page integrity failure")

    if (
        not isinstance(symbol, str)
        or not re.fullmatch(
            r"[A-Z0-9.&_-]{1,40}", symbol
        )
        or not isinstance(exchange, str)
        or not re.fullmatch(
            r"[A-Z0-9_-]{1,20}", exchange
        )
        or not isinstance(isin, str)
        or not re.fullmatch(
            r"[A-Z]{2}[A-Z0-9]{9}[0-9]", isin
        )
        or not isinstance(expected_currency, str)
        or not re.fullmatch(
            r"[A-Z]{3}", expected_currency
        )
        or not isinstance(source_url, str)
        or not source_url.startswith("https://")
    ):

        raise ValueError("Invalid supplied identity")

    matches = classify_financial_page(page)

    reasons = []

    if len(matches) != 1:

        reasons.append(
            "statement_type_unresolved"
        )

        candidate = None

    else:

        candidate = matches[0]

        if candidate.accounting_basis not in (
            "consolidated", "standalone"
        ):

            reasons.append(
                "accounting_basis_unresolved"
            )

    header = [
        line for line in page.text.splitlines()
        if line.strip()
    ][:25]

    periods, period_evidence = detect_periods(
        header
    )

    units, unit_evidence = detect_units(
        header
    )

    if encoding_profile is not None:

        recovered, recovered_evidence = (
            recover_encoded_units(
                page,
                encoding_profile,
            )
        )

        if recovered is not None:

            if units is None and not any(
                UNIT_PATTERN.search(line)
                for line in header
            ):

                units = recovered

                unit_evidence = recovered_evidence

            elif units != recovered:

                reasons.append(
                    "reporting_unit_conflict"
                )

    # Schedules and notes are not primary statements.
    # A primary statement must begin with a title,
    # rather than mention a statement in narrative text.

    first_line = (
        header[0].strip().casefold()
        if header else ""
    )

    if re.match(
        r"^(?:schedules?|notes?)\b",
        first_line,
    ):

        reasons.append(
            "supporting_schedule_not_primary_statement"
        )

    if periods is None:

        reasons.append(
            "reporting_period_unresolved"
        )

    if units is None:

        reasons.append(
            "reporting_units_unresolved"
        )

    elif units[0] != expected_currency:

        reasons.append(
            "currency_mismatch"
        )

    if reasons:

        return DetectedContext(
            status="unresolved",
            context=None,
            reasons=tuple(reasons),
            period_evidence=period_evidence,
            unit_evidence=unit_evidence,
        )

    context = StatementContext(
        symbol=symbol,
        exchange=exchange,
        isin=isin,
        currency=units[0],
        accounting_basis=candidate.accounting_basis,
        statement_type=candidate.statement_type,
        periods=periods,
        monetary_scale=units[1],
        document_sha256=page.document_sha256,
        physical_page=page.page_number,
        text_sha256=page.text_sha256,
        source_url=source_url,
    )

    return DetectedContext(
        status="candidate_context",
        context=context,
        reasons=(),
        period_evidence=period_evidence,
        unit_evidence=unit_evidence,
    )


def extract_with_detected_context(
    page,
    rules,
    **identity,
):

    detected = detect_statement_context(
        page,
        **identity,
    )

    if detected.context is None:

        return detected, None

    extracted = extract_financial_metrics(
        page,
        detected.context,
        rules,
    )

    return detected, extracted
