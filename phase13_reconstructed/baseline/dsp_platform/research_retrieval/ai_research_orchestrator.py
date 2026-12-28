"""Provider-independent research planning and candidate collection.

No network, financial authority, or valuation is granted by this module.
Provider adapters must enforce their own access, timeout and cost policies.
"""
from dataclasses import dataclass
from decimal import Decimal
from datetime import date
from typing import Protocol
from urllib.parse import urlsplit

from contracts.enums import AssetClass

_METRICS = {
    AssetClass.EQUITY: ("revenue", "net_profit", "total_assets", "total_liabilities", "equity", "operating_cash_flow", "capital_expenditure", "outstanding_shares"),
    AssetClass.FUND: ("nav", "expense_ratio", "aum"),
    AssetClass.ETF: ("nav", "expense_ratio", "tracking_error"),
    AssetClass.FIXED_INCOME: ("coupon", "maturity", "credit_rating", "yield"),
    AssetClass.INDEX: ("index_level", "constituents"),
    AssetClass.COMMODITY: ("price", "supply", "demand"),
    AssetClass.CURRENCY: ("exchange_rate", "policy_rate"),
    AssetClass.CRYPTO: ("price", "circulating_supply"),
    AssetClass.DERIVATIVE: ("underlying", "expiry", "contract_price"),
}
_SUBTYPES = {
    "bank": ("net_interest_income", "gross_npa", "net_npa", "capital_adequacy"),
    "nbfc": ("aum", "gross_npa", "net_npa", "capital_adequacy"),
    "reit": ("nav", "occupancy", "distribution_per_unit", "net_operating_income"),
    "invit": ("distribution_per_unit", "net_debt", "cash_flow_available_for_distribution"),
}

@dataclass(frozen=True, slots=True)
class ResearchRequest:
    symbol: str
    exchange: str
    currency: str
    asset_class: AssetClass
    period_end: date
    isin: str | None = None
    subtype: str | None = None

    def __post_init__(self):
        if not all(isinstance(v, str) and v.strip() for v in (self.symbol, self.exchange, self.currency)):
            raise ValueError("missing instrument context")
        if not isinstance(self.asset_class, AssetClass):
            raise ValueError("invalid asset class")
        if type(self.period_end) is not date:
            raise ValueError("invalid reporting date")
        if self.subtype not in (None, * _SUBTYPES):
            raise ValueError("unsupported subtype")
        if self.subtype in ("bank", "nbfc") and self.asset_class != AssetClass.EQUITY:
            raise ValueError("incompatible subtype")
        if self.subtype in ("reit", "invit") and self.asset_class not in (AssetClass.EQUITY, AssetClass.FUND):
            raise ValueError("incompatible subtype")

    def required_metrics(self):
        if self.subtype in ("reit", "invit"):
            return _SUBTYPES[self.subtype]
        return _METRICS[self.asset_class] + _SUBTYPES.get(self.subtype, ())

@dataclass(frozen=True, slots=True)
class Candidate:
    request: ResearchRequest
    metric: str
    value: Decimal | str
    unit: str
    source_url: str
    document_location: str
    accounting_basis: str

class ResearchProvider(Protocol):
    provider_id: str
    def collect(self, request: ResearchRequest, metrics: tuple[str, ...]) -> tuple[Candidate, ...]: ...

@dataclass(frozen=True, slots=True)
class ResearchResult:
    candidates: tuple[Candidate, ...]
    missing_metrics: tuple[str, ...]
    attempts: tuple[tuple[str, str], ...]
    authorized_for_valuation: bool = False
    financial_metrics_verified: bool = False

def _eligible(candidate, request, metrics):
    if not isinstance(candidate, Candidate) or candidate.request != request or candidate.metric not in metrics:
        return False
    if not all(isinstance(v, str) and v.strip() for v in (candidate.unit, candidate.source_url, candidate.document_location, candidate.accounting_basis)):
        return False
    if isinstance(candidate.value, Decimal):
        if not candidate.value.is_finite():
            return False
    elif not isinstance(candidate.value, str) or not candidate.value.strip():
        return False
    try:
        url = urlsplit(candidate.source_url)
        return url.scheme == "https" and bool(url.hostname) and url.username is None and url.password is None and url.port in (None, 443)
    except ValueError:
        return False

def collect_candidates(request: ResearchRequest, providers: tuple[ResearchProvider, ...], *, max_calls: int = 3) -> ResearchResult:
    """Collect complementary unverified evidence; a provider failure is isolated.

    Missing metrics denotes missing *candidates*, not verified financial coverage.
    """
    if type(max_calls) is not int or not 1 <= max_calls <= 8:
        raise ValueError("invalid call budget")
    required = request.required_metrics()
    candidates = []
    attempts = []
    seen = set()
    for provider in providers[:max_calls]:
        missing = tuple(m for m in required if m not in seen)
        if not missing:
            break
        try:
            batch = provider.collect(request, missing)
            if not isinstance(batch, tuple) or len(batch) > 128:
                raise ValueError("invalid provider response")
            accepted = [c for c in batch if _eligible(c, request, missing)]
            candidates.extend(accepted)
            seen.update(c.metric for c in accepted)
            attempts.append((provider.provider_id, "candidate_collected" if accepted else "empty"))
        except Exception:
            attempts.append((provider.provider_id, "unavailable"))
    return ResearchResult(tuple(candidates), tuple(m for m in required if m not in seen), tuple(attempts))
