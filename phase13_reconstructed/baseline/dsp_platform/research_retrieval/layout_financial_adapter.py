"""Connect multi-panel PDF extraction to unified research.

Layout observations remain unverified research candidates.
"""

from dataclasses import dataclass
from hashlib import sha256
from decimal import Decimal
from datetime import date

from dsp_platform.research_retrieval.financial_layout_panels import (
    extract_panel_candidates,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricObservation,
    UNIT_SCALES,
)

from dsp_platform.research_retrieval.financial_document_pipeline import (
    DocumentPipelineResult,
    reconcile_observations,
)

from dsp_platform.research_retrieval.multi_document_research import (
    validate_identity,
)

from dsp_platform.research_retrieval.pdf_recovery_provider import (
    ReviewedPdfInput,
    validate_pdf,
    validate_discovery,
    automatic_discovery,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    extract_selected_pages,
)

from dsp_platform.research_retrieval.unified_research_recovery import (
    ProviderOutput,
    RecoveryProvider,
)


# Exact aliases. Total income is deliberately not
# treated as revenue from operations.

COMMON_LAYOUT_RULES = (
    (
        "total_assets",
        "balance_sheet",
        "TOTAL ASSETS",
    ),
    (
        "total_capital_and_liabilities",
        "balance_sheet",
        "TOTAL EQUITY AND LIABILITIES",
    ),
    (
        "equity",
        "balance_sheet",
        "Total equity",
    ),
    (
        "total_liabilities",
        "balance_sheet",
        "Total liabilities",
    ),
    (
        "revenue",
        "income_statement",
        "Revenue from operations",
    ),
    (
        "profit_before_tax",
        "income_statement",
        "Profit before tax",
    ),
    (
        "net_profit",
        "income_statement",
        "Profit after tax",
    ),
    (
        "net_profit",
        "income_statement",
        "Profit for the year",
    ),
    (
        "operating_cash_flow",
        "cash_flow",
        "Net Cash generated from Operating activities",
    ),
    (
        "investing_cash_flow",
        "cash_flow",
        "Net Cash used in Investing activities",
    ),
    (
        "financing_cash_flow",
        "cash_flow",
        "Net Cash used in Financing activities",
    ),
    (
        "fixed_asset_purchase_cash_flow",
        "cash_flow",
        "Purchase of property, plant and equipment "
        "and other intangible assets",
    ),
    (
        "opening_cash",
        "cash_flow",
        "Add : Cash and cash equivalents as at 1st April",
    ),
    (
        "closing_cash",
        "cash_flow",
        "Cash and cash equivalents as at 31st March",
    ),
    (
        "foreign_exchange_effect",
        "cash_flow",
        "Net effect of exchange gain/(loss) "
        "on cash and cash equivalents",
    ),
)


@dataclass(frozen=True, slots=True)
class ReviewedLayoutCurrency:

    document_sha256: str
    currency: str
    glyphs: tuple[str, ...]
    review_reference: str


def adapt_layout_candidate(item, page, identity, source_url):

    if (
        item.document_sha256 != page.document_sha256
        or item.text_sha256 != page.text_sha256
        or item.physical_page != page.page_number
        or item.currency != identity.currency
        or item.accounting_basis != identity.accounting_basis
        or type(item.period_end) is not date
        or item.scale not in UNIT_SCALES
        or item.financial_metrics_verified
        or item.authorized_for_valuation
        or not isinstance(item.value, Decimal)
        or not item.value.is_finite()
        or sha256(page.text.encode()).hexdigest()
            != page.text_sha256
        or type(item.text_offset) is not int
        or item.text_offset < 0
        or not item.excerpt
        or page.text[
            item.text_offset:
            item.text_offset + len(item.excerpt)
        ] != item.excerpt
    ):
        raise ValueError("Invalid layout evidence")

    normalized = item.value * UNIT_SCALES[item.scale]

    return MetricObservation(
        symbol=identity.symbol,
        exchange=identity.exchange,
        isin=identity.isin,
        metric=item.metric,
        period_end=item.period_end,
        accounting_basis=item.accounting_basis,
        reported_value=item.value,
        normalized_value=normalized,
        reported_unit=f"{item.currency} {item.scale}",
        normalized_unit=item.currency,
        source_url=source_url,
        physical_page=item.physical_page,
        document_sha256=item.document_sha256,
        text_sha256=item.text_sha256,
        excerpt=item.excerpt,
        text_offset=item.text_offset,
    )


