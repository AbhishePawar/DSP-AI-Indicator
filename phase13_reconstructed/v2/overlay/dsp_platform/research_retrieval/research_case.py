"""Internal, explicit-context research workflow; no financial authorization.

Retained document candidates are assessed first. IndianAPI is acquired only
when gaps remain and access is explicitly authorized. Provider data is not
persisted or substituted for independently reviewed financial evidence.
"""
from dataclasses import asdict, dataclass
from datetime import date

from .amfi_identity import valid_isin
from .amfi_case_provider import AmfiNavCandidate, eligible_amfi_context
from .multi_document_research import validate_identity
from .indianapi_snapshot_normalization import normalize_stock_snapshot
from .indianapi_document_comparison import compare_annual_snapshot
from .unified_research_recovery import (
    ResearchRecoveryResult, execute_research_recovery,
)
from .complementary_source_discovery import discover_missing_financial_sources


@dataclass(frozen=True, slots=True)
class ResearchCaseResult:
    recovery: ResearchRecoveryResult
    vendor_status: str
    vendor_numeric_candidates: int
    vendor_comparison: dict | None
    discovery: object | None
    amfi_status: str = "disabled"
    amfi_candidate: AmfiNavCandidate | None = None
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


def _annual_window(start, end, extended):
    # Existing March coverage remains the default. Other fiscal calendars
    # require explicit server opt-in, a month end and exactly twelve months.
    from calendar import monthrange
    if type(start) is not date or type(end) is not date:
        return False
    if end.month != 3 and extended is not True:
        return False
    return (end.day == monthrange(end.year, end.month)[1] and start.day == 1
            and (end.year-start.year)*12+end.month-start.month == 11)


def run_research_case(identity, *, initial_documents=(), initial_structured=(),
                      period_start=None, providers=(), indianapi_client=None,
                      allow_recovery=False, vendor_access_authorized=False,
                      amfi_provider=None, allow_discovery=False, discovery_mode="openai",
                      max_provider_calls=4, max_discovery_queries=1, allow_other_fiscal_years=False):
    """Server-owned callers supply reviewed identities and eligible providers.

    No vendor values are returned, cached or marked verified. All provider
    candidates remain distinct from financial facts. Discovery is opt-in.
    """
    validate_identity(identity)
    if not valid_isin(identity.isin):
        raise ValueError("Invalid security ISIN")
    local = execute_research_recovery(
        identity, providers, initial_documents=initial_documents,
        initial_structured=initial_structured, period_start=period_start,
        allow_recovery=False, max_provider_calls=max_provider_calls,
    )
    gaps = bool(local.research.recovery_requirements)
    snapshot = None
    count = 0
    comparison = None
    status = "not_required" if not gaps else "disabled"
    eligible = (identity.exchange == "NSE" and identity.currency == "INR"
                and identity.asset_class == "equity"
                and identity.accounting_basis in {"consolidated", "standalone"}
                and _annual_window(period_start, identity.period_end, allow_other_fiscal_years))
    if gaps and allow_recovery is True and vendor_access_authorized is True:
        status = "unsupported_context"
        if eligible and indianapi_client is not None:
            status = "unavailable"
            try:
                raw = indianapi_client.stock(identity.symbol, isin=identity.isin)
                profile = raw.payload.get("companyProfile", {})
                if (raw.symbol != identity.symbol
                        or profile.get("exchangeCodeNse") != identity.symbol
                        or profile.get("isInId") != identity.isin):
                    raise ValueError("Vendor identity mismatch")
                normalized = normalize_stock_snapshot(raw)
                annual = [p for p in normalized["periods"]
                          if p.get("period_end") == identity.period_end.isoformat()
                          and p.get("provider_period_type") == "Annual"]
                if len(annual) == 1:
                    count = sum(isinstance(item, dict) and item.get("decimal") is not None
                                for item in annual[0].get("mapped_candidates", {}).values())
                    snapshot = normalized
                    status = "annual_candidates" if count else "no_numeric_candidates"
                else:
                    status = "annual_period_unavailable"
            except Exception:
                snapshot = None
                count = 0
                status = "unavailable"
    recovery = local
    if gaps and allow_recovery is True:
        recovery = execute_research_recovery(
            identity, providers, initial_documents=initial_documents,
            initial_structured=initial_structured, period_start=period_start,
            allow_recovery=True, max_provider_calls=max_provider_calls,
        )
    if snapshot is not None:
        try:
            refs = []
            for item in recovery.research.document_research.observations:
                if item.period_end == identity.period_end:
                    record = asdict(item)
                    record["period_end"] = item.period_end.isoformat()
                    refs.append(record)
            comparison = compare_annual_snapshot(
                snapshot, tuple(refs), symbol=identity.symbol, isin=identity.isin,
                period_end=identity.period_end, accounting_basis=identity.accounting_basis,
            )
            # An unresolved conflicting anchor must not support a scale hypothesis.
            from .indianapi_document_comparison import ANCHORS
            if set(recovery.research.document_research.conflicting_metrics) & set(ANCHORS):
                comparison = {"status": "conflicting_document_anchors",
                              "scale_hypothesis": None,
                              "financial_metrics_verified": False,
                              "authorized_for_valuation": False,
                              "authorized_for_customer_display": False}
        except Exception:
            comparison = {"status": "comparison_unavailable",
                          "financial_metrics_verified": False,
                          "authorized_for_valuation": False,
                          "authorized_for_customer_display": False}
    amfi_status = "disabled"
    amfi_candidate = None
    nav_missing = any(r.metric == "nav" for r in recovery.research.recovery_requirements)
    if not nav_missing:
        amfi_status = "not_required"
    elif allow_recovery is True and amfi_provider is not None:
        amfi_status = "unsupported_context"
        if eligible_amfi_context(identity):
            amfi_status = "unavailable"
            try:
                candidate = amfi_provider.collect(identity)
                if candidate is None:
                    amfi_status = "no_exact_nav_candidate"
                elif (isinstance(candidate, AmfiNavCandidate)
                      and candidate.identity == identity
                      and candidate.nav_date == identity.period_end
                      and not candidate.identity_independently_verified
                      and not candidate.financial_metrics_verified
                      and not candidate.authorized_for_valuation
                      and not candidate.authorized_for_customer_display):
                    amfi_candidate = candidate
                    amfi_status = "nav_candidate"
            except Exception:
                pass
    discovery = None
    if (allow_recovery is True and allow_discovery is True
            and recovery.research.recovery_requirements):
        discovery = discover_missing_financial_sources(
            recovery.research, mode=discovery_mode, allow_discovery=True,
            max_queries=max_discovery_queries,
        )
    return ResearchCaseResult(recovery, status, count, comparison, discovery,
                              amfi_status=amfi_status, amfi_candidate=amfi_candidate)
