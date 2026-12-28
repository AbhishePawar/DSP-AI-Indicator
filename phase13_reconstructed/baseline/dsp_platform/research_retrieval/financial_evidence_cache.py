"""Private cache of public-source evidence payloads; never a trust authority.

The server must authorize retention and revalidate every returned payload.
No DDL runs implicitly. Expired rows require an operator-managed cleanup.
"""
from dataclasses import asdict
from datetime import datetime, timezone, timedelta
import hashlib
import json
import re

from .ai_research_orchestrator import ResearchRequest

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS dsp_financial_evidence_cache_v1 (
    cache_key TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    payload_sha256 TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
)
"""
MAX_BYTES = 262144


def _serialize(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False,
                      ensure_ascii=True)


def cache_key(request, *, policy_version, extraction_version):
    if not isinstance(request, ResearchRequest):
        raise ValueError("invalid request")
    for version in (policy_version, extraction_version):
        if not isinstance(version, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", version):
            raise ValueError("invalid version")
    identity = asdict(request)
    identity["period_end"] = request.period_end.isoformat()
    identity["asset_class"] = request.asset_class.value
    raw = _serialize({"schema": 1, "identity": identity, "policy": policy_version,
                      "extraction": extraction_version})
    return hashlib.sha256(raw.encode()).hexdigest()


def _check_key(key):
    if not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}", key):
        raise ValueError("invalid cache key")


class FinancialEvidenceCache:
    """PostgreSQL DatabasePort adapter; SQL parameters use psycopg syntax."""

    def __init__(self, database, *, clock=None):
        self._db = database
        self._clock = clock or (lambda: datetime.now(timezone.utc))

    def put(self, key, payload, *, ttl_seconds=3600, retention_authorized=False):
        _check_key(key)
        if retention_authorized is not True:
            raise ValueError("retention authorization required")
        if type(ttl_seconds) is not int or not 1 <= ttl_seconds <= 86400:
            raise ValueError("invalid TTL")
        if not isinstance(payload, dict):
            raise ValueError("invalid payload")
        raw = _serialize({"schema": 1, "cache_key": key, "candidate_payload": payload,
                          "authorized_for_valuation": False})
        if len(raw.encode()) > MAX_BYTES:
            raise ValueError("payload too large")
        digest = hashlib.sha256(raw.encode()).hexdigest()
        expiry = self._clock() + timedelta(seconds=ttl_seconds)
        self._db.execute(
            "INSERT INTO dsp_financial_evidence_cache_v1 "
            "(cache_key,payload_json,payload_sha256,expires_at) VALUES (%s,%s,%s,%s) "
            "ON CONFLICT (cache_key) DO UPDATE SET payload_json=EXCLUDED.payload_json, "
            "payload_sha256=EXCLUDED.payload_sha256, expires_at=EXCLUDED.expires_at",
            (key, raw, digest, expiry))

    def get_for_review(self, key):
        _check_key(key)
        try:
            rows = self._db.fetchall(
                "SELECT payload_json,payload_sha256,expires_at FROM "
                "dsp_financial_evidence_cache_v1 WHERE cache_key=%s AND expires_at>%s",
                (key, self._clock()))
            if len(rows) != 1:
                return None
            row = rows[0]
            raw = row["payload_json"]
            if (not isinstance(raw, str) or len(raw.encode()) > MAX_BYTES
                    or row["expires_at"] <= self._clock()
                    or hashlib.sha256(raw.encode()).hexdigest() != row["payload_sha256"]):
                return None
            data = json.loads(raw)
            if (data.get("schema") != 1 or data.get("cache_key") != key
                    or data.get("authorized_for_valuation") is not False
                    or not isinstance(data.get("candidate_payload"), dict)):
                return None
            return data
        except Exception:
            return None
