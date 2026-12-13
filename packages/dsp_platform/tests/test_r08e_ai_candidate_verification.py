from dataclasses import replace
from datetime import date
from decimal import Decimal
import hashlib

import pytest

from contracts.enums import AssetClass

from dsp_platform.research_retrieval.models import FetchedDocument

from dsp_platform.research_retrieval.ai_research_orchestrator import (
    ResearchRequest,
)

from dsp_platform.research_retrieval.ai_financial_extraction import (
    ExtractedCandidate,
)

from dsp_platform.research_retrieval.ai_candidate_verification import (
    ParsedFact,
    review_candidate,
)

URL = "https://example.org/report.pdf"

TEXT = (
    "SYNTHETIC consolidated financial results "
    "FY2026 INR crore revenue 1200"
)

HASH = "a" * 64

TEXT_HASH = hashlib.sha256(
    TEXT.encode("utf-8")
).hexdigest()

REQ = ResearchRequest(
    "SYNTHETIC",
    "NSE",
    "INR",
    AssetClass.EQUITY,
    date(2026, 3, 31),
)

DOC = FetchedDocument(
    URL,
    URL,
    200,
    "application/pdf",
    TEXT,
    HASH,
    "2026-12-11T00:00:00Z",
)

CANDIDATE = ExtractedCandidate(
    REQ,
    "revenue",
    Decimal("1200"),
    "crore",
    "consolidated",
    URL,
    HASH,
    TEXT_HASH,
    TEXT,
    0,
)

FACT = ParsedFact(
    REQ,
    "revenue",
    Decimal("1200"),
    "crore",
    "consolidated",
    URL,
    HASH,
    TEXT_HASH,
    TEXT,
    0,
)


def test_exact_independent_match():

    out = review_candidate(
        CANDIDATE, DOC, (FACT,)
    )

    assert out.status == "matched_for_review"
    assert not out.authorized_for_valuation


def test_wrong_financial_value():

    candidate = replace(
        CANDIDATE,
        value=Decimal("1250"),
    )

    out = review_candidate(
        candidate, DOC, (FACT,)
    )

    assert out.status == "rejected"
    assert out.reason == "numeric_mismatch"


def test_wrong_document_hash():

    candidate = replace(
        CANDIDATE,
        document_hash="b"*64,
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_wrong_text_hash():

    candidate = replace(
        CANDIDATE,
        text_hash="b"*64,
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_wrong_source_url():

    candidate = replace(
        CANDIDATE,
        source_url="https://example.com/other.pdf",
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_fabricated_excerpt():

    candidate = replace(
        CANDIDATE,
        excerpt="Fabricated financial evidence",
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_wrong_offset():

    candidate = replace(
        CANDIDATE,
        text_offset=5,
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_missing_independent_facts():

    out = review_candidate(
        CANDIDATE, DOC, ()
    )

    assert out.status == "unverified"


@pytest.mark.parametrize(
    "changes",
    [
        {"unit": "million"},
        {"accounting_basis": "standalone"},
        {"metric": "net_profit"},
        {
            "request": replace(
                REQ,
                currency="USD",
            )
        },
        {
            "request": replace(
                REQ,
                symbol="OTHER",
            )
        },
        {
            "request": replace(
                REQ,
                period_end=date(2025, 3, 31),
            )
        },
    ],
)
def test_context_mismatch(changes):

    fact = replace(FACT, **changes)

    out = review_candidate(
        CANDIDATE, DOC, (fact,)
    )

    assert out.status == "unverified"
    assert not out.authorized_for_valuation


def test_conflicting_independent_facts():

    other = replace(
        FACT,
        value=Decimal("1300"),
    )

    out = review_candidate(
        CANDIDATE, DOC, (FACT, other)
    )

    assert out.status == "conflicting"
    assert not out.authorized_for_valuation


def test_duplicate_consistent_facts():

    out = review_candidate(
        CANDIDATE, DOC, (FACT, FACT)
    )

    assert out.status == "matched_for_review"


def test_unknown_accounting_basis():

    candidate = replace(
        CANDIDATE,
        accounting_basis="unknown",
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_nonfinite_candidate():

    candidate = replace(
        CANDIDATE,
        value=Decimal("NaN"),
    )

    assert review_candidate(
        candidate, DOC, (FACT,)
    ).status == "rejected"


def test_independent_fact_binding_required():

    fact = replace(
        FACT,
        document_hash="c"*64,
    )

    out = review_candidate(
        CANDIDATE, DOC, (fact,)
    )

    assert out.status == "unverified"


def test_failed_document_rejected():

    document = replace(
        DOC,
        status_code=403,
    )

    assert review_candidate(
        CANDIDATE, document, (FACT,)
    ).status == "rejected"


def test_independent_location_mismatch():

    excerpt = "SYNTHETIC"

    candidate = replace(
        CANDIDATE,
        excerpt=excerpt,
    )

    out = review_candidate(
        candidate, DOC, (FACT,)
    )

    assert out.status == "unverified"
    assert out.reason == "independent_location_mismatch"
