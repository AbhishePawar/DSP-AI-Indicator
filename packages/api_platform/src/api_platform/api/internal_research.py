"""Administrator-only entry point for bounded candidate research.

The request is an operator-supplied research context, not independently
verified identity. No raw vendor or document values are returned. Reviewed public document
candidates may be loaded from an explicitly approved private cache.
All network capabilities are separately enabled by server configuration.
"""
from collections import deque
from datetime import date
from threading import Lock
from time import monotonic
from typing import Literal
import os

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from api_platform.api.dependencies import require_admin_access
from dsp_platform.research_retrieval.amfi_identity import valid_isin
from dsp_platform.research_retrieval.amfi_case_provider import AmfiCaseProvider
from dsp_platform.research_retrieval.indianapi_primary import IndianApiPrimary
from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity, validate_identity,
)
from dsp_platform.research_retrieval.research_case import run_research_case
from dsp_platform.research_retrieval.approved_pdf_provider import (
    approved_pdf_provider, load_approved_routes,
)
from dsp_platform.research_retrieval.approved_pdf_persistence import persist_approved_recovery
from dsp_platform.research_retrieval.reviewed_document_cache import ReviewedDocumentCache, POLICY_VERSION
from dsp_platform.research_retrieval.sec_company_facts import ISSUERS
from dsp_platform.research_retrieval.unified_research_recovery import sec_recovery_provider

router = APIRouter(tags=["internal-research"], dependencies=[Depends(require_admin_access)])

_lock = Lock()
_attempts = deque()
_busy = False
_client = None


class InternalResearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    symbol: str = Field(pattern=r"^[A-Z0-9.&_-]{1,40}$")
    exchange: str = Field(pattern=r"^[A-Z0-9_-]{1,20}$")
    isin: str = Field(pattern=r"^[A-Z]{2}[A-Z0-9]{9}[0-9]$")
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    asset_class: Literal["equity", "fund", "etf", "fixed_income"]
    subtype: Literal["bank", "nbfc", "reit", "invit"] | None = None
    period_end: date
    period_start: date | None = None
    accounting_basis: Literal["consolidated", "standalone", "instrument"]


def _flag(name):
    return os.getenv(name, "").strip().lower() == "true"


def _vendor_client():
    global _client
    if not (_flag("DSP_INDIANAPI_ENABLED") and _flag("DSP_INDIANAPI_ACCESS_AUTHORIZED")):
        return None
    if _client is None:
        _client = IndianApiPrimary(
            api_key=os.getenv("DSP_INDIANAPI_API_KEY", ""),
            host=os.getenv("DSP_INDIANAPI_HOST", "stock.indianapi.in"),
            enabled=True, access_authorized=True,
        )
    return _client


def _providers(identity):
    issuer = ISSUERS.get((identity.exchange, identity.symbol))
    if (_flag("DSP_INTERNAL_RESEARCH_SEC_ENABLED") and issuer
            and identity.asset_class == "equity" and issuer["isin"] == identity.isin
            and (identity.period_end.month, identity.period_end.day) == (3, 31)):
        return (sec_recovery_provider(),)
    return ()


def _claim_capacity():
    global _busy
    with _lock:
        now = monotonic()
        while _attempts and now - _attempts[0] >= 3600:
            _attempts.popleft()
        if _busy or len(_attempts) >= 6 or (_attempts and now - _attempts[-1] < 60):
            raise HTTPException(429, "Internal research capacity deferred")
        _attempts.append(now)
        _busy = True


def _release_capacity():
    global _busy
    with _lock:
        _busy = False


