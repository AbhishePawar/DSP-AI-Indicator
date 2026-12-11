"""Strict reconciliation against independently parsed, server-owned facts.

A match is not source authorization or permission to value. The caller must
obtain facts from the existing governed deterministic extraction pipeline,
never from model output. This module cannot establish that trust by itself.
"""
from dataclasses import dataclass
from decimal import Decimal
import hashlib
import re

from .ai_financial_extraction import ExtractedCandidate
from .ai_research_orchestrator import ResearchRequest
from .models import FetchedDocument

@dataclass(frozen=True, slots=True)
class ParsedFact:
    request: ResearchRequest
    metric: str
    value: Decimal
    unit: str
    accounting_basis: str
    source_url: str
    document_hash: str
    text_hash: str
    excerpt: str
    text_offset: int

@dataclass(frozen=True, slots=True)
class CandidateReview:
    status: str
    reason: str
    authorized_for_valuation: bool = False


def _binding(item, document):
    text = document.text_content
    return (
        isinstance(text, str)
        and isinstance(item.document_hash, str)
        and bool(re.fullmatch(r"[0-9a-f]{64}", item.document_hash))
        and item.document_hash == document.content_hash
        and item.source_url == document.final_url
        and item.text_hash == hashlib.sha256(text.encode("utf-8")).hexdigest()
        and type(item.text_offset) is int
        and item.text_offset >= 0
        and isinstance(item.excerpt, str)
        and bool(item.excerpt.strip())
        and text[item.text_offset:item.text_offset + len(item.excerpt)] == item.excerpt
    )


def _context(item):
    return (item.request, item.metric, item.unit, item.accounting_basis)


def review_candidate(candidate, document, parsed_facts):
    """Compare exact decimal values and contexts; fail closed on ambiguity."""
    if not isinstance(candidate, ExtractedCandidate) or not isinstance(document, FetchedDocument):
        return CandidateReview("rejected", "invalid_input")
    if (document.status_code != 200 or not _binding(candidate, document)
            or not isinstance(candidate.value, Decimal) or not candidate.value.is_finite()
            or candidate.accounting_basis not in {"consolidated", "standalone", "instrument"}
            or candidate.metric not in candidate.request.required_metrics()):
        return CandidateReview("rejected", "candidate_binding_or_context_invalid")
    if not isinstance(parsed_facts, tuple) or len(parsed_facts) > 512:
        return CandidateReview("unverified", "invalid_independent_fact_set")
    matches = []
    for fact in parsed_facts:
        if not isinstance(fact, ParsedFact):
            return CandidateReview("unverified", "invalid_independent_fact")
        if _context(fact) != _context(candidate):
            continue
        if (not _binding(fact, document) or not isinstance(fact.value, Decimal)
                or not fact.value.is_finite()):
            return CandidateReview("unverified", "invalid_independent_fact_binding")
        matches.append(fact)
    if not matches:
        return CandidateReview("unverified", "no_independent_context_match")
    if len({f.value for f in matches}) != 1:
        return CandidateReview("conflicting", "independent_facts_disagree")
    if matches[0].value != candidate.value:
        return CandidateReview("rejected", "numeric_mismatch")
    if not any(f.text_offset >= candidate.text_offset
               and f.text_offset + len(f.excerpt) <= candidate.text_offset + len(candidate.excerpt)
               for f in matches):
        return CandidateReview("unverified", "independent_location_mismatch")
    return CandidateReview("matched_for_review", "independent_fact_matches")
