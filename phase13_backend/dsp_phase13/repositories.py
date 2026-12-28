"""PostgreSQL DatabasePort repositories for DSP AI Indicator Phase 13.

Uses the exact production DatabasePort interface (`execute(sql, params)` and
`fetchall(sql, params)` with psycopg `%s` placeholders) used by
`FinancialEvidenceCache` and `ReviewedDocumentCache`.

Includes a thread-safe `SqliteDatabasePort` for isolated offline integration
and concurrency testing without touching production PostgreSQL.
"""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
import json
import re
import sqlite3
from threading import RLock
from typing import Any, Callable, Iterator, Protocol, Sequence
import uuid


class DatabasePort(Protocol):
    """Production psycopg-compatible DatabasePort contract."""

    def execute(self, sql: str, params: Sequence[Any] = ()) -> Any: ...
    def fetchall(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]: ...


class RepositoryError(RuntimeError):
    """Raised when a durable persistence operation fails."""


class QuotaExhaustedError(RepositoryError):
    """Raised when a transactional API quota reservation exceeds configured limits."""


class DuplicateRequestError(RepositoryError):
    """Raised when an idempotency key already holds a conflicting active reservation."""


def _utc_now(clock: Callable[[], datetime] | None = None) -> datetime:
    now = clock() if clock else datetime.now(UTC)
    if now.tzinfo is None:
        return now.replace(tzinfo=UTC)
    return now.astimezone(UTC)


def _iso_utc(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC).isoformat()


def _parse_iso_dt(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    dt = datetime.fromisoformat(str(value))
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


def _parse_iso_date(value: Any) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    return date.fromisoformat(str(value)[:10])


def _valid_sha256(value: str) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"[0-9a-f]{64}", value))


def _valid_isin(value: str) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", value):
        return False
    digits = "".join(str(int(c, 36)) for c in value)
    return (
        sum(sum(map(int, str(int(c) * (1 + i % 2)))) for i, c in enumerate(digits[::-1])) % 10
        == 0
    )


@contextmanager
def _db_transaction(db: Any) -> Iterator[None]:
    """Use native transaction context manager if exposed by DatabasePort."""
    tx = getattr(db, "transaction", None)
    if callable(tx):
        with tx():
            yield
    else:
        yield


# ---------------------------------------------------------------------------
# Isolated SQLite DatabasePort adapter (for local/CI transactional tests only)
# ---------------------------------------------------------------------------

