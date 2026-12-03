import hashlib
import json
from collections import deque
from threading import Lock
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from api_platform.api import automatic_document_retrieval as auto


@pytest.fixture
def setup(monkeypatch, tmp_path):
    root = tmp_path / "automatic-research"
    root.mkdir(mode=0o700)
    monkeypatch.setenv("DSP_AUTO_DOCUMENT_RETRIEVAL", "true")
    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setenv("DSP_AUTO_EVIDENCE_ROOT", str(root))
    monkeypatch.setattr(auto, "_LOCK", Lock())
    monkeypatch.setattr(auto, "_ATTEMPTS", deque())
    monkeypatch.setattr(auto, "_CACHE", {})
    clock = [1000.0]
    monkeypatch.setattr(auto, "monotonic", lambda: clock[0])
    monkeypatch.setattr(auto, "_issuer", lambda exchange,symbol: {"cik":"0001067491","isin":"INE009A01021"} if (exchange,symbol)==("NSE","INFY") else None)
    permit = Mock(return_value=True)
    monkeypatch.setattr(auto, "_permitted", permit)
    def response(url):
        field = "filings" if "/submissions/" in url else "facts"
        raw = json.dumps({"cik":1067491,field:{"dummy":1}}).encode()
        return SimpleNamespace(status_code=200,url=url,final_url=url,redirect_chain=(),
            content_type="application/json",content_hash=hashlib.sha256(raw).hexdigest(),fetched_at="2026-12-03T10:00:00+00:00"),raw
    fetch = Mock(side_effect=response)
    monkeypatch.setattr(auto,"_fetch",fetch)
    assessment = {"status":"reference_candidate","identity":{"exchange":"NSE","symbol":"INFY","isin":"INE009A01021","ambiguous":False,"currency":"INR","asset_class":"equity"}}
    return assessment,fetch,permit,root,clock,response


def test_retention_cache_and_no_authority(setup):
    a,f,p,root,clock,_=setup
    result=auto.maybe_retrieve_documents(a)
    assert result["status"]=="retrieved_for_review"
    assert f.call_count==p.call_count==2
    for item in result["attempts"]:
        raw=(root/(item["content_hash"]+".json")).read_bytes()
        assert hashlib.sha256(raw).hexdigest()==item["content_hash"]
        manifest=json.loads((root/(item["manifest_hash"]+".manifest.json")).read_bytes())
        assert manifest["authorized_for_valuation"] is False
    for flag in ("independently_verified","financial_metrics_verified","authorized_for_valuation","authorized_for_buffett"):
        assert result[flag] is False
    result["attempts"].clear()
    assert len(auto.maybe_retrieve_documents(a)["attempts"])==2
    assert f.call_count==2
    clock[0]+=900
    assert auto.maybe_retrieve_documents(a)["cache_hit"] is False
    assert f.call_count==4


@pytest.mark.parametrize("error",[TimeoutError("timeout"),RuntimeError("HTTP 403 secret")])
def test_fallback_after_failure(setup,error):
    a,f,p,root,clock,response=setup
    f.side_effect=[error,response(auto._targets("0001067491")[1][2])]
    out=auto.maybe_retrieve_documents(a)
    assert out["status"]=="partial"
    assert f.call_count==2
    assert "secret" not in repr(out)
    assert out["attempts"][1]["status"]=="retrieved_for_review"
    assert auto.maybe_retrieve_documents(a)["cache_hit"] is True
    assert f.call_count==2


def test_policy_blocks_before_network(setup):
    a,f,p,*_=setup
    p.return_value=False
    out=auto.maybe_retrieve_documents(a)
    assert out["status"]=="unavailable"
    assert all(i["status"]=="blocked" for i in out["attempts"])
    f.assert_not_called()


def test_discovery_order_not_authority(setup):
    a,f,p,*_=setup
    target=auto._targets("0001067491")[1][2]
    auto.maybe_retrieve_documents(a,{"documents":[{"url":"https://unreviewed.example.com/report.pdf"},{"url":target},{"url":target}]})
    assert f.call_args_list[0].args==(target,)
    assert f.call_count==2
    assert all("data.sec.gov/" in call.args[0] for call in f.call_args_list)


@pytest.mark.parametrize("env,value",[("DSP_AUTO_DOCUMENT_RETRIEVAL","false"),("DSP_ENVIRONMENT","production")])
def test_disabled(setup,monkeypatch,env,value):
    a,f,*_=setup
    monkeypatch.setenv(env,value)
    assert auto.maybe_retrieve_documents(a) is None
    f.assert_not_called()


@pytest.mark.parametrize("field,value",[("isin","INE000000000"),("symbol","BAJFINANCE")])
def test_unreviewed_issuer(setup,field,value):
    a,f,*_=setup
    a["identity"][field]=value
    assert auto.maybe_retrieve_documents(a)["status"]=="blocked"
    f.assert_not_called()


@pytest.mark.parametrize("status",["unresolved","ambiguous","conflict","unsupported_methodology"])
def test_ineligible_status(setup,status):
    a,f,*_=setup
    a["status"]=status
    assert auto.maybe_retrieve_documents(a) is None
    f.assert_not_called()


@pytest.mark.parametrize("field,value",[("currency","USD"),("ambiguous",True),("asset_class","fund"),("exchange","NYSE")])
def test_ineligible_identity(setup,field,value):
    a,f,*_=setup
    a["identity"][field]=value
    assert auto.maybe_retrieve_documents(a) is None
    f.assert_not_called()


def test_private_root_required(setup,monkeypatch):
    a,f,*_=setup
    monkeypatch.delenv("DSP_AUTO_EVIDENCE_ROOT")
    assert auto.maybe_retrieve_documents(a)["status"]=="deferred"
    f.assert_not_called()


@pytest.mark.parametrize("kind",["hash","redirect","cik","schema","duplicate","nonfinite","content_type"])
def test_invalid_document_does_not_persist(setup,kind):
    a,f,p,root,_,response=setup
    def bad(url):
        doc,raw=response(url)
        if kind=="hash": doc.content_hash="0"*64
        elif kind=="redirect": doc.final_url="https://example.com/"
        elif kind=="content_type": doc.content_type="text/html"
        else:
            raw={"cik":b'{"cik":1,"facts":{"a":1}}',"schema":b'{"cik":1067491}',"duplicate":b'{"cik":1067491,"cik":1067491}',"nonfinite":b'{"cik":1067491,"facts":{"a":NaN}}'}[kind]
            doc.content_hash=hashlib.sha256(raw).hexdigest()
        return doc,raw
    f.side_effect=bad
    assert auto.maybe_retrieve_documents(a)["status"]=="unavailable"
    assert not list(root.iterdir())


def test_budget_and_busy(setup):
    a,f,p,root,clock,_=setup
    for i in range(3):
        assert auto.maybe_retrieve_documents(a)["status"]=="retrieved_for_review"
        clock[0]+=901
    assert auto.maybe_retrieve_documents(a)["status"]=="deferred"
    assert f.call_count==6
    auto._LOCK.acquire()
    try: assert auto.maybe_retrieve_documents(a)["limitation"]=="retrieval_capacity_busy"
    finally: auto._LOCK.release()


def test_storage_quota(setup,monkeypatch):
    a,f,p,root,*_=setup
    monkeypatch.setattr(auto,"_MAX_STORAGE_BYTES",1)
    assert auto.maybe_retrieve_documents(a)["status"]=="unavailable"
    assert not list(root.iterdir())
