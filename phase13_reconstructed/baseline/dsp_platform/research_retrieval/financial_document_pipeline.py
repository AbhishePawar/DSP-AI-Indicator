"""Integrated extraction of financial document candidates.

Missing and conflicting observations are retained as
research limitations, never converted into verified facts.
"""

from dataclasses import dataclass, replace
from datetime import date
from collections import defaultdict

from dsp_platform.research_retrieval.financial_statement_sections import (
    extract_section_totals,
)

from hashlib import sha256

from dsp_platform.research_retrieval.financial_metric_catalogue import (
    select_metric_rules,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricObservation,
    extract_financial_metrics,
)

from dsp_platform.research_retrieval.financial_statement_context import (
    detect_statement_context,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
    extract_selected_pages,
)


@dataclass(frozen=True, slots=True)
class DocumentPipelineResult:

    document_sha256: str

    observations: tuple[MetricObservation, ...]

    missing_metrics: tuple[str, ...]

    conflicting_keys: tuple[tuple, ...]

    withheld_pages: tuple[tuple, ...]

    unavailable_pages: tuple[int, ...]

    resolved_pages: tuple[int, ...]

    financial_metrics_verified: bool = False

    authorized_for_valuation: bool = False


def observation_key(item):

    return (
        item.symbol,
        item.exchange,
        item.isin,
        item.accounting_basis,
        item.period_end,
        item.metric,
    )


def reconcile_observations(
    observations,
    *,
    blocked_keys=(),
):

    grouped = defaultdict(list)

    for item in observations:

        if not isinstance(item, MetricObservation):

            raise ValueError("Invalid observation")

        if (
            item.financial_metrics_verified
            or item.authorized_for_valuation
        ):

            raise ValueError(
                "Unexpected candidate authorization"
            )

        grouped[
            observation_key(item)
        ].append(item)

    accepted = []

    conflicts = set(blocked_keys)

    for key, items in grouped.items():

        values = {
            (
                item.normalized_value,
                item.normalized_unit,
            )
            for item in items
        }

        if len(values) != 1:

            conflicts.add(key)

        if key in conflicts:

            continue

        # Preserve supporting excerpts from each
        # distinct source location. Do not discard
        # corroborating evidence.

        seen = set()

        for item in items:

            location = (
                item.source_url,
                item.document_sha256,
                item.physical_page,
                item.text_sha256,
                item.text_offset,
            )

            if location not in seen:

                accepted.append(item)

                seen.add(location)

    return (
        tuple(accepted),
        tuple(sorted(conflicts)),
    )


