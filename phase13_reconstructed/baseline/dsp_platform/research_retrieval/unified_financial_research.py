"""Unified financial candidate assessment.

Alternative accounting contexts remain separate.
No candidate receives valuation authorization.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    MultiDocumentResearchResult,
    validate_identity,
)

from dsp_platform.research_retrieval.structured_financial_normalization import (
    StructuredCandidate,
    structured_coverage,
)


@dataclass(frozen=True, slots=True)
class RecoveryRequirement:

    metric: str
    reason: str
    currency: str
    accounting_basis: str
    period_end: date
    period_start: date | None
    preferred_sources: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class UnifiedResearchResult:

    identity: ResearchIdentity
    document_research: MultiDocumentResearchResult
    structured_contexts: tuple
    recovery_requirements: tuple[RecoveryRequirement, ...]
    structured_limitations: tuple[str, ...]
    status: str

    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


def preferred_sources(identity, metric):

    if identity.asset_class in ("fund", "etf"):

        if metric == "nav":

            return (
                "amfi",
                "asset_manager",
                "exchange_disclosure",
            )

        return (
            "asset_manager",
            "scheme_factsheet",
            "regulatory_disclosure",
        )

    if identity.asset_class == "fixed_income":

        return (
            "issuer_disclosure",
            "exchange_debt_filing",
            "credit_rating_agency",
        )

    if identity.subtype in ("reit", "invit"):

        return (
            "trust_disclosure",
            "exchange_filing",
            "annual_report",
        )

    if metric in (
        "gross_npa_ratio",
        "net_npa_ratio",
        "capital_adequacy_ratio",
    ):

        return (
            "regulatory_disclosure",
            "issuer_financial_results",
            "exchange_filing",
        )

    return (
        "issuer_annual_report",
        "exchange_filing",
        "reviewed_structured_provider",
        "ai_assisted_source_discovery",
    )


def unify_financial_research(
    identity,
    document_research,
    structured_candidates=(),
    *,
    period_start=None,
):

    rules = validate_identity(identity)

    if (
        not isinstance(
            document_research,
            MultiDocumentResearchResult,
        )
        or document_research.identity != identity
        or document_research.authorized_for_valuation
        or document_research.financial_metrics_verified
        or document_research.authorized_for_customer_display
    ):

        raise ValueError("Invalid document research")

    if (
        period_start is not None
        and (
            type(period_start) is not date
            or period_start >= identity.period_end
        )
    ):

        raise ValueError("Invalid reporting duration")

    if (
        not isinstance(structured_candidates, tuple)
        or len(structured_candidates) > 4096
    ):

        raise ValueError("Invalid structured collection")

    alternatives = []
    limitations = set()

    for item in structured_candidates:

        if not isinstance(item, StructuredCandidate):

            raise ValueError("Invalid structured candidate")

        if (
            item.authorized_for_valuation
            or item.financial_metrics_verified
            or not isinstance(item.value, Decimal)
            or not item.value.is_finite()
        ):

            raise ValueError("Invalid structured evidence")

        if item.symbol != identity.symbol:

            raise ValueError("Mixed security identities")

        if item.period_end != identity.period_end:

            limitations.add("historical_period_excluded")

            continue

        if (
            item.period_start is not None
            and item.period_start != period_start
        ):

            limitations.add("different_reporting_duration")

            continue

        if item.unit not in (
            identity.currency,
            "shares",
            "%",
            identity.currency + "/share",
            identity.currency + "/unit",
        ):

            limitations.add("different_reporting_currency")

        if item.accounting_basis == "unknown":

            limitations.add("accounting_basis_unresolved")

        elif item.accounting_basis != identity.accounting_basis:

            limitations.add("different_accounting_basis")

        limitations.add(
            "structured_identity_requires_independent_binding"
        )

        limitations.add(
            "accounting_standard_equivalence_not_established"
        )

        alternatives.append(item)

    contexts = structured_coverage(
        tuple(alternatives)
    )

    requirements = []

    rule_map = {
        rule.metric: rule
        for rule in rules
    }

    missing = set(
        document_research.missing_metrics
    )

    conflicting = set(
        document_research.conflicting_metrics
    )

    for metric in sorted(missing | conflicting):

        rule = rule_map.get(metric)

        duration = (
            period_start
            if rule is not None
            and rule.statement_type in (
                "income_statement",
                "cash_flow",
            )
            else None
        )

        reason = (
            "conflicting_evidence"
            if metric in conflicting
            else "missing_financial_evidence"
        )

        requirements.append(
            RecoveryRequirement(
                metric=metric,
                reason=reason,
                currency=identity.currency,
                accounting_basis=identity.accounting_basis,
                period_end=identity.period_end,
                period_start=duration,
                preferred_sources=preferred_sources(
                    identity,
                    metric,
                ),
            )
        )

    if conflicting:

        status = "conflicting_candidates"

    elif requirements:

        status = (
            "partial_candidates"
            if document_research.observations
            or alternatives
            else "unavailable"
        )

    else:

        status = "complete_candidates"

    return UnifiedResearchResult(
        identity=identity,
        document_research=document_research,
        structured_contexts=contexts,
        recovery_requirements=tuple(requirements),
        structured_limitations=tuple(sorted(limitations)),
        status=status,
    )