SQLITE_TEST_SCHEMA = """
CREATE TABLE IF NOT EXISTS dsp_security_master (
    security_id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    exchange TEXT NOT NULL,
    isin TEXT,
    asset_class TEXT NOT NULL,
    sector TEXT,
    industry TEXT,
    reporting_currency TEXT NOT NULL DEFAULT 'INR',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(symbol, exchange)
);

CREATE TABLE IF NOT EXISTS dsp_governed_releases (
    release_id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    isin TEXT NOT NULL,
    exchange TEXT NOT NULL,
    currency TEXT NOT NULL,
    snapshot_sha256 TEXT NOT NULL,
    accounting_basis TEXT NOT NULL CHECK (accounting_basis IN ('consolidated', 'standalone')),
    price_decimal TEXT NOT NULL,
    quote_time TEXT NOT NULL,
    quote_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    identity_verified INTEGER NOT NULL DEFAULT 0,
    quote_verified INTEGER NOT NULL DEFAULT 0,
    valuation_permitted INTEGER NOT NULL DEFAULT 0,
    semantics_verified INTEGER NOT NULL DEFAULT 0,
    governance_status TEXT NOT NULL DEFAULT 'pending_review'
        CHECK (governance_status IN ('pending_review', 'approved', 'rejected', 'revoked')),
    reviewer_id TEXT,
    reviewer_email TEXT,
    rationale TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dsp_governed_filings (
    filing_id TEXT PRIMARY KEY,
    release_id TEXT NOT NULL REFERENCES dsp_governed_releases(release_id),
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    fiscal_year INTEGER NOT NULL,
    filed_date TEXT NOT NULL,
    document_sha256 TEXT NOT NULL,
    money_scale INTEGER NOT NULL,
    share_scale INTEGER NOT NULL,
    revenue_key TEXT NOT NULL,
    restated INTEGER NOT NULL DEFAULT 0,
    source_url TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dsp_governed_evidence_records (
    record_pk TEXT PRIMARY KEY,
    filing_id TEXT NOT NULL REFERENCES dsp_governed_filings(filing_id),
    evidence_id TEXT NOT NULL,
    ticker TEXT NOT NULL,
    claim TEXT NOT NULL,
    status TEXT NOT NULL,
    freshness TEXT NOT NULL,
    source_tier TEXT NOT NULL,
    source_name TEXT NOT NULL,
    provider TEXT NOT NULL,
    publisher TEXT NOT NULL DEFAULT '',
    retrieved_at TEXT NOT NULL,
    published_at TEXT NOT NULL,
    effective_period TEXT NOT NULL,
    document_id TEXT,
    canonical_url TEXT NOT NULL,
    original_url TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    metric_name TEXT NOT NULL,
    metric_value REAL,
    units TEXT NOT NULL,
    raw_excerpt TEXT NOT NULL,
    document_location TEXT,
    rejection_reason TEXT,
    corroborated_by_json TEXT NOT NULL DEFAULT '[]',
    conflicts_with_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dsp_governed_release_revocations (
    revocation_id TEXT PRIMARY KEY,
    release_id TEXT NOT NULL REFERENCES dsp_governed_releases(release_id),
    revoked_by_id TEXT NOT NULL,
    revoked_by_email TEXT NOT NULL,
    rationale TEXT NOT NULL,
    revoked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dsp_api_quota_reservations (
    reservation_id TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    provider_id TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    symbol TEXT NOT NULL,
    credits_reserved INTEGER NOT NULL DEFAULT 1 CHECK (credits_reserved > 0),
    usage_day TEXT NOT NULL,
    usage_month TEXT NOT NULL,
    reservation_status TEXT NOT NULL DEFAULT 'reserved'
        CHECK (reservation_status IN ('reserved', 'committed', 'released')),
    worker_id TEXT NOT NULL,
    http_status INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dsp_agent_execution_history (
    execution_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    security_id TEXT,
    agent_code TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    status TEXT NOT NULL,
    provider_used TEXT,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    llm_calls_used INTEGER NOT NULL DEFAULT 0,
    http_calls_used INTEGER NOT NULL DEFAULT 0,
    failure_reason TEXT,
    executed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dsp_research_reports (
    report_id TEXT PRIMARY KEY,
    analysis_id TEXT NOT NULL UNIQUE,
    security_id TEXT NOT NULL,
    pipeline_version TEXT NOT NULL,
    execution_layer TEXT NOT NULL,
    overall_dsp_score REAL,
    reconciliation_status TEXT NOT NULL,
    section_matrix_json TEXT NOT NULL,
    report_payload_json TEXT NOT NULL,
    generated_at TEXT NOT NULL
);
"""