def process_layout_document(
    document,
    *,
    currency_review=None,
):

    identity = document.identity

    catalogue = validate_identity(identity)

    validate_pdf(document, identity)

    if identity.asset_class != "equity":
        raise ValueError("Unsupported layout profile")

    if identity.subtype is not None:
        raise ValueError("Specialized layout profile required")

    glyphs = ()

    if currency_review is not None:

        if (
            not isinstance(
                currency_review,
                ReviewedLayoutCurrency,
            )
            or currency_review.document_sha256
                != document.document_sha256
            or currency_review.currency != identity.currency
            or not currency_review.review_reference
            or not isinstance(currency_review.glyphs, tuple)
            or len(currency_review.glyphs) > 4
            or not all(
                isinstance(glyph, str)
                and 1 <= len(glyph) <= 4
                for glyph in currency_review.glyphs
            )
        ):
            raise ValueError("Invalid currency review")

        glyphs = currency_review.glyphs

    allowed = {
        rule.metric
        for rule in catalogue
        if rule.value_type == "monetary"
    }

    allowed.add("total_capital_and_liabilities")

    rules = tuple(
        rule
        for rule in COMMON_LAYOUT_RULES
        if rule[0] in allowed
    )

    discovery = document.discovery

    if discovery is None:

        discovery = automatic_discovery(document)

    validate_discovery(document, discovery)

    numbers = tuple(dict.fromkeys(
        item["page_number"]
        for item in discovery["candidates"]
        if item.get("accounting_basis")
            == identity.accounting_basis
        and item.get("document_sha256")
            == document.document_sha256
        and type(item.get("page_number")) is int
        and 1 <= item["page_number"] <= 2000
    ))[:40]

    observations = []
    withheld = []
    resolved = []
    unavailable = ()

    if numbers:

        extracted = extract_selected_pages(
            document.raw,
            document.document_sha256,
            numbers,
            mode="layout",
        )

        unavailable = extracted.unavailable_pages

        for page in extracted.pages:

            candidates = extract_panel_candidates(
                page,
                rules,
                expected_period=identity.period_end,
                accounting_basis=identity.accounting_basis,
                reviewed_currency_glyphs=glyphs,
                reviewed_document_hash=(
                    document.document_sha256
                    if glyphs
                    else None
                ),
            )

            if not candidates:

                withheld.append((
                    page.page_number,
                    ("no_eligible_layout_rows",),
                ))

                continue

            resolved.append(page.page_number)

            observations.extend(
                adapt_layout_candidate(
                    item,
                    page,
                    identity,
                    document.source_url,
                )
                for item in candidates
            )

    accepted, conflicts = reconcile_observations(
        observations
    )

    present = {
        item.metric
        for item in accepted
        if item.period_end == identity.period_end
    }

    missing = {
        rule.metric
        for rule in catalogue
    } - present

    return DocumentPipelineResult(
        document_sha256=document.document_sha256,
        observations=accepted,
        missing_metrics=tuple(sorted(missing)),
        conflicting_keys=conflicts,
        withheld_pages=tuple(withheld),
        unavailable_pages=unavailable,
        resolved_pages=tuple(resolved),
    )


def layout_recovery_provider(
    documents,
    *,
    currency_reviews=(),
    max_documents=2,
):

    if (
        not isinstance(documents, tuple)
        or len(documents) > 16
        or not all(
            isinstance(item, ReviewedPdfInput)
            for item in documents
        )
        or not isinstance(currency_reviews, tuple)
        or len(currency_reviews) > 16
        or not all(
            isinstance(item, ReviewedLayoutCurrency)
            for item in currency_reviews
        )
        or type(max_documents) is not int
        or not 1 <= max_documents <= 4
    ):
        raise ValueError("Invalid layout configuration")

    reviews = {
        item.document_sha256: item
        for item in currency_reviews
    }

    if len(reviews) != len(currency_reviews):
        raise ValueError("Duplicate currency reviews")

    def collect(identity, requirements):

        if (
            identity.asset_class != "equity"
            or identity.subtype is not None
        ):
            return ProviderOutput()

        results = []
        seen = set()
        attempted = 0
        failed = 0

        for document in documents:

            if document.identity != identity:
                continue

            if document.document_sha256 in seen:
                continue

            if attempted >= max_documents:
                break

            attempted += 1
            seen.add(document.document_sha256)

            try:

                result = process_layout_document(
                    document,
                    currency_review=reviews.get(
                        document.document_sha256
                    ),
                )

                results.append(result)

            except Exception:

                failed += 1

        if failed and not results:

            raise RuntimeError(
                "Layout recovery failed"
            )

        return ProviderOutput(
            documents=tuple(results)
        )

    return RecoveryProvider(
        provider_id="layout_financial_recovery",
        source_categories=(
            "issuer_annual_report",
            "issuer_financial_results",
            "exchange_filing",
            "annual_report",
        ),
        collect=collect,
    )
