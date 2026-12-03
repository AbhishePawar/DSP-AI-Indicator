from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from api_platform.api.dependencies import (
    get_api_state,
    require_authenticated_actor,
)

from api_platform.api.routers import analysis, composition

from api_platform.api.identity_boundary import (
    canonical_research_only_enabled,
)


@pytest.fixture
def boundary(monkeypatch):

    monkeypatch.setenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        "research_only",
    )

    platform = Mock()
    reports = Mock()
    orchestrator = Mock()
    copilot = Mock()

    state = SimpleNamespace(
        platform=platform,
        reports=reports,
        research_orchestrator=orchestrator,
        copilot_service=copilot,
        api_version="v1",
    )

    app = FastAPI()

    app.include_router(
        composition.router,
        prefix="/api/v1",
    )

    app.include_router(
        analysis.router,
        prefix="/api/v1",
    )

    app.dependency_overrides[get_api_state] = (
        lambda: state
    )

    app.dependency_overrides[
        require_authenticated_actor
    ] = lambda: {"user_id": "identity-boundary-test"}

    yield TestClient(app), state

    # Restricted requests must never reach investment engines,
    # recommendation orchestration, or durable investment reports.

    assert platform.mock_calls == []
    assert reports.mock_calls == []
    assert orchestrator.mock_calls == []
    assert copilot.mock_calls == []


def assert_restricted(response):

    assert response.status_code == 200, response.text

    body = response.json()

    assert body["ok"] is False

    payload = body["payload"]

    assert payload["analysis_mode"] == "identity_research_only"
    assert payload["independently_verified"] is False
    assert payload["authorized_for_valuation"] is False
    assert payload["authorized_for_buffett"] is False
    assert payload["financial_evidence_verified"] is False
    assert payload["investment_recommendation"] is None
    assert payload["valuation"] is None
    assert payload["buffett_score"] is None
    assert payload["research_execution"] == "not_started"

    return payload


@pytest.mark.parametrize("mode", ["simple", "buffett"])
@pytest.mark.parametrize(
    "ticker,exchange",
    [
        ("INFY", "NSE"),
        ("HDFCBANK", "NSE"),
        ("UNKNOWNXYZ", "NSE"),
        ("NIFTY50", "NSE"),
        ("INFY", "NYSE"),
    ],
)
def test_analyse_cannot_bypass_identity(
    boundary, mode, ticker, exchange
):

    client, _ = boundary

    response = client.post(
        "/api/v1/analyse",
        json={
            "ticker": ticker,
            "exchange": exchange,
            "mode": mode,
        },
    )

    assert_restricted(response)


def test_missing_exchange_is_not_invented(boundary):

    client, _ = boundary

    response = client.post(
        "/api/v1/analyse",
        json={"ticker": "INFY"},
    )

    payload = assert_restricted(response)

    assert (
        payload["identity_assessment"]["status"]
        == "missing_market_context"
    )


def test_historical_research_handoff(boundary):

    client, _ = boundary

    response = client.post(
        "/api/v1/analyse",
        json={
            "ticker": "INFY",
            "exchange": "NSE",
        },
    )

    payload = assert_restricted(response)

    assert payload["historical_research_available"] is True

    handoff = payload["historical_research_request"]

    assert handoff["body"] == {
        "ticker": "INFY",
        "exchange": "NSE",
        "fiscal_year": 2026,
    }


@pytest.mark.parametrize(
    "symbol,asset_class,currency,exchange",
    [
        ("INFY", "equity", "INR", "NSE"),
        ("HDFCBANK", "equity", "INR", "NSE"),
        ("INFY", "equity", "USD", "NSE"),
        ("INFY", "fund", "INR", "NSE"),
        ("UNKNOWNXYZ", "equity", "INR", "NSE"),
        ("INFY", "equity", "USD", "NYSE"),
        ("INFY", "equity", "INR", None),
    ],
)
def test_analyze_company_restricted(
    boundary, symbol, asset_class, currency, exchange
):

    client, _ = boundary

    response = client.post(
        "/api/v1/analyze/company",
        json={
            "symbol": symbol,
            "asset_class": asset_class,
            "currency": currency,
            "exchange": exchange,
            "start": "2025-01-01",
            "end": "2026-01-01",
            "as_decision_pack": True,
            "include_valuation": True,
        },
    )

    assert_restricted(response)


def test_client_cannot_disable_enforcement(boundary):

    client, _ = boundary

    response = client.post(
        "/api/v1/analyse",
        json={
            "ticker": "INFY",
            "exchange": "NSE",
            "canonical_identity_mode": "legacy",
        },
    )

    assert response.status_code == 422


def test_client_cannot_supply_verified_identity(boundary):

    client, _ = boundary

    response = client.post(
        "/api/v1/analyse",
        json={
            "ticker": "INFY",
            "exchange": "NSE",
            "independently_verified": True,
        },
    )

    assert response.status_code == 422


def test_legacy_compatibility_default(monkeypatch):

    monkeypatch.delenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        raising=False,
    )

    assert canonical_research_only_enabled() is False


def test_invalid_server_mode_fails_closed(
    boundary, monkeypatch
):

    client, _ = boundary

    monkeypatch.setenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        "invalid-mode",
    )

    response = client.post(
        "/api/v1/analyse",
        json={
            "ticker": "INFY",
            "exchange": "NSE",
        },
    )

    assert response.status_code == 503


