import pytest

from dsp_platform.research_retrieval.xbrl_accounting_integrity import (
    validate_statement,
)


def metric(value, currency="INR", decimals="INF"):
    return {
        "status": "candidate",
        "currency": currency,
        "unit_kind": "money",
        "value": str(value),
        "evidence": [{"decimals": decimals}],
    }


def statement(assets=100, liabilities=60, equity=40):
    return {
        "ticker": "TEST",
        "fiscal_year": 2026,
        "currency": "INR",
        "business_type": "non_financial",
        "metrics": {
            "total_assets": metric(assets),
            "total_liabilities": metric(liabilities),
            "total_equity": metric(equity),
        },
    }


def test_valid_balance_sheet():
    assert validate_statement(statement())["status"] == "pass"


def test_unbalanced_statement():
    assert validate_statement(
        statement(equity=30)
    )["status"] == "fail"


def test_negative_assets_rejected():
    assert validate_statement(
        statement(-100, 50, -150)
    )["status"] == "fail"


def test_zero_assets_rejected():
    assert validate_statement(
        statement(0, 50, -50)
    )["status"] == "fail"


def test_negative_liabilities_rejected():
    assert validate_statement(
        statement(100, -20, 120)
    )["status"] == "fail"


def test_negative_equity_permitted():
    assert validate_statement(
        statement(100, 150, -50)
    )["status"] == "pass"


def test_missing_metric():
    item = statement()
    del item["metrics"]["total_assets"]

    assert validate_statement(item)["status"] == "incomplete"


def test_conflicting_metric():
    item = statement()
    item["metrics"]["total_equity"]["status"] = "conflict"

    assert validate_statement(item)["status"] == "incomplete"


def test_currency_mismatch():
    item = statement()
    item["metrics"]["total_assets"]["currency"] = "USD"

    assert validate_statement(item)["status"] == "fail"


def test_unit_mismatch():
    item = statement()
    item["metrics"]["total_assets"]["unit_kind"] = "shares"

    assert validate_statement(item)["status"] == "fail"


@pytest.mark.parametrize("value", ["NaN", "Infinity", "-Infinity"])
def test_non_finite_values(value):
    item = statement()
    item["metrics"]["total_assets"]["value"] = value

    assert validate_statement(item)["status"] == "fail"


def test_rounding_tolerance():
    item = statement(101, 60, 40)

    for m in item["metrics"].values():
        m["evidence"] = [{"decimals": "0"}]

    assert validate_statement(item)["status"] == "pass"


def test_unknown_rounding_precision():
    item = statement()
    item["metrics"]["total_equity"]["evidence"] = []

    assert validate_statement(item)["status"] == "incomplete"


def bank_statement():
    item = statement()
    item["business_type"] = "bank"

    item["metrics"].update({
        "interest_income": metric(20),
        "interest_expense": metric(12),
        "net_interest_income": metric(8),
        "deposits": metric(50),
    })

    return item


def test_banking_equation():
    result = validate_statement(bank_statement())

    assert result["status"] == "pass"
    assert result["checks"]["net_interest_income"]["status"] == "pass"


def test_banking_equation_mismatch():
    item = bank_statement()
    item["metrics"]["net_interest_income"] = metric(10)

    assert validate_statement(item)["status"] == "fail"


def test_negative_deposits():
    item = bank_statement()
    item["metrics"]["deposits"] = metric(-50)

    assert validate_statement(item)["status"] == "fail"


def test_negative_interest_expense():
    item = bank_statement()
    item["metrics"]["interest_expense"] = metric(-12)
    item["metrics"]["net_interest_income"] = metric(32)

    assert validate_statement(item)["status"] == "fail"


def test_accounting_pass_does_not_authorize_valuation():
    result = validate_statement(statement())

    assert result["status"] == "pass"
    assert result["financial_evidence_verified"] is False
    assert result["authorized_for_valuation"] is False
