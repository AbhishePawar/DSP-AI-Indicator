"""Internal, explicit-context research workflow; no financial authorization.

Retained document candidates are assessed first. IndianAPI is acquired only
when gaps remain and access is explicitly authorized. Provider data is not
persisted or substituted for independently reviewed financial evidence.
"""
from dataclasses import asdict, dataclass
from datetime import date

from .amfi_identity import valid_isin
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
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


def run_research_case(identity, *, initial_documents=(), initial_structured=(),
                      period_start=None, providers=(), indianapi_client=None,
                      allow_recovery=False, vendor_access_authorized=False,
                      allow_discovery=False, discovery_mode="openai",
                      max_provider_calls=4, max_discovery_queries=1):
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
                and (identity.period_end.month, identity.period_end.day) == (3, 31)
                and period_start == date(identity.period_end.year - 1, 4, 1))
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
    discovery = None
    if (allow_recovery is True and allow_discovery is True
            and recovery.research.recovery_requirements):
        discovery = discover_missing_financial_sources(
            recovery.research, mode=discovery_mode, allow_discovery=True,
            max_queries=max_discovery_queries,
        )
    return ResearchCaseResult(recovery, status, count, comparison, discovery)
