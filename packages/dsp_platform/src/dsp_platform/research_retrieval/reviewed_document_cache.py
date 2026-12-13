"""PostgreSQL reuse of operator-reviewed public financial document candidates.

Retention and source approval are explicit. The cache is not an authority
for financial facts. Scope includes the full security and reporting context,
policy revision and extraction revision. No vendor or customer data belongs
in this cache.
"""
from dataclasses import asdict, fields
from datetime import date
from decimal import Decimal
from hashlib import sha256
from urllib.parse import urlsplit
import json
import re

from .amfi_identity import valid_isin
from .financial_document_pipeline import DocumentPipelineResult
from .financial_evidence_cache import FinancialEvidenceCache
from .financial_metric_extraction import MetricObservation
from .multi_document_research import merge_document_results, validate_identity

POLICY_VERSION = "reviewed-public-document-v1"
EXTRACTION_VERSION = "r08m-document-v1"


def _json(value):
    if isinstance(value, (Decimal, date)):
        return str(value)
    raise TypeError("Unsupported evidence type")


def _context(identity, period_start):
    validate_identity(identity)
    if not valid_isin(identity.isin):
        raise ValueError("Invalid ISIN")
    if period_start is not None and (type(period_start) is not date
                                     or period_start >= identity.period_end):
        raise ValueError("Invalid reporting period")
    result = asdict(identity)
    result["period_end"] = identity.period_end.isoformat()
    result["period_start"] = period_start.isoformat() if period_start else None
    return result


