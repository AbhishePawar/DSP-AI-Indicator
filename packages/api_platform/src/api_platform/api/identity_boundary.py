"""Server-controlled canonical identity boundary.

Research-only mode never invokes an authoritative
investment engine or recommendation-producing AI workflow.
"""

from __future__ import annotations

import os

from fastapi import HTTPException

from contracts.enums import AssetClass

from api_platform.api.automatic_source_discovery import maybe_discover_sources
from api_platform.api.indianapi_candidate_research import maybe_indianapi_candidates
from api_platform.api.automatic_document_retrieval import maybe_retrieve_documents
from dsp_platform import get_asset_resolver
from dsp_platform import ReferenceSnapshotError

from dsp_platform import (
    assess_analysis_identity,
    canonical_exchange,
)


def canonical_research_only_enabled() -> bool:
    mode = os.getenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        "legacy",
    ).strip().lower()

    if mode not in {"legacy", "research_only"}:
        raise HTTPException(
            status_code=503,
            detail="Invalid canonical identity configuration.",
        )

    snapshot_configured = bool(
        os.getenv("DSP_REFERENCE_SNAPSHOT_ROOT", "").strip()
        or os.getenv("DSP_REFERENCE_SNAPSHOT_ID", "").strip()
    )

    if snapshot_configured and mode != "research_only":
        raise HTTPException(
            status_code=503,
            detail="Reference catalog requires research-only mode.",
        )

    if snapshot_configured:
        try:
            get_asset_resolver()
        except ReferenceSnapshotError:
            raise HTTPException(
                status_code=503,
                detail="Configured reference catalog unavailable.",
            ) from None

    return mode == "research_only"


def restricted_identity_payload(
    query: str,
    *,
    exchange: str | None,
    currency: str | None = None,
    requested_asset_class: AssetClass | None = None,
) -> dict:

    venue = canonical_exchange(exchange)

    if venue in {"NSE", "BSE", "AMFI", "MCX"}:
        trading_currency = currency or "INR"
    else:
        trading_currency = currency

    payload = {
        "analysis_mode": "identity_research_only",
        "authorized_for_valuation": False,
        "authorized_for_buffett": False,
        "financial_evidence_verified": False,
        "independently_verified": False,
        "investment_recommendation": None,
        "valuation": None,
        "buffett_score": None,
        "research_execution": "not_started",
        "identity_assessment": None,
        "historical_research_available": False,
    }

    # Do not silently select a country or exchange for
    # a symbol that may represent multiple securities.

    if not venue or not trading_currency:
        payload["identity_assessment"] = {
            "query": query,
            "status": "missing_market_context",
            "reason": (
                "Specify the exchange and applicable trading currency."
            ),
            "independently_verified": False,
            "allows_authoritative_valuation": False,
            "allows_authoritative_buffett": False,
            "requires_identity_research": True,
        }
        return payload

    try:
        decision = assess_analysis_identity(
            query,
            exchange=venue,
            currency=trading_currency,
            requested_asset_class=requested_asset_class,
            resolver=get_asset_resolver(),
        )
    except ReferenceSnapshotError:
        raise HTTPException(
            status_code=503,
            detail="Configured reference catalog unavailable.",
        ) from None

    payload["identity_assessment"] = (
        decision.to_public_dict()
    )

    candidate = maybe_indianapi_candidates(
        payload["identity_assessment"]
    )

    if candidate is not None:

        payload["indianapi_research"] = candidate

        payload["research_execution"] = (
            "indianapi_" + candidate["status"]
        )

    discovery = maybe_discover_sources(payload["identity_assessment"])
    if discovery is not None:
        payload["source_discovery"] = discovery
        payload["research_execution"] = {
            "discovered": "source_discovery_completed",
            "unavailable": "source_discovery_unavailable",
            "deferred": "source_discovery_deferred",
        }[discovery["status"]]

    retrieval = maybe_retrieve_documents(payload["identity_assessment"], discovery)
    if retrieval is not None:
        payload["document_retrieval"] = retrieval
        payload["research_execution"] = "document_retrieval_" + retrieval["status"]

    # Existing historical research pilot has explicit coverage
    # for these two NSE issuers. It remains non-authoritative.

    if (
        decision.status.value in {
            "legacy_identity",
            "reference_candidate",
        }
        and decision.identity is not None
        and decision.identity.exchange == "NSE"
        and decision.identity.symbol in {
            "INFY",
            "HDFCBANK",
        }
    ):
        payload["historical_research_available"] = True

        payload["historical_research_request"] = {
            "method": "POST",
            "path": (
                "/api/v1/analyze/company/"
                "historical-financials"
            ),
            "body": {
                "ticker": decision.identity.symbol,
                "exchange": "NSE",
                "fiscal_year": 2026,
            },
        }

    return payload
