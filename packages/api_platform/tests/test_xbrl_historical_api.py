import pytest

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from api_platform.api.routers import analysis

from api_platform.api.dependencies import (
    require_authenticated_actor,
)

from dsp_platform.research_retrieval.xbrl_evidence_store import (
    EvidenceIntegrityError,
)


PATH = "/analyze/company/historical-financials"


@pytest.fixture
def app(monkeypatch, tmp_path):

    monkeypatch.setenv(
        "DSP_PUBLIC_EVIDENCE_ROOT",
        str(tmp_path),
    )

    app = FastAPI()

    app.include_router(analysis.router)

    app.dependency_overrides[
        require_authenticated_actor
    ] = lambda: {"user_id": "research-test"}

    return app


def request(ticker="INFY", exchange="NSE", year=2026):

    return {
        "ticker": ticker,
        "exchange": exchange,
        "fiscal_year": year,
    }


@pytest.mark.parametrize(
    "ticker,currency,mode",
    [
        ("INFY", "USD", "canonical_financial_analysis"),
        ("HDFCBANK", "INR", "banking_historical_analysis"),
    ],
)
def test_xbrl_routing(
    app, monkeypatch, ticker, currency, mode
):

    def fake(self, symbol, *, exchange, fiscal_year):

        assert symbol == ticker
        assert exchange == "NSE"
        assert fiscal_year == 2026

        return {
            "ticker": symbol,
            "currency": currency,
            "analysis_mode": mode,
            "authorized_for_valuation": False,
            "authenticated_provider": False,
            "limitations": ["Historical research only"],
        }

    monkeypatch.setattr(
        analysis.PublicXbrlResearchService,
        "analyze",
        fake,
    )

    response = TestClient(app).post(
        PATH,
        json=request(ticker),
    )

    assert response.status_code == 200

    payload = response.json()["payload"]

    assert payload["ticker"] == ticker
    assert payload["currency"] == currency
    assert payload["analysis_mode"] == mode
    assert payload["authorized_for_valuation"] is False


@pytest.mark.parametrize(
    "ticker,exchange",
    [
        ("UNKNOWN", "NSE"),
        ("INFY", "BSE"),
        ("HDFCBANK", "UNKNOWN"),
    ],
)
def test_unsupported_requests(app, ticker, exchange):

    response = TestClient(app).post(
        PATH,
        json=request(ticker, exchange),
    )

    assert response.status_code == 422


def test_missing_storage_configuration(app, monkeypatch):

    monkeypatch.delenv(
        "DSP_PUBLIC_EVIDENCE_ROOT",
        raising=False,
    )

    response = TestClient(app).post(
        PATH,
        json=request(),
    )

    assert response.status_code == 503


def test_missing_evidence(app):

    response = TestClient(app).post(
        PATH,
        json=request(),
    )

    assert response.status_code == 503


def test_corrupted_evidence(app, monkeypatch):

    def corrupted(*args, **kwargs):

        raise EvidenceIntegrityError(
            "Private evidence hash mismatch"
        )

    monkeypatch.setattr(
        analysis.PublicXbrlResearchService,
        "analyze",
        corrupted,
    )

    response = TestClient(app).post(
        PATH,
        json=request(),
    )

    assert response.status_code == 503

    assert "Private evidence hash mismatch" not in response.text


@pytest.mark.parametrize(
    "field",
    [
        "authorized_for_valuation",
        "authenticated_provider",
    ],
)
def test_unexpected_authorization_rejected(
    app, monkeypatch, field
):

    result = {
        "authorized_for_valuation": False,
        "authenticated_provider": False,
        "limitations": [],
    }

    result[field] = True

    monkeypatch.setattr(
        analysis.PublicXbrlResearchService,
        "analyze",
        lambda *a, **k: result,
    )

    response = TestClient(app).post(
        PATH,
        json=request(),
    )

    assert response.status_code == 503


def test_unauthenticated_xbrl_request(
    app, monkeypatch
):

    def denied():

        raise HTTPException(status_code=401)

    app.dependency_overrides[
        require_authenticated_actor
    ] = denied

    def unexpected(*args, **kwargs):

        pytest.fail(
            "Unauthenticated request reached research"
        )

    monkeypatch.setattr(
        analysis.PublicXbrlResearchService,
        "analyze",
        unexpected,
    )

    response = TestClient(app).post(
        PATH,
        json=request(),
    )

    assert response.status_code == 401


def test_strict_fiscal_year(app):

    response = TestClient(app).post(
        PATH,
        json=request(year=True),
    )

    assert response.status_code == 422


def test_capacity_limit(app, monkeypatch):

    class Exhausted:

        def acquire(self, blocking=False):

            return False

    monkeypatch.setattr(
        analysis,
        "_HISTORICAL_RESEARCH_CAPACITY",
        Exhausted(),
    )

    response = TestClient(app).post(
        PATH,
        json=request(),
    )

    assert response.status_code == 429