class SqliteDatabasePort:
    """Thread-safe SQLite DatabasePort for offline transactional tests.

    Translates psycopg `%s` placeholders to SQLite `?` safely and serializes
    transactions via an RLock + `BEGIN IMMEDIATE` to model PostgreSQL locking.
    """

    def __init__(self, path: str = ":memory:") -> None:
        self._lock = RLock()
        self._conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._in_tx = False
        self.fault_inject_error: Exception | None = None

    def boot_schema(self) -> None:
        with self._lock:
            self._conn.executescript(SQLITE_TEST_SCHEMA)

    def _adapt_params(self, params: Sequence[Any]) -> tuple[Any, ...]:
        out: list[Any] = []
        for p in params:
            if isinstance(p, datetime):
                out.append(_iso_utc(p))
            elif isinstance(p, date):
                out.append(p.isoformat())
            elif isinstance(p, Decimal):
                out.append(str(p))
            elif isinstance(p, bool):
                out.append(1 if p else 0)
            else:
                out.append(p)
        return tuple(out)

    @staticmethod
    def _adapt_sql(sql: str) -> str:
        return sql.replace("%s", "?")

    @contextmanager
    def transaction(self) -> Iterator[None]:
        with self._lock:
            if self.fault_inject_error is not None:
                raise self.fault_inject_error
            nested = self._in_tx
            if not nested:
                self._conn.execute("BEGIN IMMEDIATE")
                self._in_tx = True
            try:
                yield
            except Exception:
                if not nested and self._in_tx:
                    self._conn.execute("ROLLBACK")
                    self._in_tx = False
                raise
            else:
                if not nested and self._in_tx:
                    self._conn.execute("COMMIT")
                    self._in_tx = False

    def execute(self, sql: str, params: Sequence[Any] = ()) -> Any:
        with self._lock:
            if self.fault_inject_error is not None:
                raise self.fault_inject_error
            cur = self._conn.execute(self._adapt_sql(sql), self._adapt_params(params))
            return cur

    def fetchall(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
        with self._lock:
            if self.fault_inject_error is not None:
                raise self.fault_inject_error
            cur = self._conn.execute(self._adapt_sql(sql), self._adapt_params(params))
            return [dict(row) for row in cur.fetchall()]

    def close(self) -> None:
        with self._lock:
            self._conn.close()


# ---------------------------------------------------------------------------
# 1. Security Master & NSE ISIN Identity Repository
# ---------------------------------------------------------------------------


class SecurityIdentityRepository:
    """Durable verified security identity registry backed by `dsp_security_master`."""

    def __init__(self, db: DatabasePort, *, clock: Callable[[], datetime] | None = None) -> None:
        self._db = db
        self._clock = clock

    def upsert_security(
        self,
        *,
        symbol: str,
        exchange: str,
        isin: str,
        asset_class: str = "equity",
        reporting_currency: str = "INR",
        sector: str | None = None,
        industry: str | None = None,
        active: bool = True,
    ) -> str:
        sym = symbol.strip().upper()
        exch = exchange.strip().upper()
        norm_isin = isin.strip().upper()
        if not sym or not exch or not _valid_isin(norm_isin):
            raise ValueError("Invalid security symbol, exchange, or ISIN checksum.")
        now = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            existing = self._db.fetchall(
                "SELECT security_id FROM dsp_security_master WHERE symbol=%s AND exchange=%s",
                (sym, exch),
            )
            if existing:
                sec_id = str(existing[0]["security_id"])
                self._db.execute(
                    "UPDATE dsp_security_master SET isin=%s, asset_class=%s, sector=%s, "
                    "industry=%s, reporting_currency=%s, active=%s, updated_at=%s "
                    "WHERE security_id=%s",
                    (norm_isin, asset_class, sector, industry, reporting_currency, active, now, sec_id),
                )
                return sec_id
            sec_id = str(uuid.uuid4())
            self._db.execute(
                "INSERT INTO dsp_security_master "
                "(security_id, symbol, exchange, isin, asset_class, sector, industry, "
                "reporting_currency, active, created_at, updated_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (
                    sec_id,
                    sym,
                    exch,
                    norm_isin,
                    asset_class,
                    sector,
                    industry,
                    reporting_currency,
                    active,
                    now,
                    now,
                ),
            )
            return sec_id

    def resolve_nse_isin(self, symbol: str) -> str | None:
        sym = str(symbol or "").strip().upper()
        if not sym:
            return None
        rows = self._db.fetchall(
            "SELECT isin FROM dsp_security_master "
            "WHERE symbol=%s AND exchange='NSE' AND reporting_currency='INR' "
            "AND asset_class='equity' AND active=%s",
            (sym, True),
        )
        if len(rows) != 1:
            return None
        isin = str(rows[0]["isin"] or "").strip().upper()
        return isin if _valid_isin(isin) else None


# ---------------------------------------------------------------------------
# 2. Governed Releases, Filings, Evidence & Immediate Revocations Repository
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FilingRecordInput:
    period_start: date
    period_end: date
    fiscal_year: int
    filed_date: date
    document_sha256: str
    money_scale: int
    share_scale: int
    revenue_key: str
    source_url: str
    restated: bool = False


