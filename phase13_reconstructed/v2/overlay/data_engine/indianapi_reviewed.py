"""Opt-in IndianAPI adapter pair. Only a trusted server review service can supply evidence.
No route, environment flag or client payload can install a reviewer.
"""
from __future__ import annotations

import os
import re
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal, localcontext
from threading import Lock
from time import monotonic
from typing import Protocol

from contracts.enums import AssetClass
from data_engine.exceptions import ConnectorConfigurationError, InvalidProviderDataError
from data_engine.financial_statement.adapters import build_statements_from_mapping
from data_engine.financial_statement.models import CompanyIdentity, FinancialStatementProvenance
from data_engine.financial_statement.service import FinancialStatementPort, StatementProviderHealth
from data_engine.market_quote.adapters import build_quote_from_mapping
from data_engine.market_quote.models import MarketQuoteProvenance
from data_engine.market_quote.service import MarketQuotePort, QuoteProviderHealth
from data_engine.market_quote.validation import QuoteFreshnessPolicy, validate_authenticated_quote


@dataclass(frozen=True)
class Review:
    # Returned only after primary source, access and independent evidence checks.
    isin: str
    symbol: str
    response_sha256: str
    expires_at: datetime
    annual: tuple[dict, ...]  # independent actual INR figures + filing provenance
    quote_time: datetime      # independently established observation time
    price: Decimal
    quote_reference: str
    basis: str
    exchange: str
    currency: str


class Reviewer(Protocol):
    def ready(self) -> bool: ...
    def resolve_nse_isin(self, symbol: str) -> str: ...
    def verify(self, symbol: str, isin: str, digest: str, candidates: dict, price: Decimal) -> Review: ...


def require(ok, reason):
    if not ok:
        raise InvalidProviderDataError("IndianAPI: " + reason)


def valid_isin(value):
    if not isinstance(value, str) or not re.fullmatch(r"IN[A-Z0-9]{9}[0-9]", value):
        return False
    digits = "".join(str(int(c, 36)) for c in value)
    return sum(sum(map(int, str(int(c) * (1 + i % 2))))
               for i, c in enumerate(digits[::-1])) % 10 == 0


def amount(value):
    require(isinstance(value, (Decimal, int, str)) and not isinstance(value, bool)
            and re.fullmatch(r"-?[0-9]{1,22}(?:\.[0-9]{1,12})?", str(value)), "invalid number")
    return Decimal(value)


def instant(value):
    require(isinstance(value, datetime) and value.utcoffset() is not None, "timestamp missing zone")
    return value


# Explicit semantic allowlist. Do not equate cash + investments to cash, or
# weighted average shares to current shares. Review must confirm field scope.
FIELDS = {
    "revenue": "vendor_revenue", "net_income": "vendor_net_income",
    "total_assets": "vendor_total_assets", "total_equity": "vendor_total_equity",
    "total_liabilities": "vendor_total_liabilities", "total_debt": "vendor_total_debt",
    "current_assets": "vendor_current_assets", "current_liabilities": "vendor_current_liabilities",
    "gross_profit": "vendor_gross_profit", "operating_income": "vendor_operating_income",
    "cost_of_revenue": "vendor_cost_of_revenue", "long_term_debt": "vendor_long_term_debt",
    "operating_cash_flow": "vendor_operating_cash_flow", "investing_cash_flow": "vendor_investing_cash_flow",
    "financing_cash_flow": "vendor_financing_cash_flow", "capital_expenditures": "vendor_capex_signed",
    "cash_and_equivalents": "vendor_cash_equivalents", "shares_outstanding": "vendor_common_shares",
}
REQUIRED = {"revenue", "net_income", "total_assets", "total_liabilities", "total_equity",
            "operating_cash_flow", "investing_cash_flow", "capital_expenditures"}


