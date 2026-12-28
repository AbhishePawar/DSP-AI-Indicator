"""Executable offline verification suite for the DSP AI Indicator VPS Python patch."""

from __future__ import annotations

import hashlib
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "python_patches"))

from dsp_governed_evidence import (  # noqa: E402
    Authority,
    Filing,
    GovernedEvidenceService,
    GovernedReviewer,
    reconcile_financial_metrics,
    resolve_india_api_config,
    validate_approved_document_url,
    verify_filing_integrity,
)


SECURITIES = [
    ("TCS", "Tata Consultancy Services Limited", "https://www.tcs.com/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("INFY", "Infosys Limited", "https://www.infosys.com/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("HDFCBANK", "HDFC Bank Limited", "https://www.hdfcbank.com/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("BAJFINANCE", "Bajaj Finance Limited", "https://www.bajajfinserv.in/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("ASIANPAINT", "Asian Paints Limited", "https://www.asianpaints.com/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("VBL", "Varun Beverages Limited", "https://www.varunbeverages.com/investors/cy25.pdf", "annual", 12, "consolidated", "INR"),
    ("KPIGREEN", "KPI Green Energy Limited", "https://www.kpigreenenergy.com/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("PGINVIT", "POWERGRID Infrastructure Investment Trust", "https://www.pginvit.in/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("MINDSPACE", "Mindspace Business Parks REIT", "https://www.mindspacereit.com/investors/fy26.pdf", "annual", 12, "consolidated", "INR"),
    ("120716", "UTI Nifty 50 Index Fund Direct Growth", "https://www.amfiindia.com/spages/NAVAll.txt", "quarterly", 3, "standalone", "INR"),
    ("AAPL", "Apple Inc.", "https://www.sec.gov/Archives/edgar/data/320193/aapl-10k.htm", "annual", 12, "consolidated", "USD"),
]


class TestDspVpsVerification(unittest.TestCase):
    def test_unified_indiaapi_env_resolution(self) -> None:
        cfg = resolve_india_api_config(
            {
                "DSP_INDIANAPI_API_KEY": "synthetic-key",
                "DSP_INDIANAPI_HOST": "stock.indianapi.in",
                "DSP_INDIANAPI_ENABLED": "true",
                "DSP_INDIANAPI_ACCESS_AUTHORIZED": "true",
            }
        )
        self.assertTrue(cfg.configured)
        self.assertTrue(cfg.enabled)
        self.assertTrue(cfg.access_authorized)
        self.assertEqual(cfg.base_url, "https://stock.indianapi.in")
        self.assertFalse(cfg.auto_upgrade_allowed)

    def test_blocks_direct_nse_bse_and_private_ips(self) -> None:
        for bad_url in (
            "https://www.nseindia.com/api/quote-equity?symbol=TCS",
            "https://www.bseindia.com/xml-data/corpfiling/tcs.pdf",
            "https://169.254.169.254/latest/meta-data",
            "http://www.tcs.com/fy26.pdf",
        ):
            ok, reason = validate_approved_document_url(bad_url)
            self.assertFalse(ok)
            self.assertIsNotNone(reason)

    def test_eleven_target_securities_governed_lifecycle(self) -> None:
        svc = GovernedEvidenceService()
        reviewer = GovernedReviewer(
            reviewer_id="adm_01",
            reviewer_email="admin@dspaiindicator.com",
            role="platform_admin",
            verified_at="2026-12-28T00:00:00Z",
        )
        for sym, name, url, ptype, months, basis, cur in SECURITIES:
            sha = hashlib.sha256(f"fixture:{sym}".encode()).hexdigest()
            filing = Filing(
                filing_id=f"fil_{sym.lower()}",
                symbol=sym,
                company_name=name,
                isin=None,
                document_url=url,
                financial_period="FY2026",
                period_type=ptype,
                reporting_duration_months=months,
                reporting_currency=cur,
                unit_scale="USD_MILLIONS" if cur == "USD" else "INR_CRORES",
                accounting_basis="us_gaap" if cur == "USD" else "ind_as",
                consolidation_basis=basis,
                sha256_checksum=sha,
            )
            authority = Authority(
                authority_id=f"auth_{sym.lower()}",
                authority_level="unverified_automated",
                source_category="sec_edgar" if cur == "USD" else "company_ir",
                source_organization=name,
                simulated=False,
            )
            ok, rejections = verify_filing_integrity(filing, sym, authority)
            self.assertTrue(ok, f"{sym} verification failed: {rejections}")

            rel = svc.enqueue(filing, authority)
            self.assertEqual(rel.status, "pending_review")
            self.assertFalse(rel.permissions["valuation"])

            approved = svc.approve(rel.release_id, reviewer, f"Verified audited {sym} filing.")
            self.assertEqual(approved.status, "approved")
            self.assertTrue(approved.permissions["valuation"])

            revoked = svc.revoke(rel.release_id, reviewer, "Testing revocation rollback.")
            self.assertEqual(revoked.status, "revoked")
            self.assertFalse(revoked.permissions["valuation"])

    def test_reconciliation_blocks_valuation_on_conflict_and_preserves_distinctions(self) -> None:
        report = reconcile_financial_metrics(
            symbol="TCS",
            india_api_metrics={
                "revenue": 290000.0,
                "net_profit": 48553.0,
                "profit_attributable_to_owners": 48400.0,
                "shareholder_equity": 95100.0,
                "operating_cash_flow": 51200.0,
                "cash_and_equivalents": 14500.0,
                "liquid_investments": 31000.0,
            },
            independent_metrics={
                "revenue": 255324.0,
                "net_profit": 48553.0,
                "profit_attributable_to_owners": 48400.0,
                "shareholder_equity": 95100.0,
                "operating_cash_flow": 51200.0,
                "cash_and_equivalents": 14500.0,
                "liquid_investments": 31000.0,
            },
            independent_approved=True,
        )
        self.assertEqual(report["overall_status"], "CONFLICTING")
        self.assertEqual(len(report["material_conflicts"]), 1)
        self.assertFalse(report["permissions"]["valuation"])
        self.assertTrue(report["permissions"]["internal_research"])


if __name__ == "__main__":
    unittest.main()