def _key(context, policy_version):
    if not isinstance(policy_version, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", policy_version):
        raise ValueError("Invalid retention policy version")
    raw = json.dumps({"context": context, "policy": policy_version,
                      "extraction": EXTRACTION_VERSION},
                     sort_keys=True, separators=(",", ":"))
    return sha256(raw.encode()).hexdigest()


def _safe_url(value):
    if (not isinstance(value, str) or not 1 <= len(value) <= 4096
            or re.search(r"[\x00-\x20\\]", value)):
        return False
    try:
        p = urlsplit(value)
        return (p.scheme == "https" and bool(p.hostname)
                and p.username is None and p.password is None
                and p.port in (None, 443) and not p.query and not p.fragment)
    except ValueError:
        return False


def _validate(identity, results, sources):
    if not isinstance(results, tuple) or not 1 <= len(results) <= 16:
        raise ValueError("Invalid document collection")
    if not isinstance(sources, dict) or not 1 <= len(sources) <= 16:
        raise ValueError("Missing reviewed source bindings")
    for digest, url in sources.items():
        if not re.fullmatch(r"[0-9a-f]{64}", digest) or not _safe_url(url):
            raise ValueError("Invalid reviewed source binding")
    if set(sources) != {r.document_sha256 for r in results}:
        raise ValueError("Document binding mismatch")
    if len(results) != len(sources):
        raise ValueError("Duplicate document result")
    for result in results:
        if result.financial_metrics_verified is not False or result.authorized_for_valuation is not False:
            raise ValueError("Unexpected financial authority")
        for obs in result.observations:
            if (obs.source_url != sources[result.document_sha256]
                    or obs.financial_metrics_verified is not False
                    or obs.authorized_for_valuation is not False
                    or not re.fullmatch(r"[0-9a-f]{64}", obs.text_sha256)
                    or type(obs.physical_page) is not int or obs.physical_page < 1
                    or type(obs.text_offset) is not int or obs.text_offset < 0
                    or not isinstance(obs.excerpt, str) or not 1 <= len(obs.excerpt) <= 10000
                    or not isinstance(obs.reported_value, Decimal) or not obs.reported_value.is_finite()):
                raise ValueError("Invalid observation provenance")
    return merge_document_results(identity, results)


def _decode_result(raw):
    if not isinstance(raw, dict) or set(raw) != {f.name for f in fields(DocumentPipelineResult)}:
        raise ValueError("Invalid cached document")
    if raw["financial_metrics_verified"] is not False or raw["authorized_for_valuation"] is not False:
        raise ValueError("Invalid cached document authority")
    obs = []
    if not isinstance(raw["observations"], list) or len(raw["observations"]) > 4096:
        raise ValueError("Invalid cached observations")
    for item in raw["observations"]:
        if not isinstance(item, dict) or set(item) != {f.name for f in fields(MetricObservation)}:
            raise ValueError("Invalid observation")
        if item["financial_metrics_verified"] is not False or item["authorized_for_valuation"] is not False:
            raise ValueError("Invalid observation authority")
        values = dict(item)
        values["period_end"] = date.fromisoformat(values["period_end"])
        for key in ("reported_value", "normalized_value"):
            if not isinstance(values[key], str):
                raise ValueError("Invalid decimal encoding")
            values[key] = Decimal(values[key])
        obs.append(MetricObservation(**values))
    keys = []
    for key in raw["conflicting_keys"]:
        if not isinstance(key, list) or len(key) != 6:
            raise ValueError("Invalid conflict")
        keys.append(tuple(key[:4]) + (date.fromisoformat(key[4]), key[5]))
    return DocumentPipelineResult(
        document_sha256=raw["document_sha256"], observations=tuple(obs),
        missing_metrics=tuple(raw["missing_metrics"]), conflicting_keys=tuple(keys),
        withheld_pages=tuple(tuple(x) for x in raw["withheld_pages"]),
        unavailable_pages=tuple(raw["unavailable_pages"]), resolved_pages=tuple(raw["resolved_pages"]),
    )


class ReviewedDocumentCache:
    """Only an authorized operator ingestion process can call save."""

    def __init__(self, database, *, policy_version=POLICY_VERSION, clock=None):
        self._cache = FinancialEvidenceCache(database, clock=clock)
        self._policy_version = policy_version

    def save(self, identity, period_start, results, *, sources, review_reference,
             retention_authorized=False, ttl_seconds=86400):
        if retention_authorized is not True:
            raise PermissionError("Public document retention not approved")
        if not isinstance(review_reference, str) or not 1 <= len(review_reference.strip()) <= 500:
            raise ValueError("Missing review reference")
        context = _context(identity, period_start)
        _validate(identity, results, sources)
        payload = {"context": context, "sources": sources,
                   "review_reference": review_reference,
                   "policy": self._policy_version, "extraction": EXTRACTION_VERSION,
                   "documents": [asdict(r) for r in results],
                   "financial_metrics_verified": False, "authorized_for_valuation": False,
                   "authorized_for_customer_display": False}
        normalized = json.loads(json.dumps(payload, default=_json, allow_nan=False))
        self._cache.put(_key(context, self._policy_version), normalized,
                        ttl_seconds=ttl_seconds, retention_authorized=True)

    def load(self, identity, period_start, *, retention_authorized=False):
        if retention_authorized is not True:
            return ()
        try:
            context = _context(identity, period_start)
            record = self._cache.get_for_review(_key(context, self._policy_version))
            if not record:
                return ()
            payload = record["candidate_payload"]
            if (payload["context"] != context or payload["policy"] != self._policy_version
                    or payload["extraction"] != EXTRACTION_VERSION
                    or payload["financial_metrics_verified"] is not False
                    or payload["authorized_for_valuation"] is not False
                    or payload["authorized_for_customer_display"] is not False
                    or not isinstance(payload["review_reference"], str)
                    or not 1 <= len(payload["review_reference"].strip()) <= 500
                    or not isinstance(payload["documents"], list)
                    or not 1 <= len(payload["documents"]) <= 16):
                return ()
            results = tuple(_decode_result(r) for r in payload["documents"])
            _validate(identity, results, payload["sources"])
            return results
        except Exception:
            # DB outage, expiration, corruption or context mismatch must never
            # stop complementary provider recovery.
            return ()
