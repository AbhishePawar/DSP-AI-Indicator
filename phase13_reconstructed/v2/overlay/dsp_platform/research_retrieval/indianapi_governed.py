"""Join independently released server evidence with one vendor snapshot.
No HTTP input, authority issuance, or implicit permission to publish.
"""
from dataclasses import dataclass
from datetime import date, datetime, UTC
from decimal import Decimal
from typing import Protocol
from contracts.enums import AssetClass
from data_engine.indianapi_reviewed import Review, require, instant, amount, valid_isin
from .ai_research_orchestrator import ResearchRequest
from .financial_reconciliation import ContextualEvidence, MetricRequirement, reconcile
from .financial_eligibility import financial_evidence_rejection_reason

NAMES = {"net_income":"net_profit", "total_equity":"equity",
         "capital_expenditures":"capital_expenditure","shares_outstanding":"outstanding_shares"}
CORE = ("revenue","net_income","total_assets","total_equity","total_liabilities",
        "operating_cash_flow","investing_cash_flow","capital_expenditures","shares_outstanding")


@dataclass(frozen=True, slots=True)
class AnnualRequest(ResearchRequest):
    def required_metrics(self):
        return ResearchRequest.required_metrics(self) + ("investing_cash_flow",)


@dataclass(frozen=True)
class Filing:
    start: date
    end: date
    fiscal_year: int
    filed: date
    digest: str
    money_scale: int
    share_scale: int
    revenue_key: str
    evidence: tuple[ContextualEvidence, ...]
    restated: bool


@dataclass(frozen=True)
class Release:
    symbol: str
    isin: str
    exchange: str
    currency: str
    snapshot: str
    basis: str
    filings: tuple[Filing, ...]
    price: Decimal
    quote_time: datetime
    quote_hash: str
    expires: datetime
    identity_verified: bool
    quote_verified: bool
    valuation_permitted: bool
    semantics_verified: bool


class Authority(Protocol):
    # Trusted server service only. Include ALL conflicting records and revocations.
    def ready(self) -> bool: ...
    def resolve_nse_isin(self, symbol: str) -> str: ...
    def lookup(self, symbol: str, isin: str, digest: str) -> Release | None: ...


def checked_year(f, release):
    require(type(f) is Filing and f.restated is False and
            350 <= (f.end-f.start).days+1 <= 380 and
            f.end <= f.filed <= datetime.now(UTC).date(), "invalid filing context")
    req = AnnualRequest(release.symbol,"NSE","INR",AssetClass.EQUITY,f.end,release.isin)
    # Rebind only after matching all original request fields, including subtype.
    expected = ResearchRequest(release.symbol,"NSE","INR",AssetClass.EQUITY,f.end,release.isin)
    require(isinstance(f.evidence,tuple) and 0 < len(f.evidence) <= 2048, "missing evidence")
    batch = []
    for item in f.evidence:
        require(type(item) is ContextualEvidence and item.request == expected and
                item.period_start == f.start and item.accounting_basis == release.basis,
                "unmatched evidence context")
        batch.append(ContextualEvidence(req,f.start,release.basis,item.record))
    period = f.end.isoformat()
    requirements = tuple(MetricRequirement(NAMES.get(k,k),
        "shares" if k=="shares_outstanding" else "INR",period,f.start,release.basis) for k in CORE)
    for e in batch:
        for m in requirements:
            if str(e.record.metric_name).strip().casefold()==m.metric:
                require(financial_evidence_rejection_reason(e.record,ticker=req.symbol,
                    metric_name=m.metric,period=period,units=m.units) is None,
                    "rejected or unresolved primary evidence")
    result = reconcile(req,requirements,tuple(batch))
    require(not result.missing_metrics and not result.conflicting_metrics, "unreconciled financials")
    actual,records = {},{}
    for key,m in zip(CORE,result.metrics,strict=True):
        require(m.status=="eligible_for_review" and m.value is not None,"missing metric")
        matches = [e.record for e in batch if e.record.metric_name == m.metric and
                   e.record.provenance.content_hash == f.digest and
                   e.record.provenance.published_at[:10] == f.filed.isoformat() and
                   e.record.evidence_id in m.evidence_ids]
        require(bool(matches),"missing filing-linked evidence")
        records[key] = matches[0]
        actual[key] = format(m.value,"f")
    return dict(period_end=period,fiscal_year=f.fiscal_year,filing_date=f.filed.isoformat(),
        basis=release.basis,currency="INR",restated=False,document_sha256=f.digest,
        money_scale=f.money_scale,share_scale=f.share_scale,revenue_key=f.revenue_key,
        actual=actual,records=records)


class GovernedReviewer:
    def __init__(self, authority: Authority):
        self.authority = authority

    def ready(self):
        return self.authority.ready() is True

    def resolve_nse_isin(self,symbol):
        return self.authority.resolve_nse_isin(symbol)

    def verify(self,symbol,isin,digest,candidates,price):
        require(self.ready() and valid_isin(isin) and self.resolve_nse_isin(symbol)==isin
                and candidates["symbol"]==symbol and candidates["response_sha256"]==digest,
                "identity or source mismatch")
        r = self.authority.lookup(symbol,isin,digest)
        require(type(r) is Release and r.symbol==symbol and r.isin==isin and
                r.exchange=="NSE" and r.currency=="INR" and r.snapshot==digest and
                r.basis in ("consolidated","standalone") and
                all(x is True for x in (r.identity_verified,r.quote_verified,
                    r.valuation_permitted,r.semantics_verified)) and
                instant(r.expires)>datetime.now(UTC) and amount(r.price)==price and
                isinstance(r.filings,tuple) and 1<=len(r.filings)<=100, "missing independent release")
        years=tuple(checked_year(f,r) for f in r.filings)
        return Review(isin,symbol,digest,r.expires,years,r.quote_time,r.price,
                      r.quote_hash,r.basis,"NSE","INR")
