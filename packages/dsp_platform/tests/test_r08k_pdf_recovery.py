from dataclasses import replace
from datetime import date
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
)

from dsp_platform.research_retrieval.pdf_recovery_provider import (
    ReviewedPdfInput,
    validate_pdf,
    validate_discovery,
    pdf_recovery_provider,
)

from dsp_platform.research_retrieval.unified_research_recovery import (
    execute_research_recovery,
)


IDENTITY = ResearchIdentity(
    symbol="INFY",
    exchange="NSE",
    isin="INE009A01021",
    currency="INR",
    asset_class="equity",
    accounting_basis="consolidated",
    period_end=date(2026, 3, 31),
)

RAW = b"%PDF-1.7 synthetic fixture"
DIGEST = sha256(RAW).hexdigest()


def document(**changes):

    item = ReviewedPdfInput(
        identity=IDENTITY,
        raw=RAW,
        document_sha256=DIGEST,
        source_url="https://example.com/report.pdf",
        review_reference="synthetic test review",
        discovery={
            "document_sha256": DIGEST,
            "candidates": [],
            "authorized_for_valuation": False,
            "financial_metrics_verified": False,
        },
    )

    return replace(item, **changes)


def test_valid_reviewed_input():

    validate_pdf(
        document(),
        IDENTITY,
    )


@pytest.mark.parametrize(
    "changes",
    [
        {"raw": b"not a PDF"},
        {"document_sha256": "a" * 64},
        {"review_reference": ""},
        {"source_url": "http://example.com/report.pdf"},
        {"source_url": "https://user@example.com/report.pdf"},
        {"source_url": "https://example.com/report.pdf#page=5"},
        {"source_url": "https://example.com:8080/report.pdf"},
    ],
)
def test_invalid_pdf_input(changes):

    with pytest.raises(ValueError):

        validate_pdf(
            document(**changes),
            IDENTITY,
        )


def test_wrong_security():

    with pytest.raises(ValueError):

        validate_pdf(
            document(),
            replace(IDENTITY, symbol="OTHER"),
        )


def test_wrong_period():

    with pytest.raises(ValueError):

        validate_pdf(
            document(),
            replace(
                IDENTITY,
                period_end=date(2025, 3, 31),
            ),
        )


def test_wrong_basis():

    with pytest.raises(ValueError):

        validate_pdf(
            document(),
            replace(
                IDENTITY,
                accounting_basis="standalone",
            ),
        )


def test_invalid_discovery_hash():

    item = document()

    discovery = dict(item.discovery)

    discovery["document_sha256"] = "b" * 64

    with pytest.raises(ValueError):

        validate_discovery(item, discovery)


def test_authorized_discovery_rejected():

    item = document()

    discovery = dict(item.discovery)

    discovery["authorized_for_valuation"] = True

    with pytest.raises(ValueError):

        validate_discovery(item, discovery)


def test_empty_provider():

    result = execute_research_recovery(
        IDENTITY,
        (pdf_recovery_provider(()),),
        period_start=date(2025, 4, 1),
        allow_recovery=True,
    )

    assert result.attempts[0].status == "no_candidates"
    assert not result.authorized_for_valuation


def test_invalid_provider_limits():

    with pytest.raises(ValueError):

        pdf_recovery_provider(
            (),
            max_documents=20,
        )


def test_invalid_pdf_failure_isolated():

    result = execute_research_recovery(
        IDENTITY,
        (
            pdf_recovery_provider((
                document(raw=b"invalid"),
            )),
        ),
        period_start=date(2025, 4, 1),
        allow_recovery=True,
    )

    assert result.attempts[0].status == "provider_failed"
    assert not result.authorized_for_valuation
