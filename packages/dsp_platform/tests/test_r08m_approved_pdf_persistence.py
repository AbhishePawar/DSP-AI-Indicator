from contextlib import contextmanager
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import Mock
import copy

import pytest

from dsp_platform.research_retrieval.approved_pdf_provider import ApprovedPdfRoute
from dsp_platform.research_retrieval.approved_pdf_persistence import persist_approved_recovery
from dsp_platform.research_retrieval.reviewed_document_cache import ReviewedDocumentCache
from dsp_platform.research_retrieval.financial_document_pipeline import DocumentPipelineResult
from dsp_platform.research_retrieval.financial_metric_extraction import MetricObservation
from dsp_platform.research_retrieval.multi_document_research import ResearchIdentity

ID = ResearchIdentity("HDFCBANK", "NSE", "INE040A01034", "INR", "equity",
                      date(2026, 3, 31), "consolidated", "bank")
START = date(2025, 4, 1)
NOW = datetime(2026, 12, 15, tzinfo=timezone.utc)
DIGEST = "a" * 64
URL = "https://example.org/report.pdf"
ROUTE = ApprovedPdfRoute(ID, START, URL, DIGEST, (3,), "issuer_annual_report", "approved")
OBS = MetricObservation(ID.symbol, ID.exchange, ID.isin, "total_assets", ID.period_end,
                        ID.accounting_basis, Decimal("100"), Decimal("100"),
                        "INR", "INR", URL, 3, DIGEST, "b"*64, "Total assets 100", 0)
DOC = DocumentPipelineResult(DIGEST, (OBS,), (), (), (), (), (3,))


class Database:
    def __init__(self):
        self.rows = {}
        self.writes = 0
        self.transactions = 0
        self.fail_write = False

    @contextmanager
    def transaction(self):
        self.transactions += 1
        before = copy.deepcopy(self.rows)
        try:
            yield self
        except Exception:
            self.rows = before
            raise

    def execute(self, query, params=None):
        if params is None:
            assert query.startswith(("SET LOCAL", "LOCK TABLE"))
            return
        key, raw, digest, expiry = params
        self.writes += 1
        self.rows[key] = dict(payload_json=raw, payload_sha256=digest, expires_at=expiry)
        if self.fail_write:
            raise RuntimeError("failed")

    def fetchall(self, query, params):
        key, cutoff = params
        row = self.rows.get(key)
        return [row] if row and row["expires_at"] > cutoff else []


def persist(db, **kwargs):
    arguments = dict(retained=(), documents=(DOC,), routes=(ROUTE,),
                     retention_authorized=True, clock=lambda: NOW)
    arguments.update(kwargs)
    return persist_approved_recovery(db, ID, START, **arguments)


def test_persist_then_reopen():
    db = Database()
    assert persist(db) == "saved"
    assert ReviewedDocumentCache(db, clock=lambda: NOW).load(
        ID, START, retention_authorized=True) == (DOC,)
    assert db.writes == 1


def test_disabled_does_not_open_transaction():
    db = Database()
    assert persist(db, retention_authorized=False) == "disabled"
    assert db.transactions == 0


def test_no_new_document_does_not_refresh_expiry():
    db = Database()
    assert persist(db) == "saved"
    assert persist(db, retained=(DOC,)) == "no_new_documents"
    assert db.writes == 1


def test_expired_record_recovered_on_demand():
    db = Database()
    assert persist(db) == "saved"
    later = NOW + timedelta(days=2)
    assert persist(db, clock=lambda: later) == "saved"
    assert ReviewedDocumentCache(db, clock=lambda: later).load(
        ID, START, retention_authorized=True) == (DOC,)
    assert db.writes == 2


def test_concurrent_record_preserved():
    db = Database()
    assert persist(db) == "saved"
    assert persist(db) == "concurrent_cache_change"
    assert db.writes == 1


def test_corrupt_live_record_not_overwritten():
    db = Database()
    assert persist(db) == "saved"
    next(iter(db.rows.values()))["payload_json"] += "corrupt"
    assert persist(db) == "existing_record_requires_review"
    assert db.writes == 1


@pytest.mark.parametrize("routes,documents,expected", [
    ((), (DOC,), "unapproved_document"),
    ((replace(ROUTE, period_start=None),), (DOC,), "unapproved_document"),
    ((replace(ROUTE, url="https://example.org/different.pdf"),), (DOC,), "invalid_evidence"),
    ((replace(ROUTE, pages=(4,)),), (DOC,), "invalid_evidence"),
    ((ROUTE,), (replace(DOC, authorized_for_valuation=True),), "invalid_evidence"),
    ((ROUTE,), (DOC, DOC), "invalid_evidence"),
])
def test_invalid_or_unapproved_document_never_written(routes, documents, expected):
    db = Database()
    assert persist(db, routes=routes, documents=documents) == expected
    assert not db.rows and db.transactions == 0


def test_failed_write_rolls_back():
    db = Database()
    db.fail_write = True
    assert persist(db) == "persistence_unavailable"
    assert not db.rows


def test_database_unavailable():
    assert persist(None) == "database_unavailable"


def test_existing_documents_not_replaced():
    db = Database()
    assert persist(db, retained=(DOC,), documents=()) == "existing_evidence_changed"
    assert db.transactions == 0


def test_append_new_document_preserves_previous_evidence():
    db = Database()
    assert persist(db) == "saved"
    digest = "c"*64
    url = "https://example.org/second.pdf"
    route = replace(ROUTE, document_sha256=digest, url=url)
    second = replace(DOC, document_sha256=digest,
                     observations=(replace(OBS, document_sha256=digest, source_url=url),))
    assert persist(db, retained=(DOC,), documents=(DOC, second),
                   routes=(ROUTE, route)) == "saved"
    assert ReviewedDocumentCache(db, clock=lambda: NOW).load(
        ID, START, retention_authorized=True) == (DOC, second)
