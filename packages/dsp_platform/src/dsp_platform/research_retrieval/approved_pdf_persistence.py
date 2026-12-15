"""Persist successful approved PDF recoveries, never vendor or AI candidates.

The caller must enable retention and supply the server-owned route catalogue.
A short transaction protects concurrent operator ingestion. No schema creation,
network activity, or stale evidence authorization happens here.
"""
from dataclasses import asdict
from datetime import datetime, timezone
import json

from .approved_pdf_provider import validate_route
from .financial_document_pipeline import DocumentPipelineResult
from .reviewed_document_cache import ReviewedDocumentCache, _context, _key, POLICY_VERSION


def _canonical(documents):
    # Compare the serialized representation: JSON decoding may turn nested
    # tuples into lists without changing the underlying evidence.
    return json.dumps([asdict(d) for d in documents], default=str,
                      sort_keys=True, separators=(",", ":"), allow_nan=False)


def persist_approved_recovery(database, identity, period_start, *,
                              retained, documents, routes,
                              policy_version=POLICY_VERSION,
                              retention_authorized=False, clock=None):
    if retention_authorized is not True:
        return "disabled"
    if database is None:
        return "database_unavailable"
    try:
        if (not isinstance(retained, tuple) or not isinstance(documents, tuple)
                or not isinstance(routes, tuple) or len(routes) > 32
                or len(retained) > 16 or len(documents) > 16
                or not all(isinstance(d, DocumentPipelineResult)
                           for d in retained + documents)):
            return "invalid_evidence"
        if _canonical(documents) == _canonical(retained):
            return "no_new_documents"
        if len(documents) <= len(retained) or _canonical(documents[:len(retained)]) != _canonical(retained):
            return "existing_evidence_changed"
        if len({d.document_sha256 for d in documents}) != len(documents):
            return "invalid_evidence"
        eligible = {}
        for route in routes:
            validate_route(route)
            if route.identity == identity and route.period_start == period_start:
                eligible[route.document_sha256] = route
        sources = {}
        for document in documents:
            route = eligible.get(document.document_sha256)
            # Do not silently replace manually retained sources with an
            # incomplete automatic route catalogue.
            if route is None:
                return "unapproved_document"
            if (not document.observations
                    or document.financial_metrics_verified is not False
                    or document.authorized_for_valuation is not False
                    or any(o.source_url != route.url or o.physical_page not in route.pages
                           for o in document.observations)):
                return "invalid_evidence"
            sources[document.document_sha256] = route.url
        now = clock or (lambda: datetime.now(timezone.utc))
        key = _key(_context(identity, period_start), policy_version)
        with database.transaction() as txn:
            txn.execute("SET LOCAL lock_timeout = '2s'")
            txn.execute("SET LOCAL statement_timeout = '5s'")
            txn.execute("LOCK TABLE dsp_financial_evidence_cache_v1 IN SHARE ROW EXCLUSIVE MODE")
            store = ReviewedDocumentCache(txn, policy_version=policy_version, clock=now)
            current = store.load(identity, period_start, retention_authorized=True)
            if _canonical(current) != _canonical(retained):
                return "concurrent_cache_change"
            rows = txn.fetchall(
                "SELECT expires_at FROM dsp_financial_evidence_cache_v1 "
                "WHERE cache_key=%s AND expires_at>%s", (key, now()))
            if rows and not current:
                # An unexpired but unreadable row is not a normal cache miss.
                return "existing_record_requires_review"
            store.save(identity, period_start, documents, sources=sources,
                       review_reference="Automatic recovery from exact server-reviewed public PDF routes",
                       retention_authorized=True, ttl_seconds=86400)
            loaded = store.load(identity, period_start, retention_authorized=True)
            if _canonical(loaded) != _canonical(documents):
                raise ValueError("Cache read-back mismatch")
        return "saved"
    except Exception:
        return "persistence_unavailable"
