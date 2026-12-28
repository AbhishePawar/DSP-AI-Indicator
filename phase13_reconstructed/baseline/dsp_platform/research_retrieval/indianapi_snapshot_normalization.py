"""Bind the existing financial normalizer to the primary acquisition client.

Vendor units and accounting context remain unresolved unless separately
established. Never promote a provider candidate to verified evidence here.
"""
from decimal import Decimal
from .indianapi_primary import IndianApiSnapshot
import re


def _decimal_strings(value):
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise ValueError("nonfinite vendor value")
        return str(value)
    if isinstance(value, dict):
        return {k: _decimal_strings(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_decimal_strings(v) for v in value]
    return value


def normalize_stock_snapshot(snapshot, *, normalizer=None):
    if (not isinstance(snapshot, IndianApiSnapshot)
            or snapshot.endpoint != "/stock"
            or not snapshot.provider_identity_matched
            or snapshot.identity_independently_verified
            or snapshot.financial_metrics_verified
            or snapshot.authorized_for_valuation
            or snapshot.authorized_for_customer_display
            or not re.fullmatch(r"[a-f0-9]{64}", snapshot.response_sha256)):
        raise ValueError("ineligible vendor snapshot")
    if normalizer is None:
        # The existing R07C normalizer is already present in the VPS repair
        # branch. Import lazily so older branch snapshots remain importable.
        from .indianapi_normalizer import normalize_payload
        normalizer = normalize_payload
    result = normalizer(_decimal_strings(snapshot.payload),
                        requested_symbol=snapshot.symbol,
                        source_hash=snapshot.response_sha256)
    if not isinstance(result, dict) or result.get("source_hash") != snapshot.response_sha256:
        raise ValueError("normalizer provenance mismatch")
    periods = result.get("periods")
    if not isinstance(periods, (list, tuple)) or len(periods) > 128:
        raise ValueError("invalid normalized periods")
    return {
        "symbol": snapshot.symbol,
        "source_url": snapshot.source_url,
        "retrieved_at": snapshot.retrieved_at,
        "response_sha256": snapshot.response_sha256,
        "provider_identity_matched": True,
        "identity_independently_verified": False,
        "periods": periods,
        "financial_metrics_verified": False,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
        "authorized_for_buffett": False,
        "authorized_for_recommendation": False,
        "authorized_for_customer_display": False,
    }
