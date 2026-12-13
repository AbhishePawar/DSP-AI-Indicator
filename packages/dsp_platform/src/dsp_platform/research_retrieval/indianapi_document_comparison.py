"""Compare annual vendor facts to retained document candidates, without promotion.

Matching numbers are not proof of accounting basis or source entitlement.
Only exact annual context is compared. No multiplier is applied to unrelated
metrics, share counts, percentages or other reporting periods.
"""
from datetime import date
from decimal import Decimal, InvalidOperation
import re

ANCHORS = {
    "total_assets": "vendor_total_assets",
    "profit_before_tax": "vendor_profit_before_tax",
    "operating_cash_flow": "vendor_operating_cash_flow",
    "investing_cash_flow": "vendor_investing_cash_flow",
    "financing_cash_flow": "vendor_financing_cash_flow",
}
SCALES = (Decimal(1), Decimal(1000), Decimal(100000), Decimal(1000000), Decimal(10000000), Decimal(1000000000))

def _decimal(value):
    if isinstance(value, bool) or not isinstance(value, (str, int, Decimal)):
        raise ValueError("invalid numeric candidate")
    try:
        result = Decimal(value)
    except InvalidOperation:
        raise ValueError("invalid numeric candidate") from None
    if not result.is_finite() or abs(result) > Decimal("1e30"):
        raise ValueError("invalid numeric candidate")
    return result

def compare_annual_snapshot(snapshot, references, *, symbol, isin, period_end, accounting_basis="consolidated"):
    if (type(period_end) is not date or accounting_basis not in {"consolidated", "standalone"}
            or not isinstance(snapshot, dict) or snapshot.get("symbol") != symbol
            or snapshot.get("provider_identity_matched") is not True
            or snapshot.get("financial_metrics_verified") is not False
            or snapshot.get("authorized_for_valuation") is not False
            or snapshot.get("authorized_for_customer_display") is not False
            or not re.fullmatch(r"[a-f0-9]{64}", str(snapshot.get("response_sha256", "")))
            or not isinstance(references, (tuple, list)) or len(references) > 4096):
        raise ValueError("invalid comparison context")
    periods = snapshot.get("periods")
    if not isinstance(periods, (tuple, list)) or len(periods) > 128:
        raise ValueError("invalid snapshot periods")
    eligible = [p for p in periods if isinstance(p, dict)
                and p.get("period_end") == period_end.isoformat()
                and p.get("provider_period_type") == "Annual"]
    if len(eligible) != 1:
        return {"status": "annual_period_unavailable", "comparisons": [],
                "financial_metrics_verified": False, "authorized_for_valuation": False}
    period = eligible[0]
    mapped = period.get("mapped_candidates", {})
    lengths = period.get("duration_months_by_statement", {})
    if not isinstance(mapped, dict) or not isinstance(lengths, dict):
        raise ValueError("invalid annual statement context")
    by_metric = {}
    for ref in references:
        if not isinstance(ref, dict):
            raise ValueError("invalid document observation")
        metric = ref.get("metric")
        if (metric not in ANCHORS or ref.get("symbol") != symbol or ref.get("isin") != isin
                or ref.get("exchange") != "NSE" or ref.get("accounting_basis") != accounting_basis
                or ref.get("period_end") != period_end.isoformat() or ref.get("normalized_unit") != "INR"):
            continue
        if (ref.get("financial_metrics_verified") is not False
                or ref.get("authorized_for_valuation") is not False
                or not re.fullmatch(r"[a-f0-9]{64}", str(ref.get("document_sha256", "")))
                or not re.fullmatch(r"[a-f0-9]{64}", str(ref.get("text_sha256", "")))):
            continue
        by_metric.setdefault(metric, []).append(ref)
    comparisons = []
    for metric, vendor_key in ANCHORS.items():
        refs = by_metric.get(metric, [])
        item = mapped.get(vendor_key)
        if not refs or not isinstance(item, dict) or item.get("decimal") is None:
            continue
        if item.get("source_hash") != snapshot["response_sha256"]:
            continue
        statement = "BAL" if metric == "total_assets" else "INC" if metric == "profit_before_tax" else "CAS"
        if item.get("statement") != statement:
            continue
        if statement != "BAL" and str(lengths.get(statement)) != "12":
            continue
        values = {_decimal(ref["normalized_value"]) for ref in refs}
        if len(values) != 1:
            comparisons.append({"metric": metric, "status": "document_conflict", "matching_scales": []})
            continue
        actual = next(iter(values))
        vendor = _decimal(item["decimal"])
        scales = [str(scale) for scale in SCALES if vendor != 0 and vendor * scale == actual]
        comparisons.append({"metric": metric, "status": "exact_match" if scales else "no_exact_scale_match",
                            "matching_scales": scales, "document_hashes": sorted({r["document_sha256"] for r in refs}),
                            "vendor_response_hash": snapshot["response_sha256"]})
    matches = [c for c in comparisons if c["status"] == "exact_match"]
    common = set.intersection(*(set(c["matching_scales"]) for c in matches)) if matches else set()
    supported = (len(matches) >= 3 and any(c["metric"] == "total_assets" for c in matches)
                 and len(common) == 1 and len(matches) == len(comparisons))
    return {
        "status": "scale_hypothesis_supported" if supported else "insufficient_or_inconsistent_anchors",
        "symbol": symbol, "isin": isin, "period_end": period_end.isoformat(),
        "document_accounting_basis": accounting_basis,
        "vendor_accounting_basis": None, "vendor_currency": None,
        "scale_hypothesis": next(iter(common)) if supported else None,
        "comparisons": comparisons, "financial_metrics_verified": False,
        "authorized_for_valuation": False, "authorized_for_customer_display": False,
    }
