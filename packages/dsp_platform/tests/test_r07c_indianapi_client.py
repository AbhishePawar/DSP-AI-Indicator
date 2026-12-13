"""R07C tests: no external provider calls or real credentials."""
from __future__ import annotations

import hashlib
import json
from urllib.error import HTTPError

import pytest
from dsp_platform.research_retrieval import indianapi_client as client


class FakeResponse:
    status = 200

    def __init__(self, raw):
        self.raw = raw

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self, size):
        return self.raw[:size]


def fixture():
    return {"companyName": "Synthetic company", "financials": [{
        "EndDate": "2025-03-31", "FiscalYear": 2025, "Type": "Annual",
        "StatementDate": "2025-05-01", "stockFinancialMap": {
            "INC": [{"key": "periodLength", "value": "12"},
                    {"key": "TotalRevenue", "value": "100"}],
            "BAL": [{"key": "TotalAssets", "value": "200"}],
            "CAS": [{"key": "periodLength", "value": "12"},
                    {"key": "CashfromOperatingActivities", "value": "20"}],
        },
    }]}


def stub(monkeypatch, raw=None, error=None):
    calls = []
    class Opener:
        def open(self, request, timeout):
            calls.append((request, timeout))
            if error:
                raise error
            return FakeResponse(raw)
    monkeypatch.setattr(client, "build_opener", lambda *args: Opener())
    return calls


def fetch(**kwargs):
    return client.fetch_research_candidate(**{"symbol": "TCS", "api_key": "synthetic-only", **kwargs})


def test_candidate_has_no_authority(monkeypatch):
    raw = json.dumps(fixture()).encode()
    calls = stub(monkeypatch, raw)
    result = fetch()
    assert len(calls) == 1
    assert calls[0][0].full_url == "https://stock.indianapi.in/stock?name=TCS"
    assert calls[0][0].get_header("X-api-key") == "synthetic-only"
    assert result["source_hash"] == hashlib.sha256(raw).hexdigest()
    assert result["identity_status"] == "review_required"
    for field in ("authenticated_provider", "financial_evidence_verified",
                  "authorized_for_valuation", "authorized_for_buffett",
                  "authorized_for_recommendation", "authorized_for_customer_display"):
        assert result[field] is False
    period = result["periods"][0]
    assert period["money_unit_scale"] is None
    assert period["currency"] is None
    assert period["mapped_candidates"]["vendor_total_revenue"]["decimal"] == "100"


@pytest.mark.parametrize("host", ["example.invalid", "stock.indianapi.in.evil.test", "https://stock.indianapi.in"])
def test_reject_unapproved_host(monkeypatch, host):
    calls = stub(monkeypatch, b"{}")
    with pytest.raises(client.IndianApiCandidateError, match="UNAPPROVED_HOST"):
        fetch(host=host)
    assert not calls


@pytest.mark.parametrize("key", ["", "bad\nkey"])
def test_invalid_key(monkeypatch, key):
    calls = stub(monkeypatch, b"{}")
    with pytest.raises(client.IndianApiCandidateError, match="MISSING_OR_INVALID_KEY"):
        fetch(api_key=key)
    assert not calls


@pytest.mark.parametrize("code", [302, 401, 403, 429, 503])
def test_http_error_no_retry_or_secret(monkeypatch, code):
    error = HTTPError("https://stock.indianapi.in/stock", code, "synthetic-only", {}, None)
    calls = stub(monkeypatch, error=error)
    with pytest.raises(client.IndianApiCandidateError, match=f"HTTP_{code}") as exc:
        fetch()
    assert "synthetic-only" not in str(exc.value)
    assert len(calls) == 1


@pytest.mark.parametrize("raw", [b'{"error":"Stock not found"}', b'not JSON', b'{"financials":[],"financials":[]}', b'{"x":NaN}'])
def test_invalid_payload(monkeypatch, raw):
    stub(monkeypatch, raw)
    with pytest.raises(client.IndianApiCandidateError, match="INVALID_OR_UNAVAILABLE_PAYLOAD"):
        fetch()


def test_oversized_response(monkeypatch):
    monkeypatch.setattr(client, "MAX_BYTES", 8)
    stub(monkeypatch, b"123456789")
    with pytest.raises(client.IndianApiCandidateError, match="INVALID_RESPONSE_SIZE"):
        fetch()


def test_all_periods_rejected(monkeypatch):
    stub(monkeypatch, b'{"financials":[{}]}')
    with pytest.raises(client.IndianApiCandidateError, match="NO_USABLE_CANDIDATE_PERIODS"):
        fetch()


def test_redirect_handler_refuses_redirect():
    assert client._NoRedirect().redirect_request(None, None, 302, None, None, "https://example.invalid") is None