@pytest.mark.parametrize(
    "endpoint,body",
    [
        (
            "/api/v1/analyse",
            {
                "ticker": "INFY",
                "exchange": "NSE",
            },
        ),
        (
            "/api/v1/analyze/company",
            {
                "symbol": "INFY",
                "exchange": "NSE",
                "currency": "INR",
                "start": "2025-01-01",
                "end": "2026-01-01",
            },
        ),
    ],
)
@pytest.mark.parametrize(
    "mode",
    ["research_only", "legacy"],
)
def test_configured_catalog_failure_blocks_analysis(
    boundary, monkeypatch, tmp_path,
    endpoint, body, mode,
):

    client, _ = boundary

    monkeypatch.setenv("DSP_ENVIRONMENT", "test")

    monkeypatch.setenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        mode,
    )

    monkeypatch.setenv(
        "DSP_REFERENCE_SNAPSHOT_ROOT",
        str(tmp_path),
    )

    monkeypatch.setenv(
        "DSP_REFERENCE_SNAPSHOT_ID",
        "0" * 64,
    )

    response = client.post(endpoint, json=body)

    assert response.status_code == 503


@pytest.mark.parametrize("endpoint,body", [
    ("/api/v1/analyse", {"ticker": "INFY", "exchange": "NSE"}),
    ("/api/v1/analyze/company", {"symbol": "INFY", "exchange": "NSE", "currency": "INR", "asset_class": "equity", "start": "2025-01-01", "end": "2026-01-01"}),
])
def test_opt_in_source_discovery_preserves_authority_boundary(boundary, monkeypatch, endpoint, body):
    from api_platform.api import automatic_source_discovery as auto
    monkeypatch.setenv("DSP_AUTO_SOURCE_DISCOVERY", "true")
    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setattr(auto, "_STATE", auto._DiscoveryState())
    provider = Mock(return_value=SimpleNamespace(status="discovered", sources=[
        SimpleNamespace(url="https://www.infosys.com/report.pdf?utm_source=openai#page=4"),
        SimpleNamespace(url="https://www.infosys.com/report.pdf?utm_source=openai#page=14"),
    ]))
    monkeypatch.setattr(auto, "_discover", provider)
    client, _ = boundary
    response = client.post(endpoint, json=body)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["ok"] is False
    payload = result["payload"]
    assert payload["research_execution"] == "source_discovery_completed"
    assert payload["source_discovery"]["documents"] == [{"url": "https://www.infosys.com/report.pdf", "citation_pages": [4,14]}]
    for flag in ("authorized_for_valuation", "authorized_for_buffett", "financial_evidence_verified", "independently_verified"):
        assert payload[flag] is False
    assert payload["valuation"] is None
    assert payload["buffett_score"] is None
    assert payload["investment_recommendation"] is None
    assert payload["historical_research_available"] is True
    provider.assert_called_once()
    assert client.post(endpoint, json=body).status_code == 200
    provider.assert_called_once()


@pytest.mark.parametrize("endpoint,body", [
    ("/api/v1/analyse", {"ticker": "INFY", "exchange": "NSE"}),
    ("/api/v1/analyze/company", {"symbol": "INFY", "exchange": "NSE", "currency": "INR", "asset_class": "equity", "start": "2025-01-01", "end": "2026-01-01"}),
])
def test_opt_in_document_retrieval_preserves_authority(boundary, monkeypatch, tmp_path, endpoint, body):
    import hashlib
    import json
    from collections import deque
    from threading import Lock
    from api_platform.api import automatic_document_retrieval as auto
    root = tmp_path / "automatic-research"
    root.mkdir(mode=0o700)
    monkeypatch.setenv("DSP_AUTO_DOCUMENT_RETRIEVAL", "true")
    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setenv("DSP_AUTO_EVIDENCE_ROOT", str(root))
    monkeypatch.delenv("DSP_AUTO_SOURCE_DISCOVERY", raising=False)
    monkeypatch.setattr(auto,"_LOCK",Lock())
    monkeypatch.setattr(auto,"_ATTEMPTS",deque())
    monkeypatch.setattr(auto,"_CACHE",{})
    def response(url):
        if "/submissions/" in url:
            raise TimeoutError("simulated read timeout")
        raw = json.dumps({"cik":1067491,"facts":{"fixture":1}}).encode()
        return SimpleNamespace(status_code=200,url=url,final_url=url,redirect_chain=(),
            content_type="application/json",content_hash=hashlib.sha256(raw).hexdigest(),
            fetched_at="2026-12-03T10:00:00+00:00"),raw
    fetch = Mock(side_effect=response)
    monkeypatch.setattr(auto,"_fetch",fetch)
    client,_ = boundary
    response = client.post(endpoint,json=body)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["ok"] is False
    payload = result["payload"]
    assert payload["research_execution"] == "document_retrieval_partial"
    assert payload["document_retrieval"]["status"] == "partial"
    assert payload["document_retrieval"]["attempts"][0]["reason"] == "source_timeout"
    assert payload["document_retrieval"]["attempts"][1]["status"] == "retrieved_for_review"
    assert fetch.call_count == 2
    for flag in ("authorized_for_valuation", "authorized_for_buffett", "financial_evidence_verified", "independently_verified"):
        assert payload[flag] is False
    assert payload["valuation"] is None
    assert payload["buffett_score"] is None
    assert payload["investment_recommendation"] is None
    assert payload["historical_research_available"] is True