@dataclass(frozen=True)
class EvidenceRecordInput:
    evidence_id: str
    ticker: str
    claim: str
    status: str
    freshness: str
    source_tier: str
    source_name: str
    provider: str
    retrieved_at: str
    published_at: str
    effective_period: str
    canonical_url: str
    original_url: str
    content_hash: str
    metric_name: str
    metric_value: float | None
    units: str
    raw_excerpt: str
    publisher: str = ""
    document_id: str | None = None
    document_location: str | None = None
    rejection_reason: str | None = None
    corroborated_by: tuple[str, ...] = ()
    conflicts_with: tuple[str, ...] = ()


class GovernedReleaseRepository:
    """Durable PostgreSQL repository for V2 Releases, Filings, Evidence, and Revocations."""

    def __init__(self, db: DatabasePort, *, clock: Callable[[], datetime] | None = None) -> None:
        self._db = db
        self._clock = clock

    def create_pending_release(
        self,
        *,
        symbol: str,
        isin: str,
        exchange: str,
        currency: str,
        snapshot_sha256: str,
        accounting_basis: str,
        price: Decimal,
        quote_time: datetime,
        quote_hash: str,
        expires_at: datetime,
        filings_with_evidence: Sequence[tuple[FilingRecordInput, Sequence[EvidenceRecordInput]]],
        rationale: str = "Awaiting independent human governance review.",
    ) -> str:
        sym = symbol.strip().upper()
        norm_isin = isin.strip().upper()
        if not _valid_isin(norm_isin):
            raise ValueError("Invalid ISIN for governed release.")
        if not _valid_sha256(snapshot_sha256) or not _valid_sha256(quote_hash):
            raise ValueError("Invalid SHA-256 snapshot or quote hash.")
        if accounting_basis not in ("consolidated", "standalone"):
            raise ValueError("Accounting basis must be consolidated or standalone.")
        if not filings_with_evidence:
            raise ValueError("At least one filing with primary evidence records is required.")

        release_id = f"rel_{uuid.uuid4().hex[:20]}"
        now = _iso_utc(_utc_now(self._clock))

        with _db_transaction(self._db):
            self._db.execute(
                "INSERT INTO dsp_governed_releases ("
                "release_id, symbol, isin, exchange, currency, snapshot_sha256, accounting_basis, "
                "price_decimal, quote_time, quote_hash, expires_at, "
                "identity_verified, quote_verified, valuation_permitted, semantics_verified, "
                "governance_status, rationale, created_at, updated_at"
                ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (
                    release_id,
                    sym,
                    norm_isin,
                    exchange.strip().upper(),
                    currency.strip().upper(),
                    snapshot_sha256,
                    accounting_basis,
                    str(price),
                    _iso_utc(quote_time),
                    quote_hash,
                    _iso_utc(expires_at),
                    False,
                    False,
                    False,
                    False,
                    "pending_review",
                    rationale,
                    now,
                    now,
                ),
            )
            for filing, records in filings_with_evidence:
                if not _valid_sha256(filing.document_sha256):
                    raise ValueError("Invalid filing document_sha256.")
                filing_id = f"fil_{uuid.uuid4().hex[:20]}"
                self._db.execute(
                    "INSERT INTO dsp_governed_filings ("
                    "filing_id, release_id, period_start, period_end, fiscal_year, filed_date, "
                    "document_sha256, money_scale, share_scale, revenue_key, restated, source_url, created_at"
                    ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    (
                        filing_id,
                        release_id,
                        filing.period_start.isoformat(),
                        filing.period_end.isoformat(),
                        filing.fiscal_year,
                        filing.filed_date.isoformat(),
                        filing.document_sha256,
                        filing.money_scale,
                        filing.share_scale,
                        filing.revenue_key,
                        filing.restated,
                        filing.source_url,
                        now,
                    ),
                )
                for rec in records:
                    record_pk = f"evr_{uuid.uuid4().hex[:20]}"
                    self._db.execute(
                        "INSERT INTO dsp_governed_evidence_records ("
                        "record_pk, filing_id, evidence_id, ticker, claim, status, freshness, "
                        "source_tier, source_name, provider, publisher, retrieved_at, published_at, "
                        "effective_period, document_id, canonical_url, original_url, content_hash, "
                        "metric_name, metric_value, units, raw_excerpt, document_location, "
                        "rejection_reason, corroborated_by_json, conflicts_with_json, created_at"
                        ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                        (
                            record_pk,
                            filing_id,
                            rec.evidence_id,
                            rec.ticker.strip().upper(),
                            rec.claim,
                            rec.status,
                            rec.freshness,
                            rec.source_tier,
                            rec.source_name,
                            rec.provider,
                            rec.publisher,
                            rec.retrieved_at,
                            rec.published_at,
                            rec.effective_period,
                            rec.document_id,
                            rec.canonical_url,
                            rec.original_url,
                            rec.content_hash,
                            rec.metric_name,
                            rec.metric_value,
                            rec.units,
                            rec.raw_excerpt,
                            rec.document_location,
                            rec.rejection_reason,
                            json.dumps(list(rec.corroborated_by)),
                            json.dumps(list(rec.conflicts_with)),
                            now,
                        ),
                    )
        return release_id

    def approve_release(
        self,
        release_id: str,
        *,
        reviewer_id: str,
        reviewer_email: str,
        rationale: str,
        identity_verified: bool = True,
        quote_verified: bool = True,
        valuation_permitted: bool = True,
        semantics_verified: bool = True,
    ) -> None:
        if not reviewer_id.strip() or not reviewer_email.strip() or not rationale.strip():
            raise ValueError("Reviewer ID, email, and rationale are mandatory for approval.")
        now = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            rows = self._db.fetchall(
                "SELECT governance_status FROM dsp_governed_releases WHERE release_id=%s",
                (release_id,),
            )
            if not rows:
                raise KeyError(f"Release {release_id} not found.")
            if rows[0]["governance_status"] == "revoked":
                raise ValueError("Revoked releases cannot be re-approved; create a fresh release.")
            self._db.execute(
                "UPDATE dsp_governed_releases SET "
                "identity_verified=%s, quote_verified=%s, valuation_permitted=%s, semantics_verified=%s, "
                "governance_status='approved', reviewer_id=%s, reviewer_email=%s, rationale=%s, updated_at=%s "
                "WHERE release_id=%s",
                (
                    identity_verified,
                    quote_verified,
                    valuation_permitted,
                    semantics_verified,
                    reviewer_id.strip(),
                    reviewer_email.strip(),
                    rationale.strip(),
                    now,
                    release_id,
                ),
            )

    def reject_release(
        self,
        release_id: str,
        *,
        reviewer_id: str,
        reviewer_email: str,
        rationale: str,
    ) -> None:
        if not reviewer_id.strip() or not rationale.strip():
            raise ValueError("Reviewer ID and rationale are mandatory for rejection.")
        now = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            rows = self._db.fetchall(
                "SELECT release_id FROM dsp_governed_releases WHERE release_id=%s",
                (release_id,),
            )
            if not rows:
                raise KeyError(f"Release {release_id} not found.")
            self._db.execute(
                "UPDATE dsp_governed_releases SET "
                "identity_verified=%s, quote_verified=%s, valuation_permitted=%s, semantics_verified=%s, "
                "governance_status='rejected', reviewer_id=%s, reviewer_email=%s, rationale=%s, updated_at=%s "
                "WHERE release_id=%s",
                (False, False, False, False, reviewer_id.strip(), reviewer_email.strip(), rationale.strip(), now, release_id),
            )

    def revoke_release(
        self,
        release_id: str,
        *,
        revoked_by_id: str,
        revoked_by_email: str,
        rationale: str,
    ) -> str:
        """Immediately revoke an approved release with append-only audit trail."""
        if not revoked_by_id.strip() or not revoked_by_email.strip() or not rationale.strip():
            raise ValueError("Revoker identity and rationale are mandatory.")
        now = _iso_utc(_utc_now(self._clock))
        revocation_id = f"rev_{uuid.uuid4().hex[:20]}"
        with _db_transaction(self._db):
            rows = self._db.fetchall(
                "SELECT release_id FROM dsp_governed_releases WHERE release_id=%s",
                (release_id,),
            )
            if not rows:
                raise KeyError(f"Release {release_id} not found.")
            self._db.execute(
                "INSERT INTO dsp_governed_release_revocations "
                "(revocation_id, release_id, revoked_by_id, revoked_by_email, rationale, revoked_at) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (
                    revocation_id,
                    release_id,
                    revoked_by_id.strip(),
                    revoked_by_email.strip(),
                    rationale.strip(),
                    now,
                ),
            )
            self._db.execute(
                "UPDATE dsp_governed_releases SET "
                "valuation_permitted=%s, governance_status='revoked', rationale=%s, updated_at=%s "
                "WHERE release_id=%s",
                (False, rationale.strip(), now, release_id),
            )
        return revocation_id

    def is_revoked(self, release_id: str) -> bool:
        rows = self._db.fetchall(
            "SELECT revocation_id FROM dsp_governed_release_revocations WHERE release_id=%s",
            (release_id,),
        )
        return len(rows) > 0

    def get_active_release_bundle(
        self,
        *,
        symbol: str,
        isin: str,
        snapshot_sha256: str,
    ) -> dict[str, Any] | None:
        """Load the latest approved, non-revoked release together with ALL filings & evidence records."""
        releases = self._db.fetchall(
            "SELECT * FROM dsp_governed_releases "
            "WHERE symbol=%s AND isin=%s AND snapshot_sha256=%s "
            "AND governance_status='approved' "
            "ORDER BY updated_at DESC",
            (symbol.strip().upper(), isin.strip().upper(), snapshot_sha256),
        )
        if not releases:
            return None
        rel = releases[0]
        release_id = str(rel["release_id"])
        # Explicit revocation check on every single lookup (never stale)
        if self.is_revoked(release_id):
            return None

        filings = self._db.fetchall(
            "SELECT * FROM dsp_governed_filings WHERE release_id=%s ORDER BY period_end DESC",
            (release_id,),
        )
        if not filings:
            return None

        filing_bundles: list[dict[str, Any]] = []
        for f in filings:
            # IMPORTANT: Return ALL records for the filing including conflicts, stale, or rejected
            # records so GovernedReviewer & reconcile() never hide contradictions.
            evidence_rows = self._db.fetchall(
                "SELECT * FROM dsp_governed_evidence_records WHERE filing_id=%s ORDER BY record_pk ASC",
                (f["filing_id"],),
            )
            filing_bundles.append({"filing": f, "evidence_rows": evidence_rows})

        return {"release": rel, "filings": filing_bundles}


