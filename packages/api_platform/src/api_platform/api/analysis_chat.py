"""Use only server-owned investment provenance as analysis chat evidence."""
from __future__ import annotations
from typing import Any
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from dsp_platform.investment_provenance import (
    InvestmentProvenanceForbidden, get_investment_provenance_store,
)


class AnalysisChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    analysis_id: str = Field(min_length=1, max_length=128)
    ticker: str = Field(min_length=1, max_length=32)
    exchange: str = Field(min_length=1, max_length=32)
    question: str = Field(min_length=1, max_length=4000)
    section_context: str = Field(default="", max_length=200)


def load_owned_analysis(body: AnalysisChatRequest, actor: dict[str, Any]):
    owner = str(actor.get("user_id") or "").strip()
    if not owner:
        raise HTTPException(status_code=401, detail="Authentication required")
    from api_platform.api.routers.composition import _actor_org_id
    org = _actor_org_id(actor)
    try:
        store = get_investment_provenance_store()
        store.ensure_fresh()
        record = store.get(body.analysis_id, actor_user_id=owner, org_id=org)
    except InvestmentProvenanceForbidden:
        raise HTTPException(status_code=404, detail="Analysis unavailable") from None
    except Exception:
        raise HTTPException(status_code=503, detail="Analysis evidence unavailable") from None
    if (record is None or record.owner_user_id != owner
            or record.analysis_id != body.analysis_id
            or (record.org_id is not None and record.org_id != org)
            or record.ticker.strip().upper() != body.ticker.upper()
            or str(record.exchange or "").strip().upper() != body.exchange.upper()):
        raise HTTPException(status_code=404, detail="Analysis unavailable")
    source, financial, valuation, conclusion = (
        record.source_evidence, record.financial_validation, record.valuation, record.conclusion)
    if (not record.immutable or not record.auditable
            or source.get("authenticated") is not True
            or source.get("share_count_verified") is not True
            or source.get("shares_source") != "verified_source"
            or financial.get("available") is not True
            or financial.get("status") != "succeeded"
            or valuation.get("available") is not True
            or valuation.get("status") != "succeeded"
            or conclusion.get("pipeline_ok") is not True
            or not conclusion.get("recommendation")):
        raise HTTPException(status_code=422, detail="Eligible analysis evidence unavailable")
    request = {"ticker": record.ticker, "exchange": record.exchange, "company": record.company}
    response = {"ok": True, "analysis_id": record.analysis_id, "payload": {
        "ok": True, "ticker": record.ticker, "exchange": record.exchange,
        "financial_validation": financial, "valuation": valuation,
        "buffett_authority": record.buffett,
        "recommendation_summary": {
            "decision": conclusion.get("recommendation"),
            "score": conclusion.get("recommendation_score"),
            "confidence": conclusion.get("recommendation_confidence"),
            "margin_of_safety": valuation.get("margin_of_safety"),
        },
        "source_evidence": {k: source.get(k) for k in (
            "authenticated", "reporting_currency", "statement_basis",
            "statement_retrieved_at", "quote_retrieved_at")},
        "limitations": ["Explanation limited to persisted evidence. Unavailable metrics must not be inferred."],
    }}
    return request, response
