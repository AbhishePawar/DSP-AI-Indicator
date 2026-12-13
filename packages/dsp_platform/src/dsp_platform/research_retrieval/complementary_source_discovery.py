"""Discover complementary sources for unresolved
financial research requirements.

Discovery does not authorize acquisition, financial
verification, valuation or customer display.
"""

from dataclasses import dataclass
from urllib.parse import urlsplit
import re

from dsp_platform.research_retrieval.unified_financial_research import (
    UnifiedResearchResult,
)

from dsp_platform.research_retrieval.multi_document_research import (
    validate_identity,
)

from llm_adapters.research_discovery_router import (
    route_discovery,
)


@dataclass(frozen=True, slots=True)
class DiscoveryRequirement:

    query: str
    metrics: tuple[str, ...]
    preferred_sources: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class ComplementarySource:

    url: str
    title: str
    requested_metrics: tuple[str, ...]
    source_access_approved: bool = False
    identity_verified: bool = False
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False


@dataclass(frozen=True, slots=True)
class ComplementaryDiscoveryResult:

    sources: tuple[ComplementarySource, ...]
    attempts: tuple
    unresolved_metrics: tuple[str, ...]
    authorized_for_acquisition: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


def build_discovery_requirements(research):

    if (
        not isinstance(research, UnifiedResearchResult)
        or research.authorized_for_valuation
        or research.financial_metrics_verified
        or research.authorized_for_customer_display
    ):
        raise ValueError("Invalid research context")

    identity = research.identity

    validate_identity(identity)

    grouped = {}

    for requirement in research.recovery_requirements:

        key = (
            requirement.period_start,
            requirement.period_end,
            requirement.currency,
            requirement.accounting_basis,
            requirement.preferred_sources,
        )

        grouped.setdefault(
            key, []
        ).append(requirement.metric)

    result = []

    for key, metrics in grouped.items():

        start, end, currency, basis, categories = key

        metrics = tuple(
            sorted(set(metrics))
        )

        # Limit each query to a manageable set
        # of complementary financial requirements.
        for index in range(0, len(metrics), 8):

            batch = metrics[index:index + 8]

            names = ", ".join(
                metric.replace("_", " ")
                for metric in batch
            )

            query = (
                f"Find official published financial evidence "
                f"for security {identity.symbol}, "
                f"exchange {identity.exchange}, "
                f"ISIN {identity.isin}, "
                f"asset class {identity.asset_class}, "
                f"subtype {identity.subtype or 'general'}, "
                f"reporting currency {currency}, "
                f"accounting basis {basis}, "
                f"reporting period ending {end}. "
            )

            if start is not None:

                query += (
                    f"Reporting period beginning {start}. "
                )

            query += (
                f"Missing financial metrics: {names}. "
                f"Preferred sources: "
                f"{', '.join(categories)}. "
                f"Find issuer reports, official exchange "
                f"filings, regulator disclosures, or "
                f"eligible structured sources. "
                f"Return direct source URLs. "
                f"Do not estimate values, substitute "
                f"different periods or mix accounting bases."
            )

            if len(query) > 4000:

                raise ValueError("Discovery query too large")

            result.append(
                DiscoveryRequirement(
                    query=query,
                    metrics=batch,
                    preferred_sources=categories,
                )
            )

    return tuple(result)


def eligible_source(source):

    url = getattr(source, "url", None)

    if (
        not isinstance(url, str)
        or not 1 <= len(url) <= 4096
        or re.search(r"[\x00-\x20\\]", url)
    ):
        return False

    try:

        parsed = urlsplit(url)

        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and parsed.username is None
            and parsed.password is None
            and parsed.port in (None, 443)
            and parsed.hostname.lower()
                != "vertexaisearch.cloud.google.com"
        )

    except ValueError:

        return False


def discover_missing_financial_sources(
    research,
    *,
    mode="fallback",
    allow_discovery=False,
    max_queries=2,
    router=None,
):

    requirements = build_discovery_requirements(
        research
    )

    if (
        mode not in (
            "openai",
            "gemini",
            "fallback",
            "complementary",
        )
        or type(max_queries) is not int
        or not 1 <= max_queries <= 4
    ):
        raise ValueError("Invalid discovery configuration")

    unresolved = tuple(sorted({
        metric
        for item in requirements
        for metric in item.metrics
    }))

    if allow_discovery is not True:

        return ComplementaryDiscoveryResult(
            sources=(),
            attempts=(),
            unresolved_metrics=unresolved,
        )

    discover = (
        router
        if router is not None
        else route_discovery
    )

    found = {}
    attempts = []

    for requirement in requirements[:max_queries]:

        try:

            response = discover(
                requirement.query,
                mode=mode,
                eligible=eligible_source,
            )

            count = 0

            if response.status == "discovered":

                for source in response.sources[:20]:

                    if not eligible_source(source):
                        continue

                    if (
                        source.url not in found
                        and len(found) >= 40
                    ):
                        break

                    previous = found.get(source.url)

                    metrics = set(requirement.metrics)

                    if previous is not None:

                        metrics.update(
                            previous.requested_metrics
                        )

                    found[source.url] = (
                        ComplementarySource(
                            url=source.url,
                            title=str(
                                source.title or ""
                            )[:500],
                            requested_metrics=tuple(
                                sorted(metrics)
                            ),
                        )
                    )

                    count += 1

            attempts.append({
                "mode": mode,
                "metrics": requirement.metrics,
                "status": response.status,
                "source_count": count,
                "limitation": response.limitation,
            })

        except Exception as exc:

            attempts.append({
                "mode": mode,
                "metrics": requirement.metrics,
                "status": "provider_failed",
                "source_count": 0,
                "limitation": type(exc).__name__,
            })

    # Discovering a URL does not resolve the
    # associated financial metric.

    return ComplementaryDiscoveryResult(
        sources=tuple(found.values()),
        attempts=tuple(attempts),
        unresolved_metrics=unresolved,
    )