# ---------------------------------------------------------------------------
# 3. Transactional Multi-Worker API Quota Reservation Repository
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class QuotaReservationResult:
    reservation_id: str
    idempotency_key: str
    deduplicated: bool
    daily_used: int
    daily_limit: int
    monthly_used: int
    monthly_limit: int
    status: str


class ApiQuotaRepository:
    """Transactional multi-worker API credit ledger preventing race conditions & duplicates."""

    def __init__(
        self,
        db: DatabasePort,
        *,
        daily_limit: int = 50,
        monthly_limit: int = 500,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self._db = db
        self._daily_limit = daily_limit
        self._monthly_limit = monthly_limit
        self._clock = clock

    def reserve_credit(
        self,
        *,
        provider_id: str,
        endpoint: str,
        symbol: str,
        idempotency_key: str,
        worker_id: str,
        credits: int = 1,
    ) -> QuotaReservationResult:
        if credits <= 0 or not idempotency_key.strip() or not worker_id.strip():
            raise ValueError("Positive credits, idempotency_key, and worker_id are required.")

        now = _utc_now(self._clock)
        usage_day = now.date().isoformat()
        usage_month = usage_day[:7]
        now_iso = _iso_utc(now)

        with _db_transaction(self._db):
            # 1. Idempotency check: prevent duplicate network calls for identical request keys
            existing = self._db.fetchall(
                "SELECT reservation_id, reservation_status, provider_id, symbol "
                "FROM dsp_api_quota_reservations WHERE idempotency_key=%s",
                (idempotency_key,),
            )
            if existing:
                row = existing[0]
                if row["provider_id"] != provider_id or row["symbol"] != symbol.upper():
                    raise DuplicateRequestError(
                        f"Idempotency key {idempotency_key} already bound to another request."
                    )
                summary = self._current_usage_unlocked(provider_id, usage_day, usage_month)
                return QuotaReservationResult(
                    reservation_id=str(row["reservation_id"]),
                    idempotency_key=idempotency_key,
                    deduplicated=True,
                    daily_used=summary["daily_used"],
                    daily_limit=self._daily_limit,
                    monthly_used=summary["monthly_used"],
                    monthly_limit=self._monthly_limit,
                    status=str(row["reservation_status"]),
                )

            # 2. Atomic cap enforcement across reserved + committed rows
            summary = self._current_usage_unlocked(provider_id, usage_day, usage_month)
            if summary["daily_used"] + credits > self._daily_limit:
                raise QuotaExhaustedError(
                    f"Daily quota cap reached for {provider_id} "
                    f"({summary['daily_used']}/{self._daily_limit}); Free Plan auto-upgrade disabled."
                )
            if summary["monthly_used"] + credits > self._monthly_limit:
                raise QuotaExhaustedError(
                    f"Monthly quota cap reached for {provider_id} "
                    f"({summary['monthly_used']}/{self._monthly_limit}); Free Plan auto-upgrade disabled."
                )

            res_id = f"qres_{uuid.uuid4().hex[:20]}"
            self._db.execute(
                "INSERT INTO dsp_api_quota_reservations ("
                "reservation_id, idempotency_key, provider_id, endpoint, symbol, "
                "credits_reserved, usage_day, usage_month, reservation_status, worker_id, "
                "created_at, updated_at"
                ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'reserved',%s,%s,%s)",
                (
                    res_id,
                    idempotency_key,
                    provider_id,
                    endpoint,
                    symbol.upper(),
                    credits,
                    usage_day,
                    usage_month,
                    worker_id,
                    now_iso,
                    now_iso,
                ),
            )
            return QuotaReservationResult(
                reservation_id=res_id,
                idempotency_key=idempotency_key,
                deduplicated=False,
                daily_used=summary["daily_used"] + credits,
                daily_limit=self._daily_limit,
                monthly_used=summary["monthly_used"] + credits,
                monthly_limit=self._monthly_limit,
                status="reserved",
            )

    def commit_reservation(self, reservation_id: str, *, http_status: int) -> None:
        now_iso = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            self._db.execute(
                "UPDATE dsp_api_quota_reservations SET reservation_status='committed', "
                "http_status=%s, updated_at=%s WHERE reservation_id=%s",
                (http_status, now_iso, reservation_id),
            )

    def release_reservation(self, reservation_id: str, *, http_status: int | None = None) -> None:
        now_iso = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            self._db.execute(
                "UPDATE dsp_api_quota_reservations SET reservation_status='released', "
                "http_status=%s, updated_at=%s WHERE reservation_id=%s",
                (http_status, now_iso, reservation_id),
            )

    def _current_usage_unlocked(self, provider_id: str, usage_day: str, usage_month: str) -> dict[str, int]:
        day_rows = self._db.fetchall(
            "SELECT COALESCE(SUM(credits_reserved), 0) AS total "
            "FROM dsp_api_quota_reservations "
            "WHERE provider_id=%s AND usage_day=%s AND reservation_status IN ('reserved', 'committed')",
            (provider_id, usage_day),
        )
        month_rows = self._db.fetchall(
            "SELECT COALESCE(SUM(credits_reserved), 0) AS total "
            "FROM dsp_api_quota_reservations "
            "WHERE provider_id=%s AND usage_month=%s AND reservation_status IN ('reserved', 'committed')",
            (provider_id, usage_month),
        )
        return {
            "daily_used": int(day_rows[0]["total"] or 0),
            "monthly_used": int(month_rows[0]["total"] or 0),
        }

    def get_usage_summary(self, provider_id: str) -> dict[str, int]:
        now = _utc_now(self._clock)
        usage_day = now.date().isoformat()
        usage_month = usage_day[:7]
        summary = self._current_usage_unlocked(provider_id, usage_day, usage_month)
        return {
            "daily_used": summary["daily_used"],
            "daily_limit": self._daily_limit,
            "daily_remaining": max(0, self._daily_limit - summary["daily_used"]),
            "monthly_used": summary["monthly_used"],
            "monthly_limit": self._monthly_limit,
            "monthly_remaining": max(0, self._monthly_limit - summary["monthly_used"]),
        }


