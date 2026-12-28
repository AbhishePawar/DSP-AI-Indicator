"""Configurable extraction of numerical financial statement rows.

All extracted observations remain candidates.
Reviewed statement context is required from the caller.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from hashlib import sha256
import re

from dsp_platform.research_retrieval.financial_table_rows import (
    extract_two_period_row,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


UNIT_SCALES = {
    "units": Decimal("1"),
    "thousand": Decimal("1000"),
    "lakh": Decimal("100000"),
    "million": Decimal("1000000"),
    "crore": Decimal("10000000"),
    "billion": Decimal("1000000000"),
}


@dataclass(frozen=True, slots=True)
class StatementContext:

    symbol: str

    exchange: str

    isin: str

    currency: str

    accounting_basis: str

    statement_type: str

    periods: tuple[date, date]

    monetary_scale: str

    document_sha256: str

    physical_page: int

    text_sha256: str

    source_url: str


@dataclass(frozen=True, slots=True)
class MetricRule:

    metric: str

    statement_type: str

    labels: tuple[str, ...]

    has_schedule: bool | None = None

    value_type: str = "monetary"


@dataclass(frozen=True, slots=True)
class MetricObservation:

    symbol: str

    exchange: str

    isin: str

    metric: str

    period_end: date

    accounting_basis: str

    reported_value: Decimal

    normalized_value: Decimal

    reported_unit: str

    normalized_unit: str

    source_url: str

    physical_page: int

    document_sha256: str

    text_sha256: str

    excerpt: str

    text_offset: int

    financial_metrics_verified: bool = False

    authorized_for_valuation: bool = False


@dataclass(frozen=True, slots=True)
class MetricExtractionResult:

    observations: tuple[MetricObservation, ...]

    missing_metrics: tuple[str, ...]

    conflicting_metrics: tuple[str, ...]

    authorized_for_valuation: bool = False


def extract_financial_metrics(
    page: ExtractedPdfPage,
    context: StatementContext,
    rules: tuple[MetricRule, ...],
) -> MetricExtractionResult:

    if not isinstance(page, ExtractedPdfPage):

        raise ValueError("Invalid extracted page")

    if not isinstance(context, StatementContext):

        raise ValueError("Invalid statement context")

    if (
        not isinstance(page.text, str)
        or len(page.text) > 150000
        or page.extraction_mode != "layout"
        or context.document_sha256 != page.document_sha256
        or context.text_sha256 != page.text_sha256
        or context.physical_page != page.page_number
        or sha256(page.text.encode()).hexdigest()
            != context.text_sha256
        or not re.fullmatch(
            r"[0-9a-f]{64}",
            context.document_sha256,
        )
    ):

        raise ValueError("Statement integrity failure")

    if (
        context.accounting_basis not in {
            "consolidated",
            "standalone",
            "instrument",
        }
        or not re.fullmatch(
            r"[A-Z]{3}",
            context.currency,
        )
        or not re.fullmatch(
            r"[A-Z]{2}[A-Z0-9]{9}[0-9]",
            context.isin,
        )
        or not context.symbol
        or not context.exchange
        or not context.source_url.startswith("https://")
        or context.monetary_scale not in UNIT_SCALES
        or not isinstance(context.periods, tuple)
        or len(context.periods) != 2
        or any(type(p) is not date for p in context.periods)
        or context.periods[0] == context.periods[1]
    ):

        raise ValueError("Unresolved statement context")

    if (
        not isinstance(rules, tuple)
        or not 1 <= len(rules) <= 128
        or any(
            not isinstance(rule, MetricRule)
            for rule in rules
        )
    ):

        raise ValueError("Invalid extraction rules")

    if len({r.metric for r in rules}) != len(rules):

        raise ValueError("Duplicate metric rules")

    observations = []

    missing = []

    conflicts = []

    for rule in rules:

        if rule.statement_type != context.statement_type:

            continue

        if (
            not isinstance(rule.labels, tuple)
            or not 1 <= len(rule.labels) <= 20
            or any(
                not isinstance(label, str)
                or not 1 <= len(label) <= 250
                for label in rule.labels
            )
            or rule.value_type not in {
                "monetary",
                "per_share",
                "per_unit",
                "percentage",
            }
        ):

            raise ValueError("Invalid metric rule")

        rows = []

        for label in rule.labels:

            row = extract_two_period_row(
                page.text,
                label,
                has_schedule=rule.has_schedule,
            )

            if row is not None:

                rows.append(row)

        if not rows:

            missing.append(rule.metric)

            continue

        distinct = {
            row.values
            for row in rows
        }

        if len(distinct) != 1:

            conflicts.append(rule.metric)

            continue

        row = rows[0]

        if (
            len(row.values) != 2
            or any(
                not isinstance(v, Decimal)
                or not v.is_finite()
                for v in row.values
            )
            or row.offset < 0
            or page.text[
                row.offset:
                row.offset + len(row.excerpt)
            ] != row.excerpt
        ):

            conflicts.append(rule.metric)

            continue

        if rule.value_type == "monetary":

            scale = UNIT_SCALES[
                context.monetary_scale
            ]

            reported_unit = (
                f"{context.currency} "
                f"{context.monetary_scale}"
            )

            normalized_unit = context.currency

        elif rule.value_type == "percentage":

            scale = Decimal("1")

            reported_unit = "%"

            normalized_unit = "%"

        else:

            scale = Decimal("1")

            suffix = (
                "share"
                if rule.value_type == "per_share"
                else "unit"
            )

            reported_unit = (
                f"{context.currency}/{suffix}"
            )

            normalized_unit = reported_unit

        for period, value in zip(
            context.periods,
            row.values,
        ):

            observations.append(
                MetricObservation(
                    symbol=context.symbol,
                    exchange=context.exchange,
                    isin=context.isin,
                    metric=rule.metric,
                    period_end=period,
                    accounting_basis=context.accounting_basis,
                    reported_value=value,
                    normalized_value=value * scale,
                    reported_unit=reported_unit,
                    normalized_unit=normalized_unit,
                    source_url=context.source_url,
                    physical_page=context.physical_page,
                    document_sha256=context.document_sha256,
                    text_sha256=context.text_sha256,
                    excerpt=row.excerpt,
                    text_offset=row.offset,
                )
            )

    return MetricExtractionResult(
        observations=tuple(observations),
        missing_metrics=tuple(missing),
        conflicting_metrics=tuple(conflicts),
    )
