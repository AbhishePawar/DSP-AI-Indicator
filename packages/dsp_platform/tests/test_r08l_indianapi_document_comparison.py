from datetime import date
from copy import deepcopy
from dsp_platform.research_retrieval.indianapi_document_comparison import compare_annual_snapshot

END = date(2026,3,31)
ISIN = "INE021A01026"
HASH = "a"*64

def fixture():
    rows = [("total_assets","vendor_total_assets","BAL","100"),
            ("profit_before_tax","vendor_profit_before_tax","INC","20"),
            ("operating_cash_flow","vendor_operating_cash_flow","CAS","30")]
    snapshot = {"symbol":"ASIANPAINT","provider_identity_matched":True,
        "financial_metrics_verified":False,"authorized_for_valuation":False,
        "authorized_for_customer_display":False,"response_sha256":HASH,
        "periods":[{"period_end":str(END),"provider_period_type":"Annual",
                    "duration_months_by_statement":{"INC":"12","CAS":"12"},
                    "mapped_candidates":{k:{"decimal":v,"statement":s,"source_hash":HASH} for _,k,s,v in rows}}]}
    refs = [{"symbol":"ASIANPAINT","isin":ISIN,"exchange":"NSE","accounting_basis":"consolidated",
             "period_end":str(END),"metric":m,"normalized_unit":"INR","normalized_value":str(int(v)*10_000_000),
             "document_sha256":"b"*64,"text_sha256":"c"*64,
             "financial_metrics_verified":False,"authorized_for_valuation":False} for m,_,_,v in rows]
    return snapshot, refs

def compare(snapshot, refs):
    return compare_annual_snapshot(snapshot, refs, symbol="ASIANPAINT", isin=ISIN, period_end=END)

def test_three_matching_anchors_only_support_hypothesis():
    s,r=fixture()
    result=compare(s,r)
    assert result["scale_hypothesis"] == "10000000"
    assert result["vendor_accounting_basis"] is None
    assert not result["financial_metrics_verified"]
    assert not result["authorized_for_valuation"]
    assert not result["authorized_for_customer_display"]

def test_mismatch_blocks_hypothesis():
    s,r=fixture()
    r[1]["normalized_value"]="200"
    assert compare(s,r)["scale_hypothesis"] is None

def test_no_annual_interim_substitution():
    s,r=fixture()
    s["periods"][0]["provider_period_type"]="Interim"
    assert compare(s,r)["status"]=="annual_period_unavailable"

def test_same_date_interim_does_not_confuse_annual():
    s,r=fixture()
    extra=deepcopy(s["periods"][0])
    extra["provider_period_type"]="Interim"
    s["periods"].append(extra)
    assert compare(s,r)["scale_hypothesis"]=="10000000"

def test_wrong_flow_duration_not_compared():
    s,r=fixture()
    s["periods"][0]["duration_months_by_statement"]["CAS"]="6"
    assert compare(s,r)["scale_hypothesis"] is None

def test_conflicting_document_values_not_selected():
    s,r=fixture()
    r.append(dict(r[0],normalized_value="1"))
    assert compare(s,r)["scale_hypothesis"] is None

def test_wrong_identity_not_used():
    s,r=fixture()
    r[0]["isin"]="OTHER"
    assert compare(s,r)["scale_hypothesis"] is None

def test_wrong_response_hash_not_used():
    s,r=fixture()
    s["periods"][0]["mapped_candidates"]["vendor_total_assets"]["source_hash"]="d"*64
    assert compare(s,r)["scale_hypothesis"] is None