# ---------------------------------------------------------------------------
# 4. Agent Execution History & Research Report Repositories
# ---------------------------------------------------------------------------


class AgentExecutionRepository:
    """Persists real runtime agent execution traces into `dsp_agent_execution_history`."""

    def __init__(self, db: DatabasePort, *, clock: Callable[[], datetime] | None = None) -> None:
        self._db = db
        self._clock = clock

    def record_execution(
        self,
        *,
        run_id: str,
        security_id: str | None,
        agent_code: str,
        agent_id: str,
        status: str,
        provider_used: str | None = None,
        elapsed_ms: int = 0,
        llm_calls_used: int = 0,
        http_calls_used: int = 0,
        failure_reason: str | None = None,
    ) -> str:
        exec_id = f"aex_{uuid.uuid4().hex[:20]}"
        now_iso = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            self._db.execute(
                "INSERT INTO dsp_agent_execution_history ("
                "execution_id, run_id, security_id, agent_code, agent_id, status, "
                "provider_used, elapsed_ms, llm_calls_used, http_calls_used, failure_reason, executed_at"
                ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (
                    exec_id,
                    run_id,
                    security_id,
                    agent_code,
                    agent_id,
                    status,
                    provider_used,
                    elapsed_ms,
                    llm_calls_used,
                    http_calls_used,
                    failure_reason,
                    now_iso,
                ),
            )
        return exec_id

    def list_by_run(self, run_id: str) -> list[dict[str, Any]]:
        return self._db.fetchall(
            "SELECT * FROM dsp_agent_execution_history WHERE run_id=%s ORDER BY executed_at ASC",
            (run_id,),
        )


