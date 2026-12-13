from types import SimpleNamespace
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from api_platform.api.buffett_integrity import eligible_buffett_payload
from api_platform.api import analysis_chat as chat
from api_platform.api.routers import copilot
from api_platform.api.dependencies import require_authenticated_actor, get_api_state
from security_platform.security.middleware import PATH_PERMISSIONS
from security_platform.security.permissions import Permission


def eligible_payload():
    return {"ok": True, "has_financial_analysis": True, "has_valuation": True,
            "has_business_quality": True, "has_investment_recommendation": True,
            "source_evidence": {"authenticated": True, "share_count_verified": True,
                                "shares_source": "verified_source"},
            "server_valuation": {"authority": "server", "current_market_price": 100,
                                 "intrinsic_value_per_share": 125},
            "recommendation_summary": {"decision": "Synthetic fixture"},
            "stage_summaries": [{"stage": stage, "status": "succeeded", "has_result": True}
                                for stage in ("financial", "valuation", "business_quality_aggregator",
                                              "investment_recommendation")]}


def test_eligible():
    assert eligible_buffett_payload(eligible_payload())


@pytest.mark.parametrize("value", [None, 0, -1, True, float("nan"), float("inf")])
def test_invalid_price(value):
    p = eligible_payload()
    p["server_valuation"]["current_market_price"] = value
    assert not eligible_buffett_payload(p)


def test_research_shares_rejected():
    p = eligible_payload()
    p["source_evidence"]["shares_source"] = "research_fallback"
    assert not eligible_buffett_payload(p)


def test_missing_or_failed_stages_rejected():
    assert not eligible_buffett_payload({})
    p = eligible_payload()
    p["stage_summaries"][1]["status"] = "failed"
    assert not eligible_buffett_payload(p)


def request_body(**kwargs):
    values = dict(analysis_id="test-analysis", ticker="INFY", exchange="NSE", question="Explain")
    values.update(kwargs)
    return chat.AnalysisChatRequest(**values)


def record():
    return SimpleNamespace(analysis_id="test-analysis", owner_user_id="owner", org_id=None,
        ticker="INFY", exchange="NSE", company="Infosys", immutable=True, auditable=True,
        source_evidence={"authenticated": True, "share_count_verified": True,
                         "shares_source": "verified_source"},
        financial_validation={"available": True, "status": "succeeded"},
        valuation={"available": True, "status": "succeeded"},
        conclusion={"pipeline_ok": True, "recommendation": "Synthetic fixture"}, buffett={})


def setup_store(monkeypatch, row):
    monkeypatch.setattr(chat, "get_investment_provenance_store", lambda: SimpleNamespace(
        ensure_fresh=lambda: None, get=lambda *args, **kwargs: row))


def test_reject_client_payload():
    with pytest.raises(ValidationError):
        request_body(response={"recommendation": "BUY"})


@pytest.mark.parametrize("actor,code", [({}, 401), ({"user_id": "other"}, 404)])
def test_owner_guard(monkeypatch, actor, code):
    setup_store(monkeypatch, record())
    with pytest.raises(HTTPException) as exc:
        chat.load_owned_analysis(request_body(), actor)
    assert exc.value.status_code == code


def test_wrong_exchange(monkeypatch):
    setup_store(monkeypatch, record())
    with pytest.raises(HTTPException) as exc:
        chat.load_owned_analysis(request_body(exchange="BSE"), {"user_id": "owner"})
    assert exc.value.status_code == 404


def test_wrong_org(monkeypatch):
    row = record()
    row.org_id = "private-org"
    setup_store(monkeypatch, row)
    with pytest.raises(HTTPException) as exc:
        chat.load_owned_analysis(request_body(), {"user_id": "owner"})
    assert exc.value.status_code == 404


def test_unverified_shares(monkeypatch):
    row = record()
    row.source_evidence["share_count_verified"] = False
    setup_store(monkeypatch, row)
    with pytest.raises(HTTPException) as exc:
        chat.load_owned_analysis(request_body(), {"user_id": "owner"})
    assert exc.value.status_code == 422


def test_http_boundary(monkeypatch):
    setup_store(monkeypatch, record())
    app = FastAPI()
    app.include_router(copilot.router)
    seen = []
    def complete(**kwargs):
        seen.append(kwargs)
        return SimpleNamespace(content="Synthetic explanation", citations=[], intent="freeform",
                               unavailable=False, provider_id="test", limitations=[])
    app.dependency_overrides[get_api_state] = lambda: SimpleNamespace(
        copilot_service=SimpleNamespace(complete=complete))
    client = TestClient(app)
    body = request_body().model_dump()
    assert client.post("/copilot/analysis-complete", json=body).status_code == 401
    assert not seen
    app.dependency_overrides[require_authenticated_actor] = lambda: {"user_id": "other"}
    assert client.post("/copilot/analysis-complete", json=body).status_code == 404
    assert not seen
    app.dependency_overrides[require_authenticated_actor] = lambda: {"user_id": "owner"}
    assert client.post("/copilot/analysis-complete", json={**body, "response": {}}).status_code == 422
    assert not seen
    res = client.post("/copilot/analysis-complete", json=body)
    assert res.status_code == 200
    assert len(seen) == 1
    assert seen[0]["response"]["payload"]["recommendation_summary"]["decision"] == "Synthetic fixture"
    assert "owner_user_id" not in seen[0]["response"]
    assert res.json()["content"] == "Synthetic explanation"


def test_permissions():
    for prefix in ("", "/api/v1"):
        assert PATH_PERMISSIONS[prefix + "/copilot/analysis-complete"] == Permission.ASK_COPILOT