def annual_rows(normalized, review, today):
    periods = [p for p in normalized["periods"] if p["provider_period_type"] == "Annual"]
    periods.sort(key=lambda p: p["period_end"], reverse=True)
    require(0 < len(review.annual) <= len(periods), "missing annual evidence")
    rows, refs = [], {}
    for p, ref in zip(periods, review.annual):
        end = date.fromisoformat(p["period_end"])
        filed = date.fromisoformat(ref["filing_date"])
        require(end.isoformat() == ref["period_end"] and end <= filed <= today and
                p["fiscal_year"] == ref["fiscal_year"], "period mismatch")
        if rows:
            require(350 <= (rows[-1]["period_end"] - end).days <= 380 and
                    rows[-1]["fiscal_year"] == p["fiscal_year"] + 1, "annual gap")
        require(not p["issues"] and all(c["status"] != "review_required"
                for c in p["accounting_checks"].values()), "statement review required")
        require(ref["basis"] == review.basis and ref["currency"] == "INR" and
                ref["restated"] is False, "unsupported reporting context")
        require(re.fullmatch("[a-f0-9]{64}", ref["document_sha256"]) and
                ref["document_sha256"] != review.response_sha256, "missing independent filing")
        refs[p["period_end"]] = ref["document_sha256"]
        facts = ref["actual"]
        require(REQUIRED <= facts.keys() <= FIELDS.keys(), "incomplete or unknown metrics")
        row = dict(period_end=end, filing_date=filed, fiscal_year=p["fiscal_year"],
                   period_type="annual", reporting_currency="INR", statement_basis=review.basis,
                   unit_scale="actual", restated=False)
        for name, checked in facts.items():
            key = FIELDS[name]
            if name == "revenue":
                key = ref["revenue_key"]
                require(key in ("vendor_revenue", "vendor_total_revenue"), "invalid revenue scope")
            field = p["mapped_candidates"].get(key)
            require(field and field["source_hash"] == review.response_sha256, "missing " + name)
            scale = ref["share_scale" if name == "shares_outstanding" else "money_scale"]
            require(type(scale) is int and scale in (1,1000,100000,1000000,10000000,1000000000),
                    "unverified scale")
            with localcontext() as ctx:
                ctx.prec = 50
                value = amount(field["decimal"]) * scale
            if name == "capital_expenditures":
                require(value <= 0, "unexpected capex sign")
                value = -value
            if name == "shares_outstanding":
                require(value > 0 and value == int(value), "invalid shares")
            require(value == amount(checked), "independent mismatch: " + name)
            from dsp_platform.research_retrieval.financial_eligibility import financial_evidence_rejection_reason
            from dsp_platform.research_retrieval.indianapi_governed import NAMES
            record = ref["records"][name]
            expected_metric = NAMES.get(name,name)
            # Compatibility for independently reviewed legacy records.
            if record.metric_name == name:
                expected_metric = name
            rejection = financial_evidence_rejection_reason(
                record, ticker=review.symbol, metric_name=expected_metric, period=end.isoformat(),
                units="shares" if name == "shares_outstanding" else "INR")
            require(rejection is None and record.provenance.content_hash == ref["document_sha256"]
                    and value == Decimal(str(record.metric_value)), "ineligible primary record: " + name)
            row[name] = value
        rows.append(row)
    return rows, refs


class Pair:
    """Process-local single flight for the valuation pair. No persistent vendor payload."""
    def __init__(self, client, reviewer):
        self.client, self.reviewer = client, reviewer
        self.lock, self.cache = Lock(), OrderedDict()
        self.statements, self.quotes = Statements(self), Quotes(self)

    def identity(self, instrument):
        require(self.reviewer.ready() is True, "reviewer unavailable")
        symbol = instrument.symbol
        require(instrument.exchange in ("NSE", "NSE_EQ") and instrument.currency == "INR"
                and instrument.asset_class == AssetClass.EQUITY, "unsupported instrument")
        isin = self.reviewer.resolve_nse_isin(symbol)
        require(valid_isin(isin) and instrument.isin in (None, isin), "independent identity mismatch")
        return CompanyIdentity(symbol=symbol, exchange="NSE", currency="INR", isin=isin)

    def read(self, instrument):
        from dsp_platform.research_retrieval.indianapi_snapshot_normalization import normalize_stock_snapshot
        from dsp_platform.research_retrieval.indianapi_normalizer import normalize_payload
        ident = self.identity(instrument)
        key = (ident.symbol, ident.isin)
        with self.lock:
            entry = self.cache.get(key)
            if not entry or monotonic() >= entry[0]:
                snap = self.client.stock(ident.symbol, isin=ident.isin)
                self.cache[key] = (monotonic() + 30, snap)
                self.cache.move_to_end(key)
                while len(self.cache) > 8:
                    self.cache.popitem(last=False)
            else:
                snap = entry[1]
        def strict(*args, **kwargs):
            result = normalize_payload(*args, **kwargs)
            require(not result["rejected_periods"], "provider periods rejected")
            return result
        try:
            normalized = normalize_stock_snapshot(snap, normalizer=strict)
            from copy import deepcopy
            price = amount(snap.payload["currentPrice"]["NSE"])
            r = self.reviewer.verify(ident.symbol, ident.isin, snap.response_sha256,
                                     deepcopy(normalized), price)
            now = datetime.now(UTC)
            require(isinstance(r, Review) and r.symbol == snap.symbol == ident.symbol
                    and r.isin == ident.isin and r.exchange == "NSE" and r.currency == "INR"
                    and r.basis in ("standalone", "consolidated")
                    and r.response_sha256 == snap.response_sha256 and instant(r.expires_at) > now,
                    "review missing, expired or mismatched")
            retrieved = instant(datetime.fromisoformat(snap.retrieved_at))
            require(-5 <= (now - retrieved).total_seconds() <= 300, "stale snapshot")
            require(price > 0 and price == amount(r.price) and re.fullmatch("[a-f0-9]{64}", r.quote_reference)
                    and r.quote_reference != r.response_sha256, "quote mismatch")
            rows, refs = annual_rows(normalized, r, now.date())
            meta = dict(provider_id="indianapi_reviewed", provider_name="IndianAPI",
                        source_type="authenticated_http", retrieved_at=retrieved)
            quote = build_quote_from_mapping(symbol=ident.symbol, payload=dict(
                exchange="NSE", currency="INR", current_price=price),
                provenance=MarketQuoteProvenance(**meta, as_of=instant(r.quote_time),
                metadata={"snapshot": snap.response_sha256, "quote_reference": r.quote_reference}))
            validate_authenticated_quote(quote, evaluation_time=now,
                freshness_policy=QuoteFreshnessPolicy(max_age_seconds=300, allow_market_closed=False,
                    max_future_seconds=5, require_timestamp=True, require_timezone=True))
            return ident, rows, FinancialStatementProvenance(**meta, metadata={
                "snapshot": snap.response_sha256, **refs}), quote
        except (ValueError, TypeError, AttributeError, KeyError, ArithmeticError):
            raise InvalidProviderDataError("IndianAPI: unusable evidence or provider schema") from None


