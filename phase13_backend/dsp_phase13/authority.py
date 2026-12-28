"""Production-converged Database-Backed Trusted Financial Authority.

Implements the EXACT `dsp_platform.research_retrieval.indianapi_governed.Authority`
Protocol required by VPS-tested V2 `GovernedReviewer` and
`data_engine.indianapi_reviewed.install_reviewed_provider`.

Security & Governance Guarantees:
  - Server-owned only; never trusts client payloads, AI outputs, or simulated flags.
  - Checks DB connectivity on `ready()` and fails closed on DB outage.
  - Checks `dsp_governed_release_revocations` on EVERY `lookup()` so revocations
    invalidate authorization immediately with zero stale cache reuse.
  - Returns ALL stored evidence records (including conflicting/stale/rejected ones)
    so `GovernedReviewer` & `reconcile()` reject any contradiction honestly.
  - Never fabricates approvals or bypasses primary evidence checks.
"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
import json
from typing import Callable

from contracts.enums import AssetClass
from dsp_platform.research_retrieval.ai_research_orchestrator import ResearchRequest
from dsp_platform.research_retrieval.financial_reconciliation import ContextualEvidence
from dsp_platform.research_retrieval.indianapi_governed import (
    Filing,
    GovernedReviewer,
    Release,
)
from dsp_platform.research_retrieval.models import (
    EvidenceFreshness,
    EvidenceStatus,
    ProvenanceRecord,
    ResearchEvidenceRecord,
    SourceTier,
)

from .repositories import (
    DatabasePort,
    GovernedReleaseRepository,
    SecurityIdentityRepository,
    _parse_iso_date,
    _parse_iso_dt,
    _utc_now,
    _valid_isin,
    _valid_sha256,
)


def _to_bool(value: object) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value == 1
    return False


class DatabaseBackedAuthority:
    """Real PostgreSQL-backed implementation of V2 `Authority` Protocol."""

    def __init__(
        self,
        database: DatabasePort,
        *,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self._db = database
        self._clock = clock
        self._identity_repo = SecurityIdentityRepository(database, clock=clock)
        self._release_repo = GovernedReleaseRepository(database, clock=clock)
        self._disabled = False

    def disable(self) -> None:
        """Immediately halt authority issuance (e.g., emergency operator kill-switch)."""
        self._disabled = True

    def enable(self) -> None:
        self._disabled = False

    def ready(self) -> bool:
        """Verify authority is enabled and database is reachable; fail closed otherwise."""
        if self._disabled:
            return False
        try:
            rows = self._db.fetchall("SELECT 1 AS ok", ())
            return bool(rows) and int(rows[0].get("ok", 0)) == 1
        except Exception:
            return False

    def resolve_nse_isin(self, symbol: str) -> str:
        """Resolve verified NSE INR equity ISIN from `dsp_security_master`."""
        if not self.ready():
            raise ValueError("Authority database unavailable.")
        isin = self._identity_repo.resolve_nse_isin(symbol)
        if not isin:
            raise ValueError(f"Unverified NSE equity identity for symbol: {symbol}")
        return isin

    def lookup(self, symbol: str, isin: str, digest: str) -> Release | None:
        """Look up an independently approved, non-revoked, non-expired V2 Release."""
        if not self.ready():
            return None
        sym = str(symbol or "").strip().upper()
        norm_isin = str(isin or "").strip().upper()
        if not sym or not _valid_isin(norm_isin) or not _valid_sha256(digest):
            return None

        try:
            # Verify canonical NSE ISIN matches server security master
            resolved_isin = self._identity_repo.resolve_nse_isin(sym)
            if resolved_isin != norm_isin:
                return None

            bundle = self._release_repo.get_active_release_bundle(
                symbol=sym,
                isin=norm_isin,
                snapshot_sha256=digest,
            )
            if bundle is None:
                return None

            rel = bundle["release"]
            now = _utc_now(self._clock)
            expires = _parse_iso_dt(rel["expires_at"])
            if expires <= now:
                return None

            basis = str(rel["accounting_basis"])
            filings: list[Filing] = []

            for fb in bundle["filings"]:
                f_row = fb["filing"]
                p_start = _parse_iso_date(f_row["period_start"])
                p_end = _parse_iso_date(f_row["period_end"])
                filed = _parse_iso_date(f_row["filed_date"])

                req = ResearchRequest(
                    sym,
                    str(rel["exchange"]),
                    str(rel["currency"]),
                    AssetClass.EQUITY,
                    p_end,
                    norm_isin,
                )

                contextual_items: list[ContextualEvidence] = []
                for ev in fb["evidence_rows"]:
                    prov = ProvenanceRecord(
                        source=str(ev["source_name"]),
                        source_tier=SourceTier(str(ev["source_tier"])),
                        provider=str(ev["provider"]),
                        retrieved_at=str(ev["retrieved_at"]),
                        canonical_url=str(ev["canonical_url"]),
                        original_url=str(ev["original_url"]),
                        publisher=str(ev.get("publisher") or ""),
                        published_at=str(ev["published_at"]),
                        effective_period=str(ev["effective_period"]),
                        document_id=ev.get("document_id"),
                        content_hash=str(ev["content_hash"]),
                    )
                    corroborated = tuple(json.loads(ev.get("corroborated_by_json") or "[]"))
                    conflicts = tuple(json.loads(ev.get("conflicts_with_json") or "[]"))
                    record = ResearchEvidenceRecord(
                        evidence_id=str(ev["evidence_id"]),
                        ticker=str(ev["ticker"]),
                        claim=str(ev["claim"]),
                        status=EvidenceStatus(str(ev["status"])),
                        provenance=prov,
                        freshness=EvidenceFreshness(str(ev["freshness"])),
                        metric_name=str(ev["metric_name"]),
                        metric_value=(
                            float(ev["metric_value"])
                            if ev["metric_value"] is not None
                            else None
                        ),
                        units=str(ev["units"]),
                        raw_excerpt=str(ev["raw_excerpt"]),
                        document_location=ev.get("document_location"),
                        rejection_reason=ev.get("rejection_reason"),
                        corroborated_by=corroborated,
                        conflicts_with=conflicts,
                    )
                    contextual_items.append(
                        ContextualEvidence(
                            request=req,
                            period_start=p_start,
                            accounting_basis=basis,
                            record=record,
                        )
                    )

                filings.append(
                    Filing(
                        start=p_start,
                        end=p_end,
                        fiscal_year=int(f_row["fiscal_year"]),
                        filed=filed,
                        digest=str(f_row["document_sha256"]),
                        money_scale=int(f_row["money_scale"]),
                        share_scale=int(f_row["share_scale"]),
                        revenue_key=str(f_row["revenue_key"]),
                        evidence=tuple(contextual_items),
                        restated=_to_bool(f_row["restated"]),
                    )
                )

            return Release(
                symbol=sym,
                isin=norm_isin,
                exchange=str(rel["exchange"]),
                currency=str(rel["currency"]),
                snapshot=str(rel["snapshot_sha256"]),
                basis=basis,
                filings=tuple(filings),
                price=Decimal(str(rel["price_decimal"])),
                quote_time=_parse_iso_dt(rel["quote_time"]),
                quote_hash=str(rel["quote_hash"]),
                expires=expires,
                identity_verified=_to_bool(rel["identity_verified"]),
                quote_verified=_to_bool(rel["quote_verified"]),
                valuation_permitted=_to_bool(rel["valuation_permitted"]),
                semantics_verified=_to_bool(rel["semantics_verified"]),
            )
        except Exception:
            # Fail closed on any DB outage, schema mismatch, or decoding corruption.
            return None


def build_governed_reviewer(
    database: DatabasePort,
    *,
    clock: Callable[[], datetime] | None = None,
) -> GovernedReviewer:
    """Server bootstrap helper constructing the V2 GovernedReviewer over PostgreSQL."""
    return GovernedReviewer(DatabaseBackedAuthority(database, clock=clock))
