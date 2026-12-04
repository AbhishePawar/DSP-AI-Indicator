import unittest
from copy import deepcopy
from decimal import Decimal

from dsp_platform.research_retrieval.xbrl_financial_statements import (
    _derive_reported_free_cash_flow,
    SUPPLEMENTAL_METRICS,
)


class SupplementalFinancialTests(unittest.TestCase):

    def setUp(self):
        self.ocf = {
            "status": "candidate",
            "value": "4039000000",
            "currency": "USD",
            "unit_kind": "money",
            "period_end": "2026-03-31",
            "issuer_cik": "0001067491",
            "authorized_for_valuation": False,
        }

        self.capex = dict(
            self.ocf,
            value="306000000",
        )

    def derive(self):
        return _derive_reported_free_cash_flow(
            self.ocf, self.capex
        )

    def test_fcf(self):
        result = self.derive()

        self.assertEqual(result["status"], "candidate")
        self.assertEqual(
            Decimal(result["value"]),
            Decimal("3733000000"),
        )
        self.assertFalse(
            result["authorized_for_valuation"]
        )
        self.assertFalse(
            result["financial_evidence_verified"]
        )

    def test_missing_capex_is_not_zero(self):
        self.capex = {
            "status": "missing",
            "value": None,
        }
        self.assertIsNone(self.derive()["value"])

    def test_conflicting_capex(self):
        self.capex["status"] = "conflict"
        self.assertEqual(
            self.derive()["status"],
            "review_required",
        )

    def test_currency_mismatch(self):
        self.capex["currency"] = "INR"
        self.assertIsNone(self.derive()["value"])

    def test_period_mismatch(self):
        self.capex["period_end"] = "2025-03-31"
        self.assertIsNone(self.derive()["value"])

    def test_issuer_mismatch(self):
        self.capex["issuer_cik"] = "0001144967"
        self.assertIsNone(self.derive()["value"])

    def test_unit_mismatch(self):
        self.capex["unit_kind"] = "shares"
        self.assertIsNone(self.derive()["value"])

    def test_negative_capex(self):
        self.capex["value"] = "-306000000"
        self.assertIsNone(self.derive()["value"])

    def test_invalid_value(self):
        self.capex["value"] = "invalid"
        self.assertIsNone(self.derive()["value"])

    def test_nonfinite_value(self):
        self.capex["value"] = "NaN"
        self.assertIsNone(self.derive()["value"])

    def test_negative_fcf_is_valid(self):
        self.ocf["value"] = "100"
        self.capex["value"] = "200"

        self.assertEqual(
            Decimal(self.derive()["value"]),
            Decimal("-100"),
        )

    def test_reported_zero_capex_is_valid(self):
        self.capex["value"] = "0"

        self.assertEqual(
            Decimal(self.derive()["value"]),
            Decimal("4039000000"),
        )

    def test_authority_mismatch(self):
        self.capex["authorized_for_valuation"] = True
        self.assertIsNone(self.derive()["value"])

    def test_inputs_unchanged(self):
        previous = deepcopy(self.ocf)
        self.derive()
        self.assertEqual(previous, self.ocf)

    def test_bank_cash_not_unrestricted_cash(self):
        mapping = SUPPLEMENTAL_METRICS["HDFCBANK"]

        self.assertIn(
            "cash_including_restricted_cash",
            mapping,
        )

        self.assertNotIn(
            "cash_and_equivalents",
            mapping,
        )

    def test_no_industrial_capex_mapping_for_bank(self):
        self.assertNotIn(
            "capital_expenditure",
            SUPPLEMENTAL_METRICS["HDFCBANK"],
        )

    def test_buyback_not_capex(self):
        mapping = SUPPLEMENTAL_METRICS["INFY"]

        self.assertNotEqual(
            mapping["capital_expenditure"],
            mapping["share_buyback_payments"],
        )


if __name__ == "__main__":
    unittest.main()