class ResearchReportRepository:
    """Persists 17-section institutional research reports into `dsp_research_reports`."""

    def __init__(self, db: DatabasePort, *, clock: Callable[[], datetime] | None = None) -> None:
        self._db = db
        self._clock = clock

    def save_report(
        self,
        *,
        analysis_id: str,
        security_id: str,
        pipeline_version: str,
        execution_layer: str,
        overall_dsp_score: float | None,
        reconciliation_status: str,
        section_matrix: dict[str, Any],
        report_payload: dict[str, Any],
    ) -> str:
        report_id = f"rpt_{uuid.uuid4().hex[:20]}"
        now_iso = _iso_utc(_utc_now(self._clock))
        with _db_transaction(self._db):
            self._db.execute(
                "INSERT INTO dsp_research_reports ("
                "report_id, analysis_id, security_id, pipeline_version, execution_layer, "
                "overall_dsp_score, reconciliation_status, section_matrix_json, report_payload_json, generated_at"
                ") VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (
                    report_id,
                    analysis_id,
                    security_id,
                    pipeline_version,
                    execution_layer,
                    overall_dsp_score,
                    reconciliation_status,
                    json.dumps(section_matrix, sort_keys=True),
                    json.dumps(report_payload, sort_keys=True),
                    now_iso,
                ),
            )
        return report_id

    def get_report(self, analysis_id: str) -> dict[str, Any] | None:
        rows = self._db.fetchall(
            "SELECT * FROM dsp_research_reports WHERE analysis_id=%s",
            (analysis_id,),
        )
        if not rows:
            return None
        row = dict(rows[0])
        if isinstance(row.get("section_matrix_json"), str):
            row["section_matrix"] = json.loads(row["section_matrix_json"])
        if isinstance(row.get("report_payload_json"), str):
            row["report_payload"] = json.loads(row["report_payload_json"])
        return row
