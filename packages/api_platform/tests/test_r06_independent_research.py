"""R06: financial research without quote or AI authority."""

from types import SimpleNamespace

import pytest

from fastapi import HTTPException

from api_platform.api.composition_schemas import AnalyseRequest

from api_platform.api import simple_financial_research as research

ACTOR = {"user_id": "synthetic-test-actor"}


def run(ticker="TCS", exchange="NSE", actor=None):
    return research.build_simple_research_response(
        AnalyseRequest(
            ticker=ticker,
            exchange=exchange,
            mode="simple",
        ),
        actor=ACTOR if actor is None else actor,
        api_version="v1",
        correlation_id="test-correlation",
    )


def test_requires_authenticated_actor():
    with pytest.raises(HTTPException) as exc:
        run(actor={})

    assert exc.value.status_code == 401


def test_missing_exchange_is_structured():
    result = run(exchange=None)

    assert result.ok is False
    assert result.payload["research_status"] == "unavailable"
    assert result.errors == ["SECURITY_IDENTITY_REQUIRED"]


def test_conflicting_suffix_rejected():
    with pytest.raises(HTTPException) as exc:
        run(ticker="INFY.NS", exchange="BSE")

    assert exc.value.status_code == 422


def test_independent_statement_result(monkeypatch):
    monkeypatch.setattr(
        research,
        "load_statement_research",
        lambda ticker, exchange: {
            "ticker": ticker,
            "exchange": exchange,
            "currency": "INR",
            "periods": [],
            "authorized_for_valuation": False,
            "limitations": ["Synthetic fixture only"],
        },
    )

    result = run()

    assert result.ok is True
    assert result.mode == "simple"
    assert result.payload["has_valuation"] is False
    assert result.payload["has_business_quality"] is False
    assert result.payload["authorized_for_recommendation"] is False
    assert result.payload["ai_executed"] is False
    assert result.payload["financial_research"]["ticker"] == "TCS"


def test_connector_failure_is_safe(monkeypatch):
    def unavailable(*args):
        raise RuntimeError("private-provider-error")

    monkeypatch.setattr(
        research,
        "load_statement_research",
        unavailable,
    )

    result = run()

    assert result.ok is False
    assert result.payload["financial_research"] is None
    assert "private-provider-error" not in result.model_dump_json()


def test_rejects_nonfinite_values():
    with pytest.raises(ValueError):
        research._assert_finite({
            "revenue": float("nan")
        })


def test_flag_defaults_off(monkeypatch):
    monkeypatch.delenv(
        "DSP_SIMPLE_RESEARCH_INDEPENDENT",
        raising=False,
    )

    assert not research.independent_simple_research_enabled()


def test_flag_explicitly_enabled(monkeypatch):
    monkeypatch.setenv(
        "DSP_SIMPLE_RESEARCH_INDEPENDENT",
        "true",
    )

    assert research.independent_simple_research_enabled()


def test_historical_authority_cannot_escalate(monkeypatch):
    from api_platform.api.routers import analysis

    monkeypatch.setattr(
        analysis,
        "analyze_historical_financials",
        lambda *args, **kwargs: {
            "ok": True,
            "payload": {
                "ticker": "INFY",
                "exchange": "NSE",
                "authenticated_provider": False,
                "financial_evidence_verified": False,
                "authorized_for_valuation": True,
            },
        },
    )

    result = run(ticker="INFY")

    assert result.ok is False
    assert result.payload["financial_research"] is None


def test_historical_research_only(monkeypatch):
    from api_platform.api.routers import analysis

    monkeypatch.setattr(
        analysis,
        "analyze_historical_financials",
        lambda *args, **kwargs: {
            "ok": True,
            "payload": {
                "ticker": "INFY",
                "exchange": "NSE",
                "currency": "USD",
                "authenticated_provider": False,
                "financial_evidence_verified": False,
                "authorized_for_valuation": False,
                "limitations": ["Synthetic fixture only"],
            },
        },
    )

    result = run(ticker="INFY")

    assert result.ok is True
    assert result.payload["financial_research"]["currency"] == "USD"
    assert result.payload["authorized_for_valuation"] is False


def test_simple_router_does_not_call_composition(monkeypatch):
    from api_platform.api import dependencies
    from api_platform.api.routers import composition

    monkeypatch.setenv(
        "DSP_SIMPLE_RESEARCH_INDEPENDENT", "true"
    )

    monkeypatch.setattr(
        composition,
        "canonical_research_only_enabled",
        lambda: False,
    )

    monkeypatch.setattr(
        dependencies,
        "require_authenticated_actor",
        lambda request: ACTOR,
    )

    monkeypatch.setattr(
        research,
        "load_statement_research",
        lambda *args: {
            "limitations": [],
            "authorized_for_valuation": False,
        },
    )

    def forbidden(*args, **kwargs):
        pytest.fail("Legacy composition or AI called")

    monkeypatch.setattr(
        composition,
        "build_composition_request",
        forbidden,
    )

    monkeypatch.setattr(
        composition,
        "execute_research_orchestration",
        forbidden,
    )

    result = composition.analyse(
        AnalyseRequest(
            ticker="TCS",
            exchange="NSE",
            mode="simple",
        ),
        request=SimpleNamespace(
            state=SimpleNamespace(request_id="test")
        ),
        state=SimpleNamespace(api_version="v1"),
    )

    assert result.ok is True
    assert result.payload["ai_executed"] is False
