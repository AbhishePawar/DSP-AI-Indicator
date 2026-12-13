"""Execute bounded complementary-source research.

Provider output remains candidate evidence.
No automatic financial authorization is granted.
"""

from dataclasses import dataclass
from datetime import date
from typing import Callable

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    validate_identity,
    merge_document_results,
)

from dsp_platform.research_retrieval.financial_document_pipeline import (
    DocumentPipelineResult,
)

from dsp_platform.research_retrieval.structured_financial_normalization import (
    StructuredCandidate,
    normalize_sec_facts,
)

from dsp_platform.research_retrieval.unified_financial_research import (
    UnifiedResearchResult,
    unify_financial_research,
)


@dataclass(frozen=True, slots=True)
class ProviderOutput:

    documents: tuple = ()
    structured: tuple = ()


@dataclass(frozen=True, slots=True)
class RecoveryProvider:

    provider_id: str
    source_categories: tuple[str, ...]
    collect: Callable


@dataclass(frozen=True, slots=True)
class RecoveryAttempt:

    provider_id: str
    status: str
    requested_metrics: tuple[str, ...]
    recovered_metrics: tuple[str, ...] = ()
    limitation: str | None = None


@dataclass(frozen=True, slots=True)
class ResearchRecoveryResult:

    research: UnifiedResearchResult
    attempts: tuple[RecoveryAttempt, ...]
    documents: tuple
    structured_candidates: tuple
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


def execute_research_recovery(
    identity,
    providers,
    *,
    initial_documents=(),
    initial_structured=(),
    period_start=None,
    allow_recovery=False,
    max_provider_calls=4,
):

    validate_identity(identity)

    if (
        not isinstance(providers, tuple)
        or len(providers) > 16
        or type(max_provider_calls) is not int
        or not 1 <= max_provider_calls <= 8
        or not isinstance(initial_documents, tuple)
        or not isinstance(initial_structured, tuple)
        or len(initial_documents) > 16
        or len(initial_structured) > 4096
    ):
        raise ValueError("Invalid recovery configuration")

    ids = set()

    for provider in providers:

        if (
            not isinstance(provider, RecoveryProvider)
            or not isinstance(provider.provider_id, str)
            or not provider.provider_id
            or len(provider.provider_id) > 100
            or provider.provider_id in ids
            or not isinstance(
                provider.source_categories, tuple
            )
            or not provider.source_categories
            or not all(
                isinstance(category, str)
                and category
                for category in provider.source_categories
            )
            or not callable(provider.collect)
        ):
            raise ValueError("Invalid provider contract")

        ids.add(provider.provider_id)

    documents = initial_documents

    structured = initial_structured

    attempts = []

    def assess(document_items, structured_items):

        merged = merge_document_results(
            identity,
            document_items,
        )

        return unify_financial_research(
            identity,
            merged,
            structured_items,
            period_start=period_start,
        )

    research = assess(documents, structured)

    if allow_recovery is not True:

        return ResearchRecoveryResult(
            research,
            (),
            documents,
            structured,
        )

    calls = 0

    for provider in providers:

        if calls >= max_provider_calls:
            break

        if not research.recovery_requirements:
            break

        requirements = tuple(
            requirement
            for requirement in research.recovery_requirements
            if set(requirement.preferred_sources)
                .intersection(provider.source_categories)
        )

        if not requirements:
            continue

        requested = tuple(
            item.metric
            for item in requirements
        )

        before = {
            item.metric
            for item in research.recovery_requirements
        }

        calls += 1

        try:

            output = provider.collect(
                identity,
                requirements,
            )

            if (
                not isinstance(output, ProviderOutput)
                or not isinstance(output.documents, tuple)
                or not isinstance(output.structured, tuple)
                or len(output.documents) > 8
                or len(output.structured) > 512
                or len(documents) + len(output.documents) > 16
                or len(structured) + len(output.structured) > 4096
                or not all(
                    isinstance(item, DocumentPipelineResult)
                    for item in output.documents
                )
                or not all(
                    isinstance(item, StructuredCandidate)
                    for item in output.structured
                )
            ):
                raise ValueError("Invalid provider output")

            if not output.documents and not output.structured:

                attempts.append(
                    RecoveryAttempt(
                        provider.provider_id,
                        "no_candidates",
                        requested,
                    )
                )

                continue

            proposed_documents = (
                documents + output.documents
            )

            proposed_structured = (
                structured + output.structured
            )

            # Validate before changing retained state.
            proposed = assess(
                proposed_documents,
                proposed_structured,
            )

            after = {
                item.metric
                for item in proposed.recovery_requirements
            }

            recovered = tuple(
                sorted(before - after)
            )

            documents = proposed_documents

            structured = proposed_structured

            research = proposed

            attempts.append(
                RecoveryAttempt(
                    provider.provider_id,
                    (
                        "coverage_improved"
                        if recovered
                        else "candidates_retained"
                    ),
                    requested,
                    recovered,
                )
            )

        except Exception as exc:

            # A failed provider does not discard
            # successful evidence from other providers.
            attempts.append(
                RecoveryAttempt(
                    provider.provider_id,
                    "provider_failed",
                    requested,
                    limitation=type(exc).__name__,
                )
            )

    return ResearchRecoveryResult(
        research,
        tuple(attempts),
        documents,
        structured,
    )


def sec_recovery_provider(service=None):

    from dsp_platform.research_retrieval.sec_company_facts import (
        SecCompanyFactsService,
    )

    service = (
        service
        if service is not None
        else SecCompanyFactsService()
    )

    def collect(identity, requirements):

        if identity.asset_class != "equity":
            return ProviderOutput()

        if identity.exchange not in ("NSE", "BSE"):
            return ProviderOutput()

        end = identity.period_end

        if (end.month, end.day) != (3, 31):
            return ProviderOutput()

        start = date(end.year - 1, 4, 1)

        for item in requirements:

            if item.period_start not in (None, start):
                return ProviderOutput()

        dataset = service.acquire(
            ticker=identity.symbol,
            exchange=identity.exchange,
            fiscal_year=end.year,
        )

        # Bind returned security identity.
        if (
            dataset.get("ticker") != identity.symbol
            or dataset.get("exchange") != identity.exchange
            or dataset.get("isin") != identity.isin
        ):
            raise ValueError("SEC identity mismatch")

        candidates = normalize_sec_facts(
            dataset,
            symbol=identity.symbol,
            period_start=start,
            period_end=end,
        )

        return ProviderOutput(
            structured=candidates,
        )

    return RecoveryProvider(
        provider_id="sec_company_facts",
        source_categories=(
            "reviewed_structured_provider",
        ),
        collect=collect,
    )
