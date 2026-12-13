"""Multi-document financial candidate aggregation.

Agreement between documents does not itself establish
independent verification or valuation authorization.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from hashlib import sha256
from urllib.parse import urlsplit
from collections import defaultdict
import re

from dsp_platform.research_retrieval.financial_document_pipeline import (
    DocumentPipelineResult,
    observation_key,
    process_discovered_pdf,
    reconcile_observations,
)

from dsp_platform.research_retrieval.financial_metric_catalogue import (
    select_metric_rules,
)

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricObservation,
)


@dataclass(frozen=True, slots=True)
class ResearchIdentity:

    symbol: str

    exchange: str

    isin: str

    currency: str

    asset_class: str

    period_end: date

    accounting_basis: str

    subtype: str | None = None


@dataclass(frozen=True, slots=True)
class RetainedFinancialDocument:

    raw: bytes

    document_sha256: str

    source_url: str

    discovery: dict

    encoding_profile: object = None


@dataclass(frozen=True, slots=True)
class MetricCoverage:

    metric: str

    status: str

    value: Decimal | None

    unit: str | None

    source_urls: tuple[str, ...]

    document_hashes: tuple[str, ...]

    financial_metrics_verified: bool = False


@dataclass(frozen=True, slots=True)
class MultiDocumentResearchResult:

    identity: ResearchIdentity

    observations: tuple[MetricObservation, ...]

    coverage: tuple[MetricCoverage, ...]

    missing_metrics: tuple[str, ...]

    conflicting_metrics: tuple[str, ...]

    document_attempts: tuple

    financial_metrics_verified: bool = False

    authorized_for_valuation: bool = False

    authorized_for_customer_display: bool = False


def validate_identity(identity):

    if not isinstance(identity, ResearchIdentity):

        raise ValueError("Invalid research identity")

    if (
        not re.fullmatch(
            r"[A-Z0-9.&_-]{1,40}",
            identity.symbol,
        )
        or not re.fullmatch(
            r"[A-Z0-9_-]{1,20}",
            identity.exchange,
        )
        or not re.fullmatch(
            r"[A-Z]{2}[A-Z0-9]{9}[0-9]",
            identity.isin,
        )
        or not re.fullmatch(
            r"[A-Z]{3}",
            identity.currency,
        )
        or type(identity.period_end) is not date
        or identity.accounting_basis not in (
            "standalone",
            "consolidated",
            "instrument",
        )
    ):

        raise ValueError("Invalid research identity")

    return select_metric_rules(
        identity.asset_class,
        subtype=identity.subtype,
    )


def merge_document_results(
    identity,
    results,
    *,
    document_attempts=(),
):

    rules = validate_identity(identity)

    if (
        not isinstance(results, tuple)
        or len(results) > 16
    ):

        raise ValueError("Invalid document results")

    required = {
        rule.metric
        for rule in rules
    }

    allowed_units = {}

    for rule in rules:

        unit = identity.currency

        if rule.value_type == "percentage":

            unit = "%"

        elif rule.value_type == "per_unit":

            unit += "/unit"

        elif rule.value_type == "per_share":

            unit += "/share"

        allowed_units[rule.metric] = unit

    allowed_units[
        "total_capital_and_liabilities"
    ] = identity.currency

    observations = []

    blocked = set()

    expected_prefix = (
        identity.symbol,
        identity.exchange,
        identity.isin,
        identity.accounting_basis,
    )

    for result in results:

        if not isinstance(
            result,
            DocumentPipelineResult,
        ):

            raise ValueError(
                "Invalid document result"
            )

        if (
            result.authorized_for_valuation
            or result.financial_metrics_verified
            or not re.fullmatch(
                r"[0-9a-f]{64}",
                result.document_sha256,
            )
        ):

            raise ValueError(
                "Invalid document authorization"
            )

        for key in result.conflicting_keys:

            if (
                not isinstance(key, tuple)
                or len(key) != 6
                or key[:4] != expected_prefix
                or type(key[4]) is not date
                or key[5] not in allowed_units
            ):

                raise ValueError(
                    "Invalid conflict identity"
                )

            blocked.add(key)

        for item in result.observations:

            if not isinstance(
                item,
                MetricObservation,
            ):

                raise ValueError(
                    "Invalid financial observation"
                )

            if (
                observation_key(item)[:4]
                    != expected_prefix
                or item.document_sha256
                    != result.document_sha256
                or type(item.period_end) is not date
                or item.metric not in allowed_units
                or item.normalized_unit
                    != allowed_units[item.metric]
                or not isinstance(
                    item.normalized_value,
                    Decimal,
                )
                or not item.normalized_value.is_finite()
                or item.financial_metrics_verified
                or item.authorized_for_valuation
            ):

                raise ValueError(
                    "Invalid financial candidate context"
                )

            observations.append(item)

            if len(observations) > 16384:

                raise ValueError(
                    "Observation limit exceeded"
                )

    accepted, conflicts = reconcile_observations(
        observations,
        blocked_keys=blocked,
    )

    current = defaultdict(list)

    for item in accepted:

        if item.period_end == identity.period_end:

            current[item.metric].append(item)

    conflict_metrics = {
        key[5]
        for key in conflicts
        if key[4] == identity.period_end
    }

    coverage = []

    missing = []

    for metric in sorted(required):

        items = current.get(metric, [])

        if metric in conflict_metrics:

            status = "conflicting"

            value = None

            unit = None

            items = [
                item
                for item in observations
                if item.metric == metric
                and item.period_end
                    == identity.period_end
            ]

        elif not items:

            status = "missing"

            value = None

            unit = None

            missing.append(metric)

        else:

            value = items[0].normalized_value

            unit = items[0].normalized_unit

            hashes = {
                item.document_sha256
                for item in items
            }

            status = (
                "multiple_documents_agree"
                if len(hashes) > 1
                else "single_document_candidate"
            )

        coverage.append(
            MetricCoverage(
                metric=metric,
                status=status,
                value=value,
                unit=unit,
                source_urls=tuple(sorted({
                    item.source_url
                    for item in items
                })),
                document_hashes=tuple(sorted({
                    item.document_sha256
                    for item in items
                })),
            )
        )

    return MultiDocumentResearchResult(
        identity=identity,
        observations=accepted,
        coverage=tuple(coverage),
        missing_metrics=tuple(missing),
        conflicting_metrics=tuple(
            sorted(conflict_metrics)
        ),
        document_attempts=tuple(
            document_attempts
        ),
    )


def research_retained_documents(
    identity,
    documents,
    *,
    max_documents=4,
):

    validate_identity(identity)

    if (
        not isinstance(documents, tuple)
        or len(documents) > 16
        or type(max_documents) is not int
        or not 1 <= max_documents <= 8
    ):

        raise ValueError(
            "Invalid document collection"
        )

    attempts = []

    results = []

    seen = set()

    for document in documents[:max_documents]:

        if not isinstance(
            document,
            RetainedFinancialDocument,
        ):

            raise ValueError(
                "Invalid retained document"
            )

        digest = document.document_sha256

        try:

            parsed = urlsplit(
                document.source_url
            )

            if (
                parsed.scheme != "https"
                or not parsed.hostname
                or parsed.username is not None
                or parsed.password is not None
                or parsed.fragment
                or not isinstance(
                    document.raw,
                    bytes,
                )
                or not 0 < len(document.raw)
                    <= 20_000_000
                or not document.raw.startswith(
                    b"%PDF-"
                )
                or sha256(
                    document.raw
                ).hexdigest() != digest
            ):

                raise ValueError(
                    "Invalid retained PDF"
                )

            if digest in seen:

                attempts.append((
                    document.source_url,
                    "duplicate_document",
                ))

                continue

            result = process_discovered_pdf(
                document.raw,
                digest,
                document.discovery,
                symbol=identity.symbol,
                exchange=identity.exchange,
                isin=identity.isin,
                currency=identity.currency,
                asset_class=identity.asset_class,
                subtype=identity.subtype,
                source_url=document.source_url,
                period_end=identity.period_end,
                accounting_basis=identity.accounting_basis,
                encoding_profile=document.encoding_profile,
            )

            results.append(result)

            seen.add(digest)

            attempts.append((
                document.source_url,
                "processed_for_review",
            ))

        except Exception as exc:

            attempts.append((
                document.source_url,
                "document_unavailable",
                type(exc).__name__,
            ))

    return merge_document_results(
        identity,
        tuple(results),
        document_attempts=tuple(attempts),
    )