@router.post("/admin/research/case")
def internal_research_case(body: InternalResearchRequest, response: Response, request: Request):
    response.headers["Cache-Control"] = "no-store"
    if not _flag("DSP_INTERNAL_RESEARCH_ENABLED"):
        raise HTTPException(503, "Internal research disabled")
    if os.getenv("DSP_ENVIRONMENT", "").strip().lower() not in {"test", "staging", "production"}:
        raise HTTPException(503, "Internal research environment unavailable")
    identity = ResearchIdentity(
        body.symbol, body.exchange, body.isin, body.currency, body.asset_class,
        body.period_end, body.accounting_basis, body.subtype,
    )
    try:
        validate_identity(identity)
        if not valid_isin(identity.isin) or not date(1990, 1, 1) <= body.period_end <= date.today():
            raise ValueError("Invalid identity or date")
        if body.period_start is not None and not date(1990, 1, 1) <= body.period_start < body.period_end:
            raise ValueError("Invalid duration")
        instrument = body.asset_class in {"fund", "etf", "fixed_income"} and body.subtype is None
        if instrument != (body.accounting_basis == "instrument"):
            raise ValueError("Invalid accounting basis")
    except ValueError:
        raise HTTPException(422, "Invalid research context") from None

    allow_network = _flag("DSP_INTERNAL_RESEARCH_NETWORK_ENABLED")
    _claim_capacity()
    try:
        client = None
        if allow_network:
            try:
                client = _vendor_client()
            except Exception:
                # A misconfigured provider must not block complementary research.
                pass
        retained = ()
        database = None
        policy_version = os.getenv("DSP_PUBLIC_EVIDENCE_POLICY_VERSION", POLICY_VERSION)
        cache_status = "disabled"
        if _flag("DSP_INTERNAL_RESEARCH_CACHE_ENABLED") and _flag("DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED"):
            cache_status = "unavailable_or_miss"
            try:
                state = getattr(request.app.state, "api", None)
                database = getattr(getattr(state, "infrastructure", None), "database", None)
                if database is not None:
                    retained = ReviewedDocumentCache(
                        database, policy_version=policy_version,
                    ).load(identity, body.period_start, retention_authorized=True)
                    if retained:
                        cache_status = "hit"
            except Exception:
                # Cache failure is isolated from the research providers.
                retained = ()
        providers = _providers(identity) if allow_network else ()
        routes = ()
        document_route_status = "disabled"
        if allow_network and _flag("DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED"):
            document_route_status = "no_approved_route"
            try:
                routes = load_approved_routes(os.getenv("DSP_INTERNAL_REVIEWED_PDF_ROUTES", "[]"))
                pdf_provider = approved_pdf_provider(
                    identity, body.period_start, routes,
                    known_hashes=tuple(doc.document_sha256 for doc in retained),
                )
                if pdf_provider is not None:
                    providers += (pdf_provider,)
                    document_route_status = "approved_route_available"
            except Exception:
                document_route_status = "configuration_unavailable"
        result = run_research_case(
            identity, period_start=body.period_start, initial_documents=retained,
            providers=providers,
            indianapi_client=client, allow_recovery=allow_network,
            amfi_provider=AmfiCaseProvider() if allow_network and _flag("DSP_INTERNAL_RESEARCH_AMFI_ENABLED") else None,
            vendor_access_authorized=client is not None,
            allow_discovery=allow_network and _flag("DSP_INTERNAL_RESEARCH_DISCOVERY_ENABLED"),
            discovery_mode="openai", max_provider_calls=2, max_discovery_queries=1,
        )
        persistence_status = "disabled"
        if (allow_network and _flag("DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED")
                and _flag("DSP_INTERNAL_RESEARCH_CACHE_ENABLED")
                and _flag("DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED")
                and _flag("DSP_INTERNAL_RESEARCH_AUTO_PERSIST_ENABLED")):
            persistence_status = "no_new_documents"
            if document_route_status == "approved_route_available":
                persistence_status = persist_approved_recovery(
                    database, identity, body.period_start, retained=retained,
                    documents=result.recovery.documents, routes=routes,
                    policy_version=policy_version, retention_authorized=True,
                )
        research = result.recovery.research
        # Allowlist status fields only. Never serialize the full research object.
        return {
            "ok": True,
            "status": research.status,
            "identity_context": "operator_supplied_unverified",
            "provider_status": result.vendor_status,
            "vendor_numeric_candidates": result.vendor_numeric_candidates,
            "amfi_status": result.amfi_status,
            "amfi_candidate_count": int(result.amfi_candidate is not None),
            "document_candidate_count": len(research.document_research.observations),
            "reviewed_document_cache_status": cache_status,
            "retained_document_count": len(retained),
            "reviewed_pdf_route_status": document_route_status,
            "reviewed_pdf_persistence_status": persistence_status,
            "structured_candidate_count": len(result.recovery.structured_candidates),
            "missing_or_conflicting_metrics": [r.metric for r in research.recovery_requirements],
            "provider_attempts": [{"provider": a.provider_id, "status": a.status}
                                  for a in result.recovery.attempts],
            "discovered_source_count": len(result.discovery.sources) if result.discovery is not None else 0,
            "financial_metrics_verified": False,
            "authorized_for_valuation": False,
            "authorized_for_customer_display": False,
        }
    except Exception:
        raise HTTPException(503, "Internal research unavailable") from None
    finally:
        _release_capacity()