def process_financial_pages(
    pages,
    *,
    document_sha256,
    symbol,
    exchange,
    isin,
    currency,
    asset_class,
    subtype=None,
    source_url,
    period_end,
    accounting_basis="consolidated",
    encoding_profile=None,
    unavailable_pages=(),
):

    if (
        type(period_end) is not date
        or accounting_basis not in (
            "consolidated",
            "standalone",
            "instrument",
        )
        or not isinstance(pages, tuple)
        or len(pages) > 80
    ):

        raise ValueError(
            "Invalid document research context"
        )

    rules = select_metric_rules(
        asset_class,
        subtype=subtype,
    )

    # Bank statements may contain a separate
    # numeric schedule-reference column.

    if subtype == "bank":

        rules = tuple(
            replace(item, has_schedule=True)
            if item.metric == "borrowings"
            else item
            for item in rules
        )

    observations = []

    withheld = []

    resolved = []

    blocked_keys = set()

    for page in pages:

        if (
            not isinstance(page, ExtractedPdfPage)
            or page.document_sha256 != document_sha256
        ):

            raise ValueError(
                "Document page mismatch"
            )

        detected = detect_statement_context(
            page,
            symbol=symbol,
            exchange=exchange,
            isin=isin,
            expected_currency=currency,
            source_url=source_url,
            encoding_profile=encoding_profile,
        )

        if detected.context is None:

            withheld.append(
                (
                    page.page_number,
                    detected.reasons,
                )
            )

            continue

        context = detected.context

        if context.accounting_basis != accounting_basis:

            withheld.append(
                (
                    page.page_number,
                    ("accounting_basis_not_requested",),
                )
            )

            continue

        if period_end not in context.periods:

            withheld.append(
                (
                    page.page_number,
                    ("reporting_period_not_requested",),
                )
            )

            continue

        page_rules = tuple(
            item
            for item in rules
            if item.statement_type == context.statement_type
        )

        if not page_rules:

            withheld.append(
                (
                    page.page_number,
                    ("no_applicable_metric_rules",),
                )
            )

            continue

        resolved.append(page.page_number)

        extracted = extract_financial_metrics(
            page,
            context,
            page_rules,
        )

        observations.extend(
            extracted.observations
        )

        if context.statement_type == "balance_sheet":

            observations.extend(
                extract_section_totals(
                    page,
                    context,
                )
            )

        for metric in extracted.conflicting_metrics:

            for period in context.periods:

                blocked_keys.add((
                    symbol,
                    exchange,
                    isin,
                    accounting_basis,
                    period,
                    metric,
                ))

    accepted, conflicts = reconcile_observations(
        observations,
        blocked_keys=blocked_keys,
    )

    present = {
        item.metric
        for item in accepted
        if item.period_end == period_end
    }

    required = {
        item.metric
        for item in rules
    }

    return DocumentPipelineResult(
        document_sha256=document_sha256,
        observations=accepted,
        missing_metrics=tuple(
            sorted(required - present)
        ),
        conflicting_keys=conflicts,
        withheld_pages=tuple(withheld),
        unavailable_pages=tuple(unavailable_pages),
        resolved_pages=tuple(resolved),
    )


def process_discovered_pdf(
    raw,
    document_sha256,
    discovery,
    *,
    max_candidate_pages=40,
    **research_context,
):

    if (
        not isinstance(raw, bytes)
        or sha256(raw).hexdigest() != document_sha256
        or not isinstance(discovery, dict)
        or discovery.get("document_sha256")
            != document_sha256
        or discovery.get("authorized_for_valuation")
            is not False
        or type(max_candidate_pages) is not int
        or not 1 <= max_candidate_pages <= 80
    ):

        raise ValueError(
            "Invalid retained document discovery"
        )

    candidates = discovery.get("candidates")

    if (
        not isinstance(candidates, list)
        or len(candidates) > 10000
    ):

        raise ValueError(
            "Invalid discovery candidates"
        )

    basis = research_context.get(
        "accounting_basis",
        "consolidated",
    )

    selected = []

    for candidate in candidates:

        if not isinstance(candidate, dict):

            raise ValueError(
                "Invalid candidate page"
            )

        if (
            candidate.get("document_sha256")
            != document_sha256
        ):

            raise ValueError(
                "Candidate document mismatch"
            )

        if candidate.get("accounting_basis") != basis:

            continue

        number = candidate.get("page_number")

        if (
            type(number) is not int
            or not 1 <= number <= 2000
        ):

            raise ValueError(
                "Invalid candidate page number"
            )

        if number not in selected:

            selected.append(number)

        # Include the immediate continuation page
        # for each discovered cash flow statement.
        # Its context must still be independently
        # detected before extraction.

        total = discovery.get("total_pdf_pages")

        if (
            candidate.get("statement_type") == "cash_flow"
            and type(total) is int
            and number < total <= 2000
            and number + 1 not in selected
        ):

            selected.append(number + 1)

    pages = []

    unavailable = list(
        selected[max_candidate_pages:]
    )

    selected = selected[:max_candidate_pages]

    for start in range(0, len(selected), 40):

        result = extract_selected_pages(
            raw,
            document_sha256,
            tuple(selected[start:start + 40]),
            mode="layout",
        )

        pages.extend(result.pages)

        unavailable.extend(
            result.unavailable_pages
        )

    return process_financial_pages(
        tuple(pages),
        document_sha256=document_sha256,
        unavailable_pages=tuple(unavailable),
        **research_context,
    )
