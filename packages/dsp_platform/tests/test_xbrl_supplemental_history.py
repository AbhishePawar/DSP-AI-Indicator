from copy import deepcopy

import pytest
from dsp_platform import xbrl_research_service as module


def make_statement(ticker, year):
    issuer = module.ISSUERS[ticker]
    def fact(name, value="100", status="candidate"):
        return dict(status=status, value=value, currency=issuer["currency"],
                    unit_kind="money", period_end=f"{year}-03-31",
                    issuer_cik=issuer["cik"], authorized_for_valuation=False,
                    financial_evidence_verified=False, concept=name,
                    namespace="test", evidence=[{}])
    metrics = {name: fact(name) for name in module.SUPPLEMENTAL_METRICS[ticker]}
    if ticker == "INFY":
        metrics["reported_free_cash_flow"] = fact("FCF", "-50")
    core = dict(cash_and_equivalents=fact("Cash"), outstanding_shares=fact("Shares"))
    core["outstanding_shares"].update(currency=None, unit_kind="shares")
    if ticker == "HDFCBANK":
        core["cash_and_equivalents"].update(status="missing", value=None)
    return dict(period_end=f"{year}-03-31", supplemental_metrics=metrics, metrics=core)


def history(monkeypatch, ticker="INFY", transform=None):
    def extract(source, *, ticker, fiscal_year):
        item = make_statement(ticker, fiscal_year)
        if transform: transform(item)
        return item
    monkeypatch.setattr(module, "extract_annual_statements", extract)
    return module._supplemental_history({}, ticker=ticker, fiscal_year=2026)


def test_industrial_labels_and_provenance(monkeypatch):
    result = history(monkeypatch)
    assert result["source_hash"] == module.ISSUERS["INFY"]["source_hash"]
    assert [p["fiscal_year"] for p in result["periods"]] == [2025, 2026]
    metrics = result["periods"][-1]["metrics"]
    assert metrics["lease_liabilities"]["value"] == "100"
    assert metrics["calculated_free_cash_flow"]["value"] == "-50"
    assert metrics["calculated_free_cash_flow"]["methodology"] == "computed_ocf_minus_abs_capex"
    assert "reported_free_cash_flow" not in metrics
    assert "share_buyback_payments" not in metrics
    assert "share_acquisition_or_redemption_payments" in metrics
    assert result["authorized_for_valuation"] is False


def test_bank_cash_scope_and_no_industrial_fcf(monkeypatch):
    period = history(monkeypatch, "HDFCBANK")["periods"][-1]
    assert period["core_reference_metrics"]["cash_and_equivalents"]["value"] is None
    assert period["metrics"]["cash_including_restricted_cash"]["value"] == "100"
    assert "calculated_free_cash_flow" not in period["metrics"]
    assert "gross_npa_ratio" not in period["metrics"]


@pytest.mark.parametrize("status", ["missing", "conflict", "review_required"])
def test_unavailable_never_relabelled_zero(monkeypatch, status):
    def transform(s):
        s["supplemental_metrics"]["lease_liabilities"]["status"] = status
    item = history(monkeypatch, transform=transform)["periods"][-1]["metrics"]["lease_liabilities"]
    assert item["status"] == status and item["value"] is None


@pytest.mark.parametrize("key,value", [
    ("currency", "INR"), ("period_end", "2024-03-31"),
    ("issuer_cik", "0000000001"), ("unit_kind", "shares"),
    ("value", "NaN"), ("value", "Infinity"), ("value", "-1"),
    ("authorized_for_valuation", True), ("financial_evidence_verified", True),
    ("status", "verified"),
])
def test_bad_evidence_fails_closed(monkeypatch, key, value):
    def transform(s):
        s["supplemental_metrics"]["lease_liabilities"][key] = value
    with pytest.raises(module.PublicXbrlResearchError):
        history(monkeypatch, transform=transform)


def test_preserves_source_and_exact_decimal(monkeypatch):
    statements = {year: make_statement("INFY", year) for year in (2025, 2026)}
    for s in statements.values():
        s["supplemental_metrics"]["lease_liabilities"]["value"] = "123456789012345678.123"
    before = deepcopy(statements)
    monkeypatch.setattr(module, "extract_annual_statements", lambda source, *, ticker, fiscal_year: statements[fiscal_year])
    result = module._supplemental_history({}, ticker="INFY", fiscal_year=2026)
    assert result["periods"][-1]["metrics"]["lease_liabilities"]["value"] == "123456789012345678.123"
    assert statements == before