class Statements(FinancialStatementPort):
    provider_id = "indianapi_reviewed"
    def __init__(self, pair):
        self.pair = pair

    def resolve_company(self, instrument):
        return self.pair.identity(instrument)

    def health(self):
        ready = self.pair.reviewer.ready() is True
        return StatementProviderHealth(self.provider_id, ready, ready, "configuration only, not live proof")

    def get_statements(self, query):
        require(query.period_type in (None, "annual") and type(query.limit) is int and
                query.limit > 0, "annual statement query required")
        ident, rows, provenance, _ = self.pair.read(query.instrument)
        return build_statements_from_mapping(symbol=ident.symbol, payload={
            "identity": ident.to_dict(), "reporting_currency": "INR",
            "periods": rows[:query.limit]}, provenance=provenance)


class Quotes(MarketQuotePort):
    provider_id = "indianapi_reviewed"
    def __init__(self, pair):
        self.pair = pair

    def health(self):
        ready = self.pair.reviewer.ready() is True
        return QuoteProviderHealth(self.provider_id, ready, ready, "configuration only, not live proof")

    def get_quote(self, instrument):
        return self.pair.read(instrument)[3]


_lock = Lock()
_pair = None


def install_reviewed_provider(reviewer: Reviewer):
    """Server bootstrap only. No client or environment-supplied evidence."""
    global _pair
    from dsp_platform.research_retrieval.indianapi_primary import IndianApiPrimary
    from data_engine.connector_framework.production_profile import memory_adapter_allowed
    from data_engine.investment_data_provider import resolve_investment_data_provider
    with _lock:
        if _pair is not None or resolve_investment_data_provider() != "indianapi":
            raise ConnectorConfigurationError("IndianAPI selection or installation conflict")
        for key, connector in (("DSP_MARKET_QUOTE_MEMORY","market_quote"),
                               ("DSP_FINANCIAL_STATEMENT_MEMORY","financial_statement")):
            memory_adapter_allowed(key, connector=connector)
        if not all(os.getenv(k, "").lower().strip() in ("true","1","yes","on") for k in
                   ("DSP_INDIANAPI_ENABLED","DSP_INDIANAPI_ACCESS_AUTHORIZED")):
            raise ConnectorConfigurationError("IndianAPI disabled or access unauthorized")
        from dsp_platform.research_retrieval.indianapi_governed import GovernedReviewer
        if type(reviewer) is not GovernedReviewer or reviewer.ready() is not True:
            raise ConnectorConfigurationError("IndianAPI independent reviewer required")
        try:
            client = IndianApiPrimary(api_key=os.getenv("DSP_INDIANAPI_API_KEY",""),
                host=os.getenv("DSP_INDIANAPI_HOST","stock.indianapi.in"), enabled=True, access_authorized=True)
        except ValueError:
            raise ConnectorConfigurationError("IndianAPI configuration invalid") from None
        _pair = Pair(client, reviewer)


def configured_pair():
    with _lock:
        if _pair is None or _pair.reviewer.ready() is not True:
            raise ConnectorConfigurationError("IndianAPI trusted reviewer not installed or unavailable")
        return _pair
