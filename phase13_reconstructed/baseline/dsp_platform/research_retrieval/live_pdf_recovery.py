"""Acquire explicitly reviewed financial document URLs.

Acquisition and extraction produce research candidates.
No automatic source approval or financial authorization.
"""

from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from urllib.parse import urlsplit
from datetime import datetime, timezone
import json
import os
import tempfile
import re

from dsp_platform.research_retrieval.url_safety import (
    DefaultSafeHttpFetcher,
    UrlSafetyPolicy,
)

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
    validate_identity,
)

from dsp_platform.research_retrieval.pdf_recovery_provider import (
    ReviewedPdfInput,
    pdf_recovery_provider,
)

from dsp_platform.research_retrieval.unified_research_recovery import (
    RecoveryProvider,
    ProviderOutput,
)


@dataclass(frozen=True, slots=True)
class ReviewedPdfRoute:

    identity: ResearchIdentity
    url: str
    review_reference: str


def atomic_private_write(path, content):

    fd, name = tempfile.mkstemp(
        dir=path.parent,
        prefix=".candidate-",
    )

    try:

        with os.fdopen(fd, "wb") as handle:

            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())

        os.replace(name, path)

    finally:

        if os.path.exists(name):

            os.unlink(name)


def acquire_reviewed_pdf(
    route,
    identity,
    evidence_root,
    *,
    access_policy,
    fetcher=None,
):

    validate_identity(identity)

    if (
        not isinstance(route, ReviewedPdfRoute)
        or route.identity != identity
        or not isinstance(route.review_reference, str)
        or not route.review_reference.strip()
        or len(route.review_reference) > 500
    ):

        raise ValueError("Invalid reviewed route")

    url = urlsplit(route.url)

    if (
        url.scheme != "https"
        or not url.hostname
        or url.username is not None
        or url.password is not None
        or url.query
        or url.fragment
        or url.port not in (None, 443)
        or len(route.url) > 4096
        or not url.path.lower().endswith(".pdf")
        or re.search(r"[\x00-\x20\\]", route.url)
    ):

        raise ValueError("Invalid source URL")

    if access_policy(route) is not True:

        raise PermissionError("Source access not approved")

    root = Path(evidence_root)

    if (
        not root.is_absolute()
        or not root.is_dir()
        or root.is_symlink()
        or root.stat().st_uid != os.getuid()
        or root.stat().st_mode & 0o077
    ):

        raise PermissionError("Invalid evidence directory")

    client = (
        fetcher
        if fetcher is not None
        else DefaultSafeHttpFetcher(
            policy=UrlSafetyPolicy(
                timeout_seconds=20,
                max_body_bytes=20_000_000,
                max_redirects=0,
            )
        )
    )

    document, raw = client.fetch_raw(route.url)

    if (
        document.status_code != 200
        or document.url != route.url
        or document.final_url != route.url
        or document.redirect_chain
        or not isinstance(raw, bytes)
        or not 0 < len(raw) <= 20_000_000
        or not raw.startswith(b"%PDF-")
        or document.content_type.split(";")[0]
            .strip().lower() != "application/pdf"
    ):

        raise ValueError("Invalid PDF response")

    digest = sha256(raw).hexdigest()

    if document.content_hash != digest:

        raise ValueError("Document hash mismatch")

    destination = root / f"{digest}.pdf"

    if destination.is_symlink():

        raise PermissionError("Unsafe retention destination")

    if destination.exists():

        if sha256(
            destination.read_bytes()
        ).hexdigest() != digest:

            raise ValueError("Retained evidence mismatch")

    else:

        atomic_private_write(destination, raw)

    manifest = {
        "symbol": identity.symbol,
        "exchange": identity.exchange,
        "isin": identity.isin,
        "period_end": str(identity.period_end),
        "accounting_basis": identity.accounting_basis,
        "source_url": route.url,
        "document_sha256": digest,
        "raw_file": destination.name,
        "raw_bytes": len(raw),
        "retrieved_at": datetime.now(
            timezone.utc
        ).isoformat(),
        "review_reference": route.review_reference,
        "identity_independently_verified": False,
        "financial_metrics_verified": False,
        "authorized_for_valuation": False,
    }

    manifest_key = sha256(
        json.dumps(
            manifest,
            sort_keys=True,
        ).encode()
    ).hexdigest()

    atomic_private_write(
        root / f"{manifest_key}.json",
        json.dumps(
            manifest,
            indent=2,
            allow_nan=False,
        ).encode(),
    )

    return ReviewedPdfInput(
        identity=identity,
        raw=raw,
        document_sha256=digest,
        source_url=route.url,
        review_reference=route.review_reference,
    )


def live_pdf_recovery_provider(
    routes,
    evidence_root,
    *,
    access_policy,
    max_documents=2,
    provider_id="live_reviewed_pdf",
    fetcher=None,
):

    if (
        not isinstance(routes, tuple)
        or len(routes) > 16
        or not all(
            isinstance(route, ReviewedPdfRoute)
            for route in routes
        )
        or not callable(access_policy)
        or type(max_documents) is not int
        or not 1 <= max_documents <= 4
    ):

        raise ValueError("Invalid live PDF configuration")

    def collect(identity, requirements):

        documents = []
        failures = []
        attempted = set()

        for route in routes:

            if route.identity != identity:
                continue

            if route.url in attempted:
                continue

            if len(attempted) >= max_documents:
                break

            attempted.add(route.url)

            try:

                item = acquire_reviewed_pdf(
                    route,
                    identity,
                    evidence_root,
                    access_policy=access_policy,
                    fetcher=fetcher,
                )

                documents.append(item)

                print(
                    "ACQUIRED:",
                    identity.symbol,
                    route.url,
                    len(item.raw),
                    item.document_sha256,
                    flush=True,
                )

            except Exception as exc:

                failures.append(type(exc).__name__)

                print(
                    "ACQUISITION FAILED:",
                    identity.symbol,
                    route.url,
                    type(exc).__name__,
                    str(exc)[:300],
                    flush=True,
                )

        if not documents:

            if failures:

                raise RuntimeError(
                    "All reviewed source acquisitions failed"
                )

            return ProviderOutput()

        provider = pdf_recovery_provider(
            tuple(documents),
            max_documents=max_documents,
        )

        return provider.collect(
            identity,
            requirements,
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
