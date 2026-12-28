"""Connect retained financial PDFs to unified recovery.

Document identity bindings must be established by
a trusted upstream review process. They do not grant
financial verification or valuation authorization.
"""

from dataclasses import dataclass
from hashlib import sha256
from urllib.parse import urlsplit
import json
import re
import subprocess
import sys

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    validate_identity,
)

from dsp_platform.research_retrieval.financial_document_pipeline import (
    process_discovered_pdf,
)

from dsp_platform.research_retrieval.unified_research_recovery import (
    ProviderOutput,
    RecoveryProvider,
)


@dataclass(frozen=True, slots=True)
class ReviewedPdfInput:

    identity: ResearchIdentity
    raw: bytes
    document_sha256: str
    source_url: str
    review_reference: str
    discovery: dict | None = None
    encoding_profile: object = None


def validate_pdf(document, identity):

    if not isinstance(document, ReviewedPdfInput):
        raise ValueError("Invalid PDF input")

    if document.identity != identity:
        raise ValueError("Document identity mismatch")

    if (
        not isinstance(document.review_reference, str)
        or not document.review_reference.strip()
        or len(document.review_reference) > 500
    ):
        raise ValueError("Missing identity review reference")

    if (
        not isinstance(document.raw, bytes)
        or not 0 < len(document.raw) <= 20_000_000
        or not document.raw.startswith(b"%PDF-")
        or not re.fullmatch(
            r"[0-9a-f]{64}",
            document.document_sha256,
        )
        or sha256(document.raw).hexdigest()
            != document.document_sha256
    ):
        raise ValueError("Invalid PDF integrity")

    url = urlsplit(document.source_url)

    if (
        url.scheme != "https"
        or not url.hostname
        or url.username is not None
        or url.password is not None
        or url.fragment
        or url.port not in (None, 443)
    ):
        raise ValueError("Invalid document source")


def automatic_discovery(document):

    result = subprocess.run(
        (
            sys.executable,
            "-m",
            "dsp_platform.research_retrieval."
            "financial_scan_worker",
            document.document_sha256,
            "800",
        ),
        input=document.raw,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        timeout=310,
        check=True,
    )

    if len(result.stdout) > 16_000_000:
        raise ValueError("Discovery result too large")

    discovery = json.loads(result.stdout)

    validate_discovery(document, discovery)

    return discovery


def validate_discovery(document, discovery):

    if (
        not isinstance(discovery, dict)
        or discovery.get("document_sha256")
            != document.document_sha256
        or discovery.get("authorized_for_valuation")
            is not False
        or discovery.get("financial_metrics_verified")
            is not False
        or not isinstance(
            discovery.get("candidates"), list
        )
        or len(discovery["candidates"]) > 10000
    ):
        raise ValueError("Invalid discovery evidence")


def pdf_recovery_provider(
    documents,
    *,
    provider_id="reviewed_pdf_recovery",
    max_documents=3,
    discovery_runner=None,
):

    if (
        not isinstance(documents, tuple)
        or len(documents) > 16
        or not all(
            isinstance(item, ReviewedPdfInput)
            for item in documents
        )
        or type(max_documents) is not int
        or not 1 <= max_documents <= 4
    ):
        raise ValueError("Invalid PDF collection")

    scanner = (
        discovery_runner
        if discovery_runner is not None
        else automatic_discovery
    )

    def collect(identity, requirements):

        validate_identity(identity)

        results = []
        seen = set()
        attempts = 0
        failures = 0

        for document in documents:

            if document.identity != identity:
                continue

            if document.document_sha256 in seen:
                continue

            if attempts >= max_documents:
                break

            attempts += 1

            try:

                validate_pdf(document, identity)

                discovery = document.discovery

                if discovery is None:
                    discovery = scanner(document)

                validate_discovery(
                    document, discovery
                )

                result = process_discovered_pdf(
                    document.raw,
                    document.document_sha256,
                    discovery,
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

                if (
                    result.authorized_for_valuation
                    or result.financial_metrics_verified
                ):
                    raise ValueError(
                        "Invalid financial authorization"
                    )

                results.append(result)

                seen.add(document.document_sha256)

            except Exception:

                failures += 1

        if not results and failures:
            raise RuntimeError(
                "All matching PDF attempts failed"
            )

        return ProviderOutput(
            documents=tuple(results),
        )

    return RecoveryProvider(
        provider_id=provider_id,
        source_categories=(
            "issuer_annual_report",
            "issuer_financial_results",
            "issuer_disclosure",
            "exchange_filing",
            "exchange_debt_filing",
            "annual_report",
            "trust_disclosure",
            "regulatory_disclosure",
            "asset_manager",
            "scheme_factsheet",
        ),
        collect=collect,
    )
