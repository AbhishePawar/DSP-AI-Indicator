from datetime import date
from decimal import Decimal
from dataclasses import replace
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.financial_layout_panels import (
    LayoutCandidate,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
)

from dsp_platform.research_retrieval.layout_financial_adapter import (
    adapt_layout_candidate,
    layout_recovery_provider,
    COMMON_LAYOUT_RULES,
)

TEXT = "TOTAL ASSETS  100.00  90.00"
DIGEST = "a" * 64
TEXT_HASH = sha256(TEXT.encode()).hexdigest()

IDENTITY = ResearchIdentity(
    symbol="SYNTHETIC",
    exchange="NSE",
    isin="INE021A01026",
    currency="INR",
    asset_class="equity",
    accounting_basis="consolidated",
    period_end=date(2026, 3, 31),
)

PAGE = ExtractedPdfPage(
    page_number=1,
    text=TEXT,
    text_sha256=TEXT_HASH,
    document_sha256=DIGEST,
    extraction_mode="layout",
)

ITEM = LayoutCandidate(
    metric="total_assets",
    value=Decimal("100"),
    period_end=date(2026, 3, 31),
    currency="INR",
    scale="crore",
    accounting_basis="consolidated",
    physical_page=1,
    panel="left",
    excerpt=TEXT,
    text_offset=0,
    document_sha256=DIGEST,
    text_sha256=TEXT_HASH,
)


def adapt(item):

    return adapt_layout_candidate(
        item,
        PAGE,
        IDENTITY,
        "https://example.com/report.pdf",
    )


def test_normalize_crore():

    result = adapt(ITEM)

    assert result.normalized_value == Decimal(
        "1000000000"
    )

    assert result.reported_value == Decimal("100")

    assert result.normalized_unit == "INR"


def test_provenance_preserved():

    result = adapt(ITEM)

    assert result.document_sha256 == DIGEST

    assert result.text_sha256 == TEXT_HASH

    assert result.excerpt == TEXT

    assert result.text_offset == 0

    assert not result.authorized_for_valuation

    assert not result.financial_metrics_verified


@pytest.mark.parametrize(
    "changes",
    [
        {"document_sha256": "b" * 64},
        {"text_sha256": "c" * 64},
        {"physical_page": 2},
        {"currency": "USD"},
        {"scale": "unknown"},
        {"accounting_basis": "standalone"},
        {"text_offset": -1},
        {"excerpt": "modified"},
        {"value": Decimal("NaN")},
        {"authorized_for_valuation": True},
        {"financial_metrics_verified": True},
    ],
)
def test_invalid_evidence(changes):

    with pytest.raises(ValueError):

        adapt(replace(ITEM, **changes))


def test_total_income_not_revenue():

    assert not any(
        metric == "revenue"
        and "total income" in label.lower()
        for metric, _, label in COMMON_LAYOUT_RULES
    )


def test_empty_provider():

    provider = layout_recovery_provider(())

    output = provider.collect(IDENTITY, ())

    assert not output.documents


def test_invalid_document_limit():

    with pytest.raises(ValueError):

        layout_recovery_provider(
            (),
            max_documents=10,
        )


def test_specialized_profile_not_guessed():

    provider = layout_recovery_provider(())

    output = provider.collect(
        replace(IDENTITY, subtype="bank"),
        (),
    )

    assert not output.documents
