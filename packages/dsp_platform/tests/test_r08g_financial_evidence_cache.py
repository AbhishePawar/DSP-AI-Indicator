from dataclasses import replace
from datetime import date, datetime, timezone, timedelta

import pytest

from contracts.enums import AssetClass

from dsp_platform.research_retrieval.ai_research_orchestrator import (
    ResearchRequest,
)

from dsp_platform.research_retrieval.financial_evidence_cache import (
    FinancialEvidenceCache,
    cache_key,
    SCHEMA_SQL,
)


REQ = ResearchRequest(
    "SYNTHETIC",
    "NSE",
    "INR",
    AssetClass.EQUITY,
    date(2026, 3, 31),
)

NOW = datetime(
    2026, 12, 11,
    tzinfo=timezone.utc,
)


def key(request=REQ, policy="v1", extraction="v1"):

    return cache_key(
        request,
        policy_version=policy,
        extraction_version=extraction,
    )


class FakeDatabase:

    def __init__(self):

        self.rows = {}
        self.fail = False
        self.last_sql = None

    def execute(self, sql, params):

        self.last_sql = sql

        k, raw, digest, expiry = params

        self.rows[k] = {
            "payload_json": raw,
            "payload_sha256": digest,
            "expires_at": expiry,
        }

    def fetchall(self, sql, params):

        if self.fail:
            raise RuntimeError("synthetic database failure")

        k, now = params

        row = self.rows.get(k)

        return [row] if row else []


def setup():

    db = FakeDatabase()

    clock = [NOW]

    cache = FinancialEvidenceCache(
        db,
        clock=lambda: clock[0],
    )

    return db, cache, clock


def store(cache, payload=None, **kwargs):

    cache.put(
        key(),
        payload or {"revenue": "1200.50"},
        retention_authorized=True,
        **kwargs,
    )


def test_stable_cache_key():

    assert key() == key()
    assert len(key()) == 64


@pytest.mark.parametrize(
    "changes",
    [
        {"symbol": "OTHER"},
        {"exchange": "BSE"},
        {"currency": "USD"},
        {"period_end": date(2025, 3, 31)},
    ],
)
def test_identity_separation(changes):

    assert key(replace(REQ, **changes)) != key()


def test_policy_version_separation():

    assert key(policy="v2") != key()


def test_extraction_version_separation():

    assert key(extraction="v2") != key()


def test_round_trip():

    db, cache, clock = setup()

    store(cache)

    result = cache.get_for_review(key())

    assert result["candidate_payload"] == {
        "revenue": "1200.50"
    }

    assert result["authorized_for_valuation"] is False


def test_missing_cache_entry():

    db, cache, clock = setup()

    assert cache.get_for_review(key()) is None


def test_expired_cache_entry():

    db, cache, clock = setup()

    store(cache, ttl_seconds=60)

    clock[0] += timedelta(seconds=61)

    assert cache.get_for_review(key()) is None


def test_tampered_payload():

    db, cache, clock = setup()

    store(cache)

    db.rows[key()]["payload_json"] = "{}"

    assert cache.get_for_review(key()) is None


def test_tampered_digest():

    db, cache, clock = setup()

    store(cache)

    db.rows[key()]["payload_sha256"] = "b"*64

    assert cache.get_for_review(key()) is None


def test_retention_permission_required():

    db, cache, clock = setup()

    with pytest.raises(ValueError):

        cache.put(key(), {"revenue": 1200})

    assert not db.rows


@pytest.mark.parametrize(
    "ttl",
    [0, -1, 86401, True],
)
def test_invalid_ttl(ttl):

    db, cache, clock = setup()

    with pytest.raises(ValueError):

        store(cache, ttl_seconds=ttl)


def test_payload_size_limit():

    db, cache, clock = setup()

    with pytest.raises(ValueError):

        store(cache, {"large": "x"*300000})


def test_nonfinite_value_rejected():

    db, cache, clock = setup()

    with pytest.raises(ValueError):

        store(cache, {"revenue": float("nan")})


def test_database_failure_isolated():

    db, cache, clock = setup()

    db.fail = True

    assert cache.get_for_review(key()) is None


def test_parameterized_sql():

    db, cache, clock = setup()

    store(cache)

    assert "VALUES (%s,%s,%s,%s)" in db.last_sql
    assert key() not in db.last_sql


def test_schema_not_created_automatically():

    db, cache, clock = setup()

    assert db.last_sql is None

    assert "CREATE TABLE IF NOT EXISTS" in SCHEMA_SQL


def test_cache_key_validation():

    db, cache, clock = setup()

    with pytest.raises(ValueError):

        cache.get_for_review("invalid-key")
