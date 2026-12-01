"""Analysis routes — HTTP → DSPPlatform.analyze_company only."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from threading import BoundedSemaphore

from dsp_platform.public_financial_research import (
    PublicFinancialResearchError,
    PublicFinancialResearchService,
)

from dsp_platform.xbrl_research_service import (
    PublicXbrlResearchError,
    PublicXbrlResearchService,
)

from production_platform.production.storage import (
    LocalFilesystemStoragePort,
)

from api_platform.api.dependencies import (
    ApiState,
    get_api_state,
    require_authenticated_actor,
)
from api_platform.api.identity_boundary import (
    canonical_research_only_enabled,
    restricted_identity_payload,
)
from dsp_platform.analysis_identity_policy import canonical_exchange
from api_platform.api.exceptions import ApiValidationError
from api_platform.api.research_orchestration_service import (
    execute_research_orchestration,
)
from api_platform.api.schemas import AnalyzeCompanyRequest, ApiResponse
from api_platform.api.tenant_isolation import stamp_report_owner
from contracts import Instrument
from contracts.enums import AssetClass

router = APIRouter(tags=["analysis"])


def _asset_class(value: str) -> AssetClass:
    cleaned = value.strip().lower()
    try:
        return AssetClass(cleaned)
    except ValueError as exc:
        msg = f"unsupported asset_class: {value!r}"
        raise ApiValidationError(msg) from exc


@router.post("/analyze/company", response_model=ApiResponse)
def analyze_company(
    body: AnalyzeCompanyRequest,
    state: ApiState = Depends(get_api_state),
    auth: dict[str, Any] = Depends(require_authenticated_actor),
) -> ApiResponse:
    """Delegate single-company analysis to ``DSPPlatform.analyze_company``.

    P1-07 — reports are stamped with the authenticated owner only.
    """
    if body.end < body.start:
        raise ApiValidationError("end date must be on or after start date")

    owner = str(auth.get("user_id") or "").strip()
    if not owner:
        raise ApiValidationError("authentication required")

    requested_class = _asset_class(body.asset_class)

    if canonical_research_only_enabled():
        payload = restricted_identity_payload(
            body.symbol,
            exchange=body.exchange,
            currency=body.currency,
            requested_asset_class=requested_class,
        )

        return ApiResponse(
            ok=False,
            capability="analyze_company",
            payload=payload,
            limitations=[
                "Independent security identity verification is required.",
                "Authoritative investment analysis is unavailable.",
            ],
            api_version=state.api_version,
        )

    instrument = Instrument(
        symbol=body.symbol.strip().upper(),
        asset_class=requested_class,
        currency=body.currency.strip().upper(),
        exchange=canonical_exchange(body.exchange) or None,
    )
    request = state.platform.make_request(
        instrument,
        body.start,
        body.end,
        include_fundamentals=body.include_fundamentals,
        include_economic=body.include_economic,
        include_valuation=body.include_valuation,
        allow_partial=body.allow_partial,
    )
    result = state.platform.analyze_company(
        request, as_decision_pack=body.as_decision_pack
    )

    report_id = f"rpt-{uuid4().hex[:12]}"
    state.reports.put(
        report_id,
        stamp_report_owner(
            {
                "capability": result.capability,
                "payload": result.payload,
                "ok": result.ok,
            },
            owner,
        ),
    )

    serialized_result = _serialize_payload(result.payload)
    limitations = list(result.limitations)
    payload = {
        "report_id": report_id,
        "result": serialized_result,
    }

    # Run the private, methodology-driven research loop against the same
    # deterministic DSP backend. Only its client-safe pack is allowed to cross
    # this boundary; prompts, provider identities, and raw responses stay in
    # the orchestrator's private result.
    research_pack: object | None = None
    if state.research_orchestrator is not None:
        # Use the same bounded execution, cancellation, capacity and public-schema
        # validation boundary as /analyse. Never call the provider orchestrator
        # directly from an HTTP request thread.
        research_pack, research_limitations = execute_research_orchestration(
            state.research_orchestrator,
            ticker=instrument.symbol,
            company=instrument.symbol,
            exchange=instrument.exchange or "",
            correlation_id=report_id,
        )
        limitations.extend(research_limitations)

    # AI is an explanation layer over the already validated DSP result. The
    # service owns provider routing, dual-provider verification, fallback, and
    # prompt privacy; the HTTP response receives only client-safe narrative.
    if state.copilot_service is not None and result.ok:
        try:
            explanation = state.copilot_service.complete(
                question_id="company_analysis",
                freeform=(
                    "Explain the validated company analysis concisely. "
                    "Do not invent or alter financial facts."
                ),
                request={"symbol": instrument.symbol},
                response={
                    "result": serialized_result,
                    "validated_research": research_pack,
                },
            )
            payload["explanation"] = {
                "content": explanation.content,
                "citations": explanation.citations,
                "unavailable": explanation.unavailable,
            }
            limitations.extend(explanation.limitations)
        except Exception:  # noqa: BLE001 — analysis remains available without AI
            limitations.append(
                "AI explanation unavailable; deterministic result returned."
            )

    return ApiResponse(
        ok=result.ok,
        capability=result.capability,
        payload=payload,
        limitations=limitations,
        errors=list(result.errors),
        api_version=state.api_version,
        platform_version=result.metadata.version,
    )


def _serialize_payload(payload: object) -> object:
    if payload is None:
        return None
    if hasattr(payload, "model_dump"):
        return payload.model_dump()  # type: ignore[no-any-return]
    if hasattr(payload, "__dict__"):
        data = {k: v for k, v in vars(payload).items() if not k.startswith("_")}
        # Best-effort JSON-friendly projection for frozen dataclasses.
        out: dict[str, object] = {}
        for key, value in data.items():
            if hasattr(value, "value"):
                out[key] = value.value
            elif hasattr(value, "symbol"):
                out[key] = {
                    "symbol": getattr(value, "symbol", None),
                    "asset_class": getattr(
                        getattr(value, "asset_class", None), "value", None
                    ),
                    "currency": getattr(value, "currency", None),
                }
            else:
                try:
                    out[key] = value
                except Exception:  # noqa: BLE001
                    out[key] = repr(value)
        return out
    return repr(payload)


_HISTORICAL_RESEARCH_CAPACITY = BoundedSemaphore(2)


class HistoricalFinancialResearchRequest(BaseModel):

    ticker: str = Field(min_length=1, max_length=32)
    exchange: str = Field(min_length=1, max_length=8)
    fiscal_year: int = Field(ge=1990, le=2100, strict=True)


@router.post("/analyze/company/historical-financials")
def analyze_historical_financials(
    body: HistoricalFinancialResearchRequest,
    auth: dict[str, Any] = Depends(require_authenticated_actor),
) -> dict[str, Any]:
    """Historical public research; never authorizes valuation."""

    owner = str(auth.get("user_id") or "").strip()

    if not owner:
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
        )

    acquired = _HISTORICAL_RESEARCH_CAPACITY.acquire(
        blocking=False
    )

    if not acquired:
        raise HTTPException(
            status_code=429,
            detail="Historical research capacity exhausted",
        )

    try:

        ticker = body.ticker.strip().upper()
        exchange = body.exchange.strip().upper()

        if body.fiscal_year == 2026:

            if exchange != "NSE" or ticker not in {
                "INFY", "HDFCBANK"
            }:
                raise PublicXbrlResearchError(
                    "Unsupported historical research request"
                )

            root = os.environ.get(
                "DSP_PUBLIC_EVIDENCE_ROOT", ""
            ).strip()

            if not root or not Path(root).is_dir():
                raise OSError(
                    "Public financial evidence unavailable"
                )

            service = PublicXbrlResearchService(
                LocalFilesystemStoragePort(root)
            )

        else:

            service = PublicFinancialResearchService()

        result = service.analyze(
            ticker,
            exchange=exchange,
            fiscal_year=body.fiscal_year,
        )

        if result.get("authorized_for_valuation") is not False:
            raise ValueError(
                "Unexpected valuation authorization"
            )

        if result.get("authenticated_provider") is not False:
            raise ValueError(
                "Unexpected provider authorization"
            )

    except (PublicFinancialResearchError, PublicXbrlResearchError):

        raise HTTPException(
            status_code=422,
            detail="Unsupported or unverified historical financial research",
        ) from None

    except (ValueError, OSError):

        raise HTTPException(
            status_code=503,
            detail="Verified historical financial evidence unavailable",
        ) from None

    finally:

        _HISTORICAL_RESEARCH_CAPACITY.release()

    return {
        "ok": True,
        "capability": "historical_public_financial_research",
        "payload": result,
        "limitations": result["limitations"],
        "errors": [],
    }
