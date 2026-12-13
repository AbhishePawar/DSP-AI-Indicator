from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
import json

import pytest

from dsp_platform.research_retrieval.reviewed_document_cache import ReviewedDocumentCache
from dsp_platform.research_retrieval.financial_document_pipeline import DocumentPipelineResult
from dsp_platform.research_retrieval.financial_metric_extraction import MetricObservation
from dsp_platform.research_retrieval.multi_document_research import ResearchIdentity

END = date(2026, 3, 31)
START = date(2025, 4, 1)
IDENTITY = ResearchIdentity("ASIANPAINT", "NSE", "INE021A01026", "INR", "equity", END, "consolidated")
DIGEST = "a" * 64
URL = "https://example.org/annual.pdf"
NOW = datetime(2026, 12, 13, tzinfo=timezone.utc)

class MemoryDatabase:
    def __init__(self):
        self.rows = {}
        self.reads = 0
    def execute(self, sql, params):
        key, raw, digest, expiry = params
        self.rows[key] = {"payload_json": raw, "payload_sha256": digest, "expires_at": expiry}
    def fetchall(self, sql, params):
        self.reads += 1
        key, cutoff = params
        row = self.rows.get(key)
        return [row] if row and row["expires_at"] > cutoff else []

def document():
    obs = MetricObservation(
        IDENTITY.symbol, IDENTITY.exchange, IDENTITY.isin, "total_assets", END,
        IDENTITY.accounting_basis, Decimal("123.456789"), Decimal("1234567890"),
        "INR crore", "INR", URL, 3, DIGEST, "b" * 64, "Total assets 123.456789", 0,
    )
    conflict = (IDENTITY.symbol, IDENTITY.exchange, IDENTITY.isin,
                IDENTITY.accounting_basis, END, "revenue")
    return DocumentPipelineResult(DIGEST, (obs,), (), (conflict,), (), (), (3,))

@pytest.fixture
def cache():
    db = MemoryDatabase()
    return ReviewedDocumentCache(db, clock=lambda: NOW), db

def save(cache, doc=None, **kwargs):
    cache.save(IDENTITY, START, (document() if doc is None else doc,),
               sources={DIGEST: URL}, review_reference="operator review 1",
               **kwargs)

def test_round_trip_preserves_decimals_and_conflicts(cache):
    store, db = cache
    save(store, retention_authorized=True)
    reopened = ReviewedDocumentCache(db, clock=lambda: NOW)
    assert reopened.load(IDENTITY, START, retention_authorized=True) == (document(),)
    assert len(db.rows) == 1

def test_permission_required_for_read_and_write(cache):
    store, db = cache
    with pytest.raises(PermissionError):
        save(store)
    assert store.load(IDENTITY, START) == ()
    assert db.reads == 0
    assert not db.rows

@pytest.mark.parametrize("identity,start", [
    (replace(IDENTITY, accounting_basis="standalone"), START),
    (replace(IDENTITY, currency="USD"), START),
    (replace(IDENTITY, subtype="bank"), START),
    (IDENTITY, date(2025, 10, 1)),
    (IDENTITY, None),
])
def test_no_cross_context_reuse(cache, identity, start):
    store, _ = cache
    save(store, retention_authorized=True)
    assert store.load(identity, start, retention_authorized=True) == ()

def test_policy_change_invalidates_cache(cache):
    store, db = cache
    save(store, retention_authorized=True)
    other = ReviewedDocumentCache(db, policy_version="new-policy", clock=lambda: NOW)
    assert other.load(IDENTITY, START, retention_authorized=True) == ()

def test_expiration(cache):
    store, db = cache
    save(store, retention_authorized=True, ttl_seconds=1)
    later = ReviewedDocumentCache(db, clock=lambda: NOW + timedelta(seconds=2))
    assert later.load(IDENTITY, START, retention_authorized=True) == ()

def test_corruption_rejected(cache):
    store, db = cache
    save(store, retention_authorized=True)
    row = next(iter(db.rows.values()))
    row["payload_json"] += " "
    assert store.load(IDENTITY, START, retention_authorized=True) == ()

def test_authority_tampering_rejected_even_if_digest_recomputed(cache):
    store, db = cache
    save(store, retention_authorized=True)
    row = next(iter(db.rows.values()))
    raw = json.loads(row["payload_json"])
    raw["candidate_payload"]["documents"][0]["observations"][0]["authorized_for_valuation"] = True
    row["payload_json"] = json.dumps(raw)
    row["payload_sha256"] = sha256(row["payload_json"].encode()).hexdigest()
    assert store.load(IDENTITY, START, retention_authorized=True) == ()

def test_invalid_observation_source_rejected(cache):
    store, _ = cache
    doc = document()
    doc = replace(doc, observations=(replace(doc.observations[0], source_url="https://example.org/other.pdf"),))
    with pytest.raises(ValueError):
        save(store, doc, retention_authorized=True)

def test_no_authorized_financial_observation(cache):
    store, _ = cache
    doc = document()
    doc = replace(doc, observations=(replace(doc.observations[0], financial_metrics_verified=True),))
    with pytest.raises(ValueError):
        save(store, doc, retention_authorized=True)

def test_database_failure_is_cache_miss(cache):
    store, db = cache
    def fail(*args):
        raise RuntimeError("database unavailable")
    db.fetchall = fail
    assert store.load(IDENTITY, START, retention_authorized=True) == ()
