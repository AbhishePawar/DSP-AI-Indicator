"""AMFI NAV candidate acquisition for explicit fund/ETF research contexts.

A provider row binds the requested ISIN (and scheme code for AMFI requests).
An exchange ticker and asset classification are not independently verified.
NAV dates must match exactly; this is not an historical NAV endpoint.
"""
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
import re

from .amfi_identity import valid_isin
from .amfi_nav import AMFI_URL, AmfiNavService
from .multi_document_research import ResearchIdentity, validate_identity


@dataclass(frozen=True, slots=True)
class AmfiNavCandidate:
    identity: ResearchIdentity
    scheme_code: str
    scheme_name: str
    nav: Decimal
    nav_date: date
    source_url: str
    document_sha256: str
    retrieved_at: str
    identity_match: str
    identity_independently_verified: bool = False
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


def eligible_amfi_context(identity):
    return (
        identity.currency == "INR" and identity.accounting_basis == "instrument"
        and identity.subtype is None and valid_isin(identity.isin)
        and (
            (identity.asset_class in {"fund", "etf"} and identity.exchange == "AMFI"
             and identity.symbol.isascii() and identity.symbol.isdigit())
            or (identity.asset_class == "etf" and identity.exchange in {"NSE", "BSE"})
        )
    )


def select_amfi_candidate(identity, dataset):
    validate_identity(identity)
    if not eligible_amfi_context(identity):
        return None
    if (not isinstance(dataset, dict) or dataset.get("source") != "AMFI"
            or dataset.get("source_url") != AMFI_URL
            or dataset.get("authorized_for_valuation") is not False
            or not re.fullmatch(r"[a-f0-9]{64}", str(dataset.get("content_hash", "")))):
        raise ValueError("Invalid AMFI dataset provenance")
    records = dataset.get("records")
    if not isinstance(records, dict) or len(records) > 100000:
        raise ValueError("Invalid AMFI record collection")
    # Reject ambiguity even when a scheme code was specified. Never substitute
    # the reinvestment ISIN, a different plan, or a previous date.
    matches = [(code, row) for code, row in records.items()
               if isinstance(row, dict)
               and row.get("isin_growth_or_payout") == identity.isin]
    if len(matches) != 1:
        return None
    code, row = matches[0]
    if (not isinstance(code, str) or not re.fullmatch(r"[0-9]{1,20}", code)
            or row.get("scheme_code") != code
            or code in dataset.get("conflicting_scheme_codes", ())
            or (identity.exchange == "AMFI" and code != identity.symbol)
            or row.get("currency") != "INR"
            or row.get("nav_date") != identity.period_end.isoformat()):
        return None
    name = row.get("scheme_name")
    if not isinstance(name, str) or not name.strip() or len(name) > 1000:
        return None
    try:
        if not isinstance(row.get("nav"), str):
            return None
        nav = Decimal(row["nav"])
    except InvalidOperation:
        return None
    if not nav.is_finite() or not Decimal(0) < nav <= Decimal("1e12"):
        return None
    retrieved = dataset.get("retrieved_at")
    if not retrieved:
        return None
    return AmfiNavCandidate(
        identity, code, name, nav, identity.period_end, AMFI_URL,
        dataset["content_hash"], str(retrieved),
        "scheme_code_and_isin" if identity.exchange == "AMFI" else "isin_only",
    )


class AmfiCaseProvider:
    def __init__(self, service=None):
        self.service = service if service is not None else AmfiNavService()

    def collect(self, identity):
        validate_identity(identity)
        if not eligible_amfi_context(identity):
            return None
        return select_amfi_candidate(identity, self.service.acquire())
