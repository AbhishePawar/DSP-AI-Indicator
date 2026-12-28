#!/usr/bin/env python3
"""Phase 13 Production Convergence Python Integration Test Suite.

Exercises the real reconstructed V2 `GovernedReviewer`, `data_engine.indianapi_reviewed`,
`FinancialStatementService`, and `MarketQuoteService` wired directly to Phase 13's:
  - `DatabaseBackedAuthority` (real SQL persistence, immediate revocation invalidation)
  - `GovernedReleaseRepository` & `SecurityIdentityRepository`
  - `ApiQuotaRepository` (multi-threaded concurrent transactional reservations & deduplication)
  - `AgentExecutionRepository` & `ResearchReportRepository`
  - `ScalableIssuerDiscoveryEngine` across all 11 target securities
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
BASELINE = ROOT / "phase13_reconstructed/baseline"
OVERLAY = ROOT / "phase13_reconstructed/v2/overlay"

# Prepare isolated overlay tree on import so V2 modules are loaded authentically
_TMP_DIR = tempfile.TemporaryDirectory(prefix="dsp_p13_conv_")
_PATCH_ROOT = Path(_TMP_DIR.name)
for _src in BASELINE.rglob("*.py"):
    _dest = _PATCH_ROOT / _src.relative_to(BASELINE)
    _dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(_src, _dest)
for _src in OVERLAY.rglob("*.py"):
    _dest = _PATCH_ROOT / _src.relative_to(OVERLAY)
    _dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(_src, _dest)

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(ROOT / "phase13_backend"))
from _export_shims import install_export_shims  # noqa: E402

install_export_shims(_PATCH_ROOT)

from contracts.domain.instrument import Instrument  # noqa: E402
from contracts.enums import AssetClass  # noqa: E402
from data_engine import indianapi_reviewed as reviewed  # noqa: E402
from data_engine.exceptions import InvalidProviderDataError  # noqa: E402
from data_engine.financial_statement.adapters import (  # noqa: E402
    build_default_statement_adapter_from_env,
)
from data_engine.financial_statement.service import (  # noqa: E402
    FinancialStatementService,
    StatementQuery,
)
from data_engine.market_quote.adapters import (  # noqa: E402
    build_default_quote_adapter_from_env,
)
from data_engine.market_quote.service import MarketQuoteService  # noqa: E402
from dsp_platform.research_retrieval import indianapi_governed as gov  # noqa: E402
from dsp_platform.research_retrieval.indianapi_primary import IndianApiSnapshot  # noqa: E402

from dsp_phase13.authority import DatabaseBackedAuthority, build_governed_reviewer  # noqa: E402
from dsp_phase13.issuer_discovery import (  # noqa: E402
    ReviewDisposition,
    ScalableIssuerDiscoveryEngine,
    TARGET_11_ISSUER_POLICIES,
)
from dsp_phase13.repositories import (  # noqa: E402
    AgentExecutionRepository,
    ApiQuotaRepository,
    DuplicateRequestError,
    EvidenceRecordInput,
    FilingRecordInput,
    GovernedReleaseRepository,
    QuotaExhaustedError,
    ResearchReportRepository,
    SecurityIdentityRepository,
    SqliteDatabasePort,
)


def _rows(**fields):
    return [{"key": k, "value": str(v)} for k, v in fields.items()]


class _OfflineIndianApiClient:
    """Offline vendor client stub producing one TCS FY25 snapshot with 0 live credits."""

    def __init__(self, symbol: str = "TCS", snapshot_sha: str = "a" * 64) -> None:
        self.symbol = symbol
        self.snapshot_sha = snapshot_sha
        self.calls = 0
        self.payload = {
            "currentPrice": {"NSE": "3920.50"},
            "financials": [
                {
                    "EndDate": "2025-03-31",
                    "FiscalYear": "2025",
                    "Type": "Annual",
                    "StatementDate": "2025-05-01",
                    "stockFinancialMap": {
                        "INC": _rows(periodLength=12, Revenue=255324, NetIncome=48553),
                        "BAL": _rows(
                            TotalAssets=152410,
                            TotalLiabilities=60438,
                            TotalEquity=91972,
                            TotalCommonSharesOutstanding=3618087518,
                        ),
                        "CAS": _rows(
                            periodLength=12,
                            CashfromOperatingActivities=48912,
                            CashfromInvestingActivities=-8210,
                            CapitalExpenditures=-3920,
                        ),
                    },
                }
            ],
        }

    def stock(self, symbol: str, *, isin: str):
        self.calls += 1
        return IndianApiSnapshot(
            symbol,
            "/stock",
            f"https://stock.indianapi.in/stock?name={symbol}",
            datetime.now(UTC).isoformat(),
            self.snapshot_sha,
            self.payload,
            True,
        )


def _make_tcs_filing_and_evidence(
    *,
    doc_sha: str = "b" * 64,
    freshness: str = "current",
    extra_conflict: bool = False,
) -> tuple[FilingRecordInput, list[EvidenceRecordInput]]:
    filing = FilingRecordInput(
        period_start=date(2024, 4, 1),
        period_end=date(2025, 3, 31),
        fiscal_year=2025,
        filed_date=date(2025, 5, 1),
        document_sha256=doc_sha,
        money_scale=10000000,  # 1 Crore = 10^7 INR
        share_scale=1,
        revenue_key="vendor_revenue",
        source_url="https://www.tcs.com/content/dam/tcs/investor-relations/fy25-annual-report.pdf",
        restated=False,
    )
    actual_values = {
        "revenue": 255324 * 10000000,
        "net_income": 48553 * 10000000,
        "total_assets": 152410 * 10000000,
        "total_liabilities": 60438 * 10000000,
        "total_equity": 91972 * 10000000,
        "operating_cash_flow": 48912 * 10000000,
        "investing_cash_flow": -8210 * 10000000,
        "capital_expenditures": 3920 * 10000000,
        "shares_outstanding": 3618087518,
    }
    records: list[EvidenceRecordInput] = []
    for k, val in actual_values.items():
        metric_name = gov.NAMES.get(k, k)
        records.append(
            EvidenceRecordInput(
                evidence_id=f"ev-tcs-{k}",
                ticker="TCS",
                claim=f"TCS FY25 audited consolidated {metric_name}",
                status="verified",
                freshness=freshness,
                source_tier="primary",
                source_name="tcs_annual_report_fy25",
                provider="issuer_ir_pdf",
                publisher="Tata Consultancy Services Limited",
                retrieved_at="2025-05-02T09:00:00+00:00",
                published_at="2025-05-01",
                effective_period="2025-03-31",
                canonical_url=filing.source_url,
                original_url=filing.source_url,
                content_hash=doc_sha,
                metric_name=metric_name,
                metric_value=float(val),
                units="shares" if k == "shares_outstanding" else "INR",
                raw_excerpt=f"Audited FY25 consolidated {metric_name} = {val}",
            )
        )
    if extra_conflict:
        records.append(
            EvidenceRecordInput(
                evidence_id="ev-tcs-revenue-conflict",
                ticker="TCS",
                claim="Conflicting revenue claim",
                status="verified",
                freshness="current",
                source_tier="primary",
                source_name="conflicting_filing",
                provider="issuer_ir_pdf",
                publisher="Tata Consultancy Services Limited",
                retrieved_at="2025-05-02T09:00:00+00:00",
                published_at="2025-05-01",
                effective_period="2025-03-31",
                canonical_url=filing.source_url,
                original_url=filing.source_url,
                content_hash=doc_sha,
                metric_name="revenue",
                metric_value=float(123456 * 10000000),
                units="INR",
                raw_excerpt="Conflicting revenue figure",
            )
        )
    return filing, records


class TestDatabaseBackedAuthorityConvergence(unittest.TestCase):
    def setUp(self) -> None:
        self.db = SqliteDatabasePort(":memory:")
        self.db.boot_schema()
        self.id_repo = SecurityIdentityRepository(self.db)
        self.rel_repo = GovernedReleaseRepository(self.db)
        self.sec_id = self.id_repo.upsert_security(
            symbol="TCS",
            exchange="NSE",
            isin="INE467B01029",
            asset_class="equity",
            reporting_currency="INR",
            sector="Information Technology",
        )
        self.client = _OfflineIndianApiClient()
        self.instrument = Instrument(
            symbol="TCS", exchange="NSE", currency="INR", asset_class=AssetClass.EQUITY
        )
        self.env = patch.dict(
            os.environ,
            {
                "DSP_INVESTMENT_DATA_PROVIDER": "indianapi",
                "DSP_ENVIRONMENT": "production",
                "DSP_INDIANAPI_API_KEY": "offline-test-only",
                "DSP_INDIANAPI_ENABLED": "true",
                "DSP_INDIANAPI_ACCESS_AUTHORIZED": "true",
            },
            clear=True,
        )
        self.env.start()
        self.addCleanup(self.env.stop)
        self.pair_patch = patch.object(reviewed, "_pair", None)
        self.pair_patch.start()
        self.addCleanup(self.pair_patch.stop)
        self.addCleanup(self.db.close)

    def _seed_release(self, *, expires_delta_sec: int = 300, extra_conflict: bool = False, freshness: str = "current") -> str:
        now = datetime.now(UTC)
        filing, records = _make_tcs_filing_and_evidence(
            freshness=freshness, extra_conflict=extra_conflict
        )
        return self.rel_repo.create_pending_release(
            symbol="TCS",
            isin="INE467B01029",
            exchange="NSE",
            currency="INR",
            snapshot_sha256="a" * 64,
            accounting_basis="consolidated",
            price=Decimal("3920.50"),
            quote_time=now,
            quote_hash="c" * 64,
            expires_at=now + timedelta(seconds=expires_delta_sec),
            filings_with_evidence=[(filing, records)],
        )

    def test_full_governed_lifecycle_approval_and_immediate_revocation(self) -> None:
        release_id = self._seed_release()
        reviewer = build_governed_reviewer(self.db)
        reviewed.install_reviewed_provider(reviewer)
        reviewed._pair.client = self.client

        fs_svc = FinancialStatementService(build_default_statement_adapter_from_env())
        quote_svc = MarketQuoteService(build_default_quote_adapter_from_env())
        query = StatementQuery(self.instrument)

        # 1. Pending release must be rejected before human approval
        with self.assertRaises(InvalidProviderDataError):
            fs_svc.get_statements(query)

        # 2. Approve release via durable repository
        self.rel_repo.approve_release(
            release_id,
            reviewer_id="admin-01",
            reviewer_email="governance@dspaiindicator.com",
            rationale="Verified against TCS FY25 audited consolidated annual report.",
        )

        # 3. Both FinancialStatementService & MarketQuoteService succeed in 1 vendor fetch
        fs = fs_svc.get_statements(query)
        quote = quote_svc.get_quote(self.instrument)
        self.assertEqual(self.client.calls, 1)
        self.assertEqual(fs.identity.isin, "INE467B01029")
        self.assertEqual(fs.periods[0].revenue.value, Decimal(2553240000000))
        self.assertEqual(fs.periods[0].capital_expenditures.value, Decimal(39200000000))
        self.assertEqual(quote.current_price.value, Decimal("3920.50"))
        self.assertEqual(
            fs.provenance.metadata["snapshot"], quote.provenance.metadata["snapshot"]
        )

        # 4. Immediate revocation invalidates BOTH statement & quote reuse right away!
        rev_id = self.rel_repo.revoke_release(
            release_id,
            revoked_by_id="admin-02",
            revoked_by_email="risk@dspaiindicator.com",
            rationale="Restatement notice received; halting valuation immediately.",
        )
        self.assertTrue(rev_id.startswith("rev_"))
        self.assertTrue(self.rel_repo.is_revoked(release_id))

        with self.assertRaises(InvalidProviderDataError):
            fs_svc.get_statements(query)
        with self.assertRaises(InvalidProviderDataError):
            quote_svc.get_quote(self.instrument)

        # Cannot re-approve a revoked release
        with self.assertRaises(ValueError):
            self.rel_repo.approve_release(
                release_id,
                reviewer_id="admin-01",
                reviewer_email="governance@dspaiindicator.com",
                rationale="Re-approve attempt",
            )

    def test_conflicting_evidence_never_hidden_and_rejected_by_governed_reviewer(self) -> None:
        release_id = self._seed_release(extra_conflict=True)
        self.rel_repo.approve_release(
            release_id,
            reviewer_id="admin-01",
            reviewer_email="governance@dspaiindicator.com",
            rationale="Testing conflict rejection",
        )
        pair = reviewed.Pair(self.client, build_governed_reviewer(self.db))
        with self.assertRaises(InvalidProviderDataError):
            pair.read(self.instrument)

    def test_expired_and_stale_evidence_rejected(self) -> None:
        # Expired release
        exp_id = self._seed_release(expires_delta_sec=-10)
        self.rel_repo.approve_release(
            exp_id,
            reviewer_id="admin-01",
            reviewer_email="governance@dspaiindicator.com",
            rationale="Expired fixture",
        )
        pair = reviewed.Pair(self.client, build_governed_reviewer(self.db))
        with self.assertRaises(InvalidProviderDataError):
            pair.read(self.instrument)

        # Stale evidence record
        stale_id = self._seed_release(expires_delta_sec=300, freshness="stale")
        self.rel_repo.approve_release(
            stale_id,
            reviewer_id="admin-01",
            reviewer_email="governance@dspaiindicator.com",
            rationale="Stale fixture",
        )
        with self.assertRaises(InvalidProviderDataError):
            pair.read(self.instrument)

    def test_database_outage_fails_closed_and_recovers_cleanly(self) -> None:
        release_id = self._seed_release()
        self.rel_repo.approve_release(
            release_id,
            reviewer_id="admin-01",
            reviewer_email="governance@dspaiindicator.com",
            rationale="Valid release",
        )
        authority = DatabaseBackedAuthority(self.db)
        pair = reviewed.Pair(self.client, gov.GovernedReviewer(authority))

        # Succeeds while DB healthy
        self.assertTrue(authority.ready())
        pair.read(self.instrument)

        # Inject DB outage -> fails closed immediately
        self.db.fault_inject_error = RuntimeError("Simulated PostgreSQL connection reset")
        self.assertFalse(authority.ready())
        self.assertIsNone(authority.lookup("TCS", "INE467B01029", "a" * 64))
        with self.assertRaises(InvalidProviderDataError):
            pair.read(self.instrument)

        # Recover DB -> resumes cleanly
        self.db.fault_inject_error = None
        self.assertTrue(authority.ready())
        _, rows, _, _ = pair.read(self.instrument)
        self.assertEqual(len(rows), 1)


class TestTransactionalQuotaAndRepositories(unittest.TestCase):
    def setUp(self) -> None:
        self.db = SqliteDatabasePort(":memory:")
        self.db.boot_schema()
        self.addCleanup(self.db.close)

    def test_concurrent_multi_worker_quota_enforces_exact_cap(self) -> None:
        quota_repo = ApiQuotaRepository(self.db, daily_limit=5, monthly_limit=500)

        def worker(idx: int) -> str:
            try:
                res = quota_repo.reserve_credit(
                    provider_id="indianapi",
                    endpoint="/stock",
                    symbol="TCS",
                    idempotency_key=f"req-worker-{idx}",
                    worker_id=f"worker-{idx % 4}",
                )
                quota_repo.commit_reservation(res.reservation_id, http_status=200)
                return "RESERVED"
            except QuotaExhaustedError:
                return "EXHAUSTED"

        with ThreadPoolExecutor(max_workers=8) as pool:
            outcomes = list(pool.map(worker, range(12)))

        self.assertEqual(outcomes.count("RESERVED"), 5)
        self.assertEqual(outcomes.count("EXHAUSTED"), 7)
        summary = quota_repo.get_usage_summary("indianapi")
        self.assertEqual(summary["daily_used"], 5)
        self.assertEqual(summary["daily_remaining"], 0)

    def test_idempotency_prevents_duplicate_spend_and_release_restores_credit(self) -> None:
        quota_repo = ApiQuotaRepository(self.db, daily_limit=3, monthly_limit=500)
        r1 = quota_repo.reserve_credit(
            provider_id="indianapi",
            endpoint="/stock",
            symbol="TCS",
            idempotency_key="tcs-2026-12-28-batch1",
            worker_id="worker-a",
        )
        self.assertFalse(r1.deduplicated)
        self.assertEqual(r1.daily_used, 1)

        # Duplicate request with same key returns deduplicated=True and spends 0 additional credits
        r2 = quota_repo.reserve_credit(
            provider_id="indianapi",
            endpoint="/stock",
            symbol="TCS",
            idempotency_key="tcs-2026-12-28-batch1",
            worker_id="worker-b",
        )
        self.assertTrue(r2.deduplicated)
        self.assertEqual(r2.reservation_id, r1.reservation_id)
        self.assertEqual(r2.daily_used, 1)

        # Reusing same idempotency key for another symbol raises DuplicateRequestError
        with self.assertRaises(DuplicateRequestError):
            quota_repo.reserve_credit(
                provider_id="indianapi",
                endpoint="/stock",
                symbol="INFY",
                idempotency_key="tcs-2026-12-28-batch1",
                worker_id="worker-c",
            )

        # Releasing failed call restores daily remaining credit
        quota_repo.release_reservation(r1.reservation_id, http_status=503)
        self.assertEqual(quota_repo.get_usage_summary("indianapi")["daily_used"], 0)

    def test_agent_execution_and_report_repositories(self) -> None:
        agent_repo = AgentExecutionRepository(self.db)
        report_repo = ResearchReportRepository(self.db)

        agent_repo.record_execution(
            run_id="run-p13-001",
            security_id="sec-tcs",
            agent_code="A03",
            agent_id="financial_data_collector",
            status="succeeded",
            provider_used="indianapi_reviewed",
            elapsed_ms=42,
            http_calls_used=1,
        )
        runs = agent_repo.list_by_run("run-p13-001")
        self.assertEqual(len(runs), 1)
        self.assertEqual(runs[0]["agent_code"], "A03")

        report_repo.save_report(
            analysis_id="anl-p13-001",
            security_id="sec-tcs",
            pipeline_version="2.3.0-verified-evidence",
            execution_layer="python_fastapi",
            overall_dsp_score=84.5,
            reconciliation_status="VERIFIED",
            section_matrix={"total_sections": 17, "verified_sections": 17},
            report_payload={"symbol": "TCS", "status": "REPORT_COMPLETE"},
        )
        loaded = report_repo.get_report("anl-p13-001")
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["section_matrix"]["verified_sections"], 17)


class TestScalableIssuerDiscoveryAll11Securities(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = ScalableIssuerDiscoveryEngine()

    def test_all_11_target_securities_have_registered_policies(self) -> None:
        expected_symbols = {
            "TCS",
            "INFY",
            "HDFCBANK",
            "BAJFINANCE",
            "ASIANPAINT",
            "VBL",
            "KPIGREEN",
            "PGINVIT",
            "MINDSPACE",
            "120716",
            "AAPL",
        }
        registered = {p.symbol for p in TARGET_11_ISSUER_POLICIES}
        self.assertEqual(registered, expected_symbols)

        for p in TARGET_11_ISSUER_POLICIES:
            plan = self.engine.build_discovery_plan(symbol=p.symbol, exchange=p.exchange)
            self.assertTrue(plan["policy_registered"])
            self.assertFalse(plan["direct_exchange_scraping_allowed"])
            if p.symbol == "VBL":
                self.assertTrue(plan["requires_other_fiscal_year_flag"])
            if p.symbol in ("HDFCBANK", "BAJFINANCE", "PGINVIT", "MINDSPACE", "120716", "AAPL"):
                self.assertFalse(plan["v2_valuation_adapter_eligible"])
            if p.symbol in ("TCS", "INFY", "ASIANPAINT", "KPIGREEN"):
                self.assertTrue(plan["v2_valuation_adapter_eligible"])

    def test_nse_bse_scraping_and_ssrf_strictly_blocked(self) -> None:
        blocked_urls = [
            "https://www.nseindia.com/api/quote-equity?symbol=TCS",
            "https://www.bseindia.com/xml-data/corpfiling/AttachLive/tcs.pdf",
            "http://www.tcs.com/investor-relations/report.pdf",
            "https://127.0.0.1/investor-relations/report.pdf",
            "https://169.254.169.254/latest/meta-data/",
            "https://user:pass@www.tcs.com/investor-relations/report.pdf",
            "https://unapproved-blog.example/tcs.pdf",
        ]
        for url in blocked_urls:
            ev = self.engine.evaluate_candidate(
                symbol="TCS",
                exchange="NSE",
                isin="INE467B01029",
                url=url,
                identity_confirmed=True,
            )
            self.assertEqual(ev.disposition, ReviewDisposition.BLOCKED_POLICY, msg=url)
            self.assertFalse(ev.url_allowed)
            self.assertFalse(ev.authorized_for_valuation)

    def test_manual_review_mandatory_on_uncertainty_conflict_basis_ocr_or_permission(self) -> None:
        official_tcs_url = "https://www.tcs.com/content/dam/tcs/investor-relations/fy25-annual-report.pdf"
        # Clean candidate still requires human approval (never auto-grants valuation!)
        clean = self.engine.evaluate_candidate(
            symbol="TCS",
            exchange="NSE",
            isin="INE467B01029",
            url=official_tcs_url,
            identity_confirmed=True,
        )
        self.assertEqual(clean.disposition, ReviewDisposition.ELIGIBLE_FOR_HUMAN_APPROVAL)
        self.assertFalse(clean.financial_metrics_verified)
        self.assertFalse(clean.authorized_for_valuation)

        # Each risk flag forces MANUAL_REVIEW_REQUIRED
        for flag in (
            {"identity_confirmed": False},
            {"identity_confirmed": True, "has_metric_conflict": True},
            {"identity_confirmed": True, "accounting_basis_ambiguous": True},
            {"identity_confirmed": True, "ocr_uncertain": True},
            {"identity_confirmed": True, "permission_resolved": False},
        ):
            ev = self.engine.evaluate_candidate(
                symbol="TCS",
                exchange="NSE",
                isin="INE467B01029",
                url=official_tcs_url,
                **flag,
            )
            self.assertEqual(ev.disposition, ReviewDisposition.MANUAL_REVIEW_REQUIRED, msg=str(flag))
            self.assertFalse(ev.authorized_for_valuation)


if __name__ == "__main__":
    unittest.main(verbosity=2)
