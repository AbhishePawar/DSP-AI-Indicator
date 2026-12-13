from dataclasses import replace
from decimal import Decimal
import pytest
from dsp_platform.research_retrieval.indianapi_primary import IndianApiSnapshot
from dsp_platform.research_retrieval.indianapi_snapshot_normalization import normalize_stock_snapshot

SNAPSHOT = IndianApiSnapshot("TCS", "/stock", "https://stock.indianapi.in/stock?name=TCS",
    "2026-12-13T00:00:00+00:00", "a"*64, {"value": Decimal("123.45")}, True)

def normalize(payload, *, requested_symbol, source_hash):
    assert requested_symbol == "TCS"
    assert payload["value"] == "123.45"
    return {"source_hash": source_hash, "periods": [{"money_unit_scale": None, "currency": None}]}

def test_preserve_provenance_and_unknown_context():
    result = normalize_stock_snapshot(SNAPSHOT, normalizer=normalize)
    assert result["response_sha256"] == SNAPSHOT.response_sha256
    assert result["periods"][0]["currency"] is None
    assert result["periods"][0]["money_unit_scale"] is None
    assert not result["authorized_for_valuation"]
    assert not result["authorized_for_customer_display"]
    assert not result["identity_independently_verified"]

@pytest.mark.parametrize("changes", [
    {"provider_identity_matched": False}, {"endpoint": "/historical_stats"},
    {"financial_metrics_verified": True}, {"authorized_for_valuation": True},
    {"authorized_for_customer_display": True}, {"response_sha256": "bad"},
])
def test_reject_ineligible_snapshot(changes):
    with pytest.raises(ValueError):
        normalize_stock_snapshot(replace(SNAPSHOT, **changes), normalizer=normalize)

def test_reject_wrong_hash():
    with pytest.raises(ValueError):
        normalize_stock_snapshot(SNAPSHOT, normalizer=lambda *a, **k: {"source_hash":"b"*64,"periods":[]})
