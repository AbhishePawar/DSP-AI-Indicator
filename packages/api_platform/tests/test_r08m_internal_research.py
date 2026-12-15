from collections import deque
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api_platform.api import internal_research as internal
from api_platform.api.dependencies import require_admin_access
from api_platform.api.routers.research_company import router

PATH = "/api/v1/admin/research/case"
BODY = {"symbol": "TCS", "exchange": "NSE", "isin": "INE467B01029",
        "currency": "INR", "asset_class": "equity", "period_end": "2025-03-31",
        "period_start": "2024-04-01", "accounting_basis": "consolidated"}


@pytest.fixture
def api(monkeypatch):
    for name in ("DSP_INTERNAL_RESEARCH_NETWORK_ENABLED", "DSP_INTERNAL_RESEARCH_SEC_ENABLED",
                 "DSP_INTERNAL_RESEARCH_DISCOVERY_ENABLED", "DSP_INTERNAL_RESEARCH_AMFI_ENABLED", "DSP_INDIANAPI_ENABLED",
                 "DSP_INTERNAL_RESEARCH_CACHE_ENABLED", "DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED",
                 "DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED", "DSP_INTERNAL_REVIEWED_PDF_ROUTES",
                 "DSP_INTERNAL_RESEARCH_AUTO_PERSIST_ENABLED",
                 "DSP_INDIANAPI_ACCESS_AUTHORIZED"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_ENABLED", "true")
    monkeypatch.setattr(internal, "_attempts", deque())
    monkeypatch.setattr(internal, "_busy", False)
    monkeypatch.setattr(internal, "_client", None)
    app = FastAPI()
    app.include_router(router, prefix="/api/v1")
    return app, TestClient(app)


def admin(app):
    app.dependency_overrides[require_admin_access] = lambda: {"user_id": "test-admin"}


def test_requires_admin_authentication(api):
    _, client = api
    assert client.post(PATH, json=BODY).status_code == 401


def test_feature_disabled_before_execution(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_ENABLED", "false")
    execute = Mock()
    monkeypatch.setattr(internal, "run_research_case", execute)
    assert client.post(PATH, json=BODY).status_code == 503
    execute.assert_not_called()


def test_offline_route_reports_gaps_without_network(api, monkeypatch):
    app, client = api
    admin(app)
    vendor = Mock(side_effect=AssertionError("network forbidden"))
    monkeypatch.setattr(internal, "_vendor_client", vendor)
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200, response.text
    data = response.json()
    assert response.headers["cache-control"] == "no-store"
    assert "total_assets" in data["missing_or_conflicting_metrics"]
    assert data["identity_context"] == "operator_supplied_unverified"
    assert not data["financial_metrics_verified"]
    assert not data["authorized_for_valuation"]
    assert not data["authorized_for_customer_display"]
    vendor.assert_not_called()


def test_invalid_isin_rejected(api):
    app, client = api
    admin(app)
    assert client.post(PATH, json=dict(BODY, isin="INE467B01028")).status_code == 422


def test_request_cannot_enable_network_or_grant_authority(api):
    app, client = api
    admin(app)
    assert client.post(PATH, json=dict(BODY, allow_recovery=True)).status_code == 422
    assert client.post(PATH, json=dict(BODY, authorized_for_valuation=True)).status_code == 422


def test_server_gates_live_workflow_and_redacts_results(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_NETWORK_ENABLED", "true")
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_DISCOVERY_ENABLED", "true")
    provider = object()
    monkeypatch.setattr(internal, "_vendor_client", lambda: provider)
    observed = {}
    def run(identity, **kwargs):
        observed.update(kwargs)
        return SimpleNamespace(
            vendor_status="annual_candidates", vendor_numeric_candidates=3,
            amfi_status="not_required", amfi_candidate=None,
            vendor_comparison={"secret": "do-not-serialize"},
            recovery=SimpleNamespace(
                research=SimpleNamespace(
                    status="partial_candidates",
                    document_research=SimpleNamespace(observations=("private-document-value",)),
                    recovery_requirements=(SimpleNamespace(metric="revenue"),)),
                structured_candidates=("private-structured-value",),
                attempts=()),
            discovery=SimpleNamespace(sources=("private-discovery-source",)),
        )
    monkeypatch.setattr(internal, "run_research_case", run)
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200
    assert observed["indianapi_client"] is provider
    assert observed["allow_recovery"] is True
    assert observed["allow_discovery"] is True
    assert observed["discovery_mode"] == "openai"
    assert response.json()["vendor_numeric_candidates"] == 3
    assert response.json()["discovered_source_count"] == 1
    assert "private-" not in response.text
    assert "do-not-serialize" not in response.text


def test_repeated_requests_deferred(api):
    app, client = api
    admin(app)
    assert client.post(PATH, json=BODY).status_code == 200
    assert client.post(PATH, json=BODY).status_code == 429


def test_fund_context_routes_without_corporate_valuation(api):
    app, client = api
    admin(app)
    body = {"symbol": "122639", "exchange": "AMFI", "isin": "INF879O01027",
            "currency": "INR", "asset_class": "fund", "period_end": "2025-12-01",
            "accounting_basis": "instrument"}
    response = client.post(PATH, json=body)
    assert response.status_code == 200, response.text
    assert "nav" in response.json()["missing_or_conflicting_metrics"]
    assert not response.json()["authorized_for_valuation"]


def test_amfi_network_opt_in(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_NETWORK_ENABLED", "true")
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_AMFI_ENABLED", "true")
    provider = Mock()
    provider.collect.return_value = None
    monkeypatch.setattr(internal, "AmfiCaseProvider", lambda: provider)
    body = {"symbol": "122639", "exchange": "AMFI", "isin": "INF879O01027",
            "currency": "INR", "asset_class": "fund", "period_end": "2025-12-01",
            "accounting_basis": "instrument"}
    response = client.post(PATH, json=body)
    assert response.status_code == 200, response.text
    assert response.json()["amfi_status"] == "no_exact_nav_candidate"
    assert response.json()["amfi_candidate_count"] == 0
    provider.collect.assert_called_once()


def test_retained_documents_loaded_before_recovery(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_CACHE_ENABLED", "true")
    monkeypatch.setenv("DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED", "true")
    from datetime import date
    from decimal import Decimal
    from dsp_platform.research_retrieval.financial_document_pipeline import DocumentPipelineResult
    from dsp_platform.research_retrieval.financial_metric_extraction import MetricObservation
    observation = MetricObservation(
        BODY["symbol"], BODY["exchange"], BODY["isin"], "total_assets",
        date.fromisoformat(BODY["period_end"]), "consolidated",
        Decimal("100"), Decimal("100"), "INR", "INR",
        "https://example.org/report.pdf", 1, "a"*64, "b"*64, "Total assets 100", 0,
    )
    document = DocumentPipelineResult("a"*64, (observation,), (), (), (), (), (1,))
    database = object()
    app.state.api = SimpleNamespace(infrastructure=SimpleNamespace(database=database))
    store = Mock()
    store.load.return_value = (document,)
    monkeypatch.setattr(internal, "ReviewedDocumentCache", lambda db, **kwargs: store)
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["reviewed_document_cache_status"] == "hit"
    assert data["retained_document_count"] == 1
    assert data["document_candidate_count"] == 1
    assert "total_assets" not in data["missing_or_conflicting_metrics"]
    assert not data["financial_metrics_verified"]
    assert not data["authorized_for_valuation"]
    assert "Total assets 100" not in response.text


def test_cache_failure_does_not_block_research(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_CACHE_ENABLED", "true")
    monkeypatch.setenv("DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED", "true")
    app.state.api = SimpleNamespace(infrastructure=SimpleNamespace(database=object()))
    monkeypatch.setattr(internal, "ReviewedDocumentCache", Mock(side_effect=RuntimeError("private failure")))
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200
    assert response.json()["reviewed_document_cache_status"] == "unavailable_or_miss"
    assert "private failure" not in response.text


def test_reviewed_pdf_provider_requires_both_server_gates(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED", "true")
    load = Mock(side_effect=AssertionError("no network gate"))
    monkeypatch.setattr(internal, "load_approved_routes", load)
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200
    assert response.json()["reviewed_pdf_route_status"] == "disabled"
    load.assert_not_called()


def test_invalid_reviewed_pdf_configuration_keeps_other_research(api, monkeypatch):
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_NETWORK_ENABLED", "true")
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED", "true")
    monkeypatch.setenv("DSP_INTERNAL_REVIEWED_PDF_ROUTES", "invalid JSON")
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200
    assert response.json()["reviewed_pdf_route_status"] == "configuration_unavailable"
    assert "total_assets" in response.json()["missing_or_conflicting_metrics"]


def test_reviewed_pdf_recovery_runs_inside_existing_workflow(api, monkeypatch):
    from datetime import date
    from decimal import Decimal
    from dsp_platform.research_retrieval.unified_research_recovery import RecoveryProvider, ProviderOutput
    from dsp_platform.research_retrieval.financial_document_pipeline import DocumentPipelineResult
    from dsp_platform.research_retrieval.financial_metric_extraction import MetricObservation
    app, client = api
    admin(app)
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_NETWORK_ENABLED", "true")
    monkeypatch.setenv("DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED", "true")
    obs = MetricObservation(
        BODY["symbol"], BODY["exchange"], BODY["isin"], "total_assets",
        date.fromisoformat(BODY["period_end"]), "consolidated",
        Decimal("100"), Decimal("100"), "INR", "INR",
        "https://example.org/report.pdf", 1, "a"*64, "b"*64, "Total assets 100", 0,
    )
    document = DocumentPipelineResult("a"*64, (obs,), (), (), (), (), (1,))
    collect = Mock(return_value=ProviderOutput(documents=(document,)))
    provider = RecoveryProvider("approved_public_pdf", ("issuer_annual_report",), collect)
    factory = Mock(return_value=provider)
    monkeypatch.setattr(internal, "approved_pdf_provider", factory)
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["reviewed_pdf_route_status"] == "approved_route_available"
    assert data["document_candidate_count"] == 1
    assert "total_assets" not in data["missing_or_conflicting_metrics"]
    assert data["provider_attempts"] == [{"provider": "approved_public_pdf", "status": "coverage_improved"}]
    assert not data["authorized_for_valuation"]
    assert "Total assets 100" not in response.text
    collect.assert_called_once()


def test_request_cannot_approve_document_url(api):
    app, client = api
    admin(app)
    response = client.post(PATH, json=dict(BODY, approved_pdf_url="https://example.org/report.pdf"))
    assert response.status_code == 422


@pytest.mark.parametrize("missing_gate", [
    "DSP_INTERNAL_RESEARCH_AUTO_PERSIST_ENABLED",
    "DSP_INTERNAL_RESEARCH_CACHE_ENABLED",
    "DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED",
    "DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED",
    "DSP_INTERNAL_RESEARCH_NETWORK_ENABLED",
    None,
])
def test_automatic_persistence_requires_all_server_gates(api, monkeypatch, missing_gate):
    from dsp_platform.research_retrieval.unified_research_recovery import RecoveryProvider, ProviderOutput
    app, client = api
    admin(app)
    flags = (
        "DSP_INTERNAL_RESEARCH_AUTO_PERSIST_ENABLED",
        "DSP_INTERNAL_RESEARCH_CACHE_ENABLED",
        "DSP_PUBLIC_EVIDENCE_RETENTION_AUTHORIZED",
        "DSP_INTERNAL_RESEARCH_REVIEWED_PDF_ENABLED",
        "DSP_INTERNAL_RESEARCH_NETWORK_ENABLED",
    )
    for flag in flags:
        monkeypatch.setenv(flag, "false" if flag == missing_gate else "true")
    database = object()
    app.state.api = SimpleNamespace(infrastructure=SimpleNamespace(database=database))
    store = Mock()
    store.load.return_value = ()
    monkeypatch.setattr(internal, "ReviewedDocumentCache", lambda *args, **kwargs: store)
    provider = RecoveryProvider("approved_public_pdf", ("issuer_annual_report",),
                                lambda *args: ProviderOutput())
    monkeypatch.setattr(internal, "approved_pdf_provider", lambda *args, **kwargs: provider)
    persist = Mock(return_value="no_new_documents")
    monkeypatch.setattr(internal, "persist_approved_recovery", persist)
    response = client.post(PATH, json=BODY)
    assert response.status_code == 200, response.text
    if missing_gate is None:
        persist.assert_called_once()
        assert persist.call_args.args[0] is database
        assert persist.call_args.kwargs["retention_authorized"] is True
        assert response.json()["reviewed_pdf_persistence_status"] == "no_new_documents"
    else:
        persist.assert_not_called()
        assert response.json()["reviewed_pdf_persistence_status"] == "disabled"
    assert response.json()["authorized_for_valuation"] is False


def test_request_cannot_enable_automatic_persistence(api):
    app, client = api
    admin(app)
    assert client.post(PATH, json=dict(BODY, auto_persist=True)).status_code == 422
