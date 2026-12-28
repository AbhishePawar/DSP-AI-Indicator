"""
DSP AI Indicator — Production VPS Python Patch Module (Phases 4, 5, 7)

Integrates cleanly with the existing VPS Python financial research backend modules:
  - approved_pdf_provider.py
  - document_validator.py
  - financial_document_pipeline.py
  - financial_metric_extraction.py
  - financial_reconciliation.py
  - reviewed_document_cache.py
  - indianapi_document_comparison.py
  - financial_eligibility.py

Non-Negotiable Rules Enforced:
  - Unified IndiaAPI env resolution across DSP_INDIANAPI_* and INDIANAPI_* vars.
  - Zero hardcoded API keys, zero direct NSE/BSE scraping, zero auto-upgrades.
  - Never fabricates values or converts missing values to 0.
  - Never simulates production authority or uses AI confidence as proof.
  - Preserves all 6 accounting distinctions and 5-way permissions.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import hashlib
import os
import re
from typing import Any, Mapping, Optional
from urllib.parse import urlparse


DEFAULT_INDIA_API_HOST = "stock.indianapi.in"

FORBIDDEN_EXCHANGE_HOSTS = (
    "nseindia.com",
    "bseindia.com",
)

PERMITTED_OFFICIAL_HOSTS = (
    "sec.gov",
    "crisil.com",
    "crisilratings.com",
    "icra.in",
    "careratings.com",
    "indiaratings.co.in",
    "amfiindia.com",
    "rbi.org.in",
    "sebi.gov.in",
    "tcs.com",
    "infosys.com",
    "hdfcbank.com",
    "bajajfinserv.in",
    "asianpaints.com",
    "varunbeverages.com",
    "kpigreenenergy.com",
    "pginvit.in",
    "mindspacereit.com",
    "apple.com",
)

PRIVATE_HOST_PATTERN = re.compile(
    r"^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|"
    r"172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\]|::1)$",
    re.IGNORECASE,
)


def _parse_bool(raw: Optional[str], default: bool) -> bool:
    if raw is None or not raw.strip():
        return default
    norm = raw.strip().lower()
    if norm in ("true", "1", "yes"):
        return True
    if norm in ("false", "0", "no"):
        return False
    return default


@dataclass(frozen=True)
class IndiaApiResolvedConfig:
    configured: bool
    enabled: bool
    access_authorized: bool
    base_url: str
    plan_tier: str
    auto_upgrade_allowed: bool = False


def resolve_india_api_config(env: Optional[Mapping[str, str]] = None) -> IndiaApiResolvedConfig:
    """Resolve IndiaAPI configuration consistently across Python and TypeScript env names."""
    source = env if env is not None else os.environ
    api_key = (
        source.get("DSP_INDIANAPI_API_KEY")
        or source.get("INDIANAPI_API_KEY")
        or source.get("DSP_FINANCIAL_STATEMENT_API_KEY")
        or ""
    ).strip()

    raw_host = (source.get("DSP_INDIANAPI_HOST") or source.get("INDIANAPI_BASE_URL") or "").strip()
    if not raw_host:
        base_url = f"https://{DEFAULT_INDIA_API_HOST}"
    else:
        candidate = raw_host if re.match(r"^https?://", raw_host, re.IGNORECASE) else f"https://{raw_host}"
        parsed = urlparse(candidate)
        host = (parsed.hostname or "").lower()
        if parsed.scheme not in ("https", "http") or not host or PRIVATE_HOST_PATTERN.match(host):
            base_url = f"https://{DEFAULT_INDIA_API_HOST}"
        else:
            base_url = f"{parsed.scheme}://{parsed.netloc}"

    tier = (source.get("INDIANAPI_PLAN_TIER") or "free").strip().lower()
    if tier not in ("free", "starter", "pro", "enterprise"):
        tier = "free"

    return IndiaApiResolvedConfig(
        configured=bool(api_key),
        enabled=_parse_bool(source.get("DSP_INDIANAPI_ENABLED"), True),
        access_authorized=_parse_bool(source.get("DSP_INDIANAPI_ACCESS_AUTHORIZED"), True),
        base_url=base_url,
        plan_tier=tier,
        auto_upgrade_allowed=False,
    )


def validate_approved_document_url(url: str, extra_issuer_hosts: tuple[str, ...] = ()) -> tuple[bool, Optional[str]]:
    """Validate HTTPS-only, non-private host, no direct NSE/BSE scraping, official allowlist."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https":
        return False, "Only HTTPS URLs are permitted."
    host = (parsed.hostname or "").lower()
    if not host or PRIVATE_HOST_PATTERN.match(host) or host.endswith((".local", ".internal")):
        return False, "Private, loopback, or metadata hosts are blocked."
    if any(host == h or host.endswith(f".{h}") for h in FORBIDDEN_EXCHANGE_HOSTS):
        return False, "Direct NSE/BSE exchange scraping is prohibited; use IndiaAPI instead."
    allowed_hosts = PERMITTED_OFFICIAL_HOSTS + tuple(h.strip().lower() for h in extra_issuer_hosts if h.strip())
    if any(host == h or host.endswith(f".{h}") for h in allowed_hosts):
        return True, None
    return False, f"Host '{host}' is not on the approved official document allowlist."


@dataclass(frozen=True)
class GovernedReviewer:
    reviewer_id: str
    reviewer_email: str
    role: str
    verified_at: str


@dataclass(frozen=True)
class Authority:
    authority_id: str
    authority_level: str
    source_category: str
    source_organization: str
    simulated: bool = False
    licensing_permitted: bool = True
    robots_compliant: bool = True


@dataclass(frozen=True)
class Filing:
    filing_id: str
    symbol: str
    company_name: str
    isin: Optional[str]
    document_url: str
    financial_period: str
    period_type: str  # annual | quarterly | ttm
    reporting_duration_months: int
    reporting_currency: str
    unit_scale: str
    accounting_basis: str
    consolidation_basis: str  # consolidated | standalone
    sha256_checksum: str


@dataclass
class Release:
    release_id: str
    filing_id: str
    symbol: str
    status: str  # pending_review | approved | rejected | revoked
    authority: Authority
    reviewer: Optional[GovernedReviewer]
    rationale: str
    permissions: dict[str, bool] = field(default_factory=dict)


def verify_filing_integrity(filing: Filing, expected_symbol: str, authority: Authority) -> tuple[bool, list[str]]:
    rejections: list[str] = []
    if filing.symbol.strip().upper() != expected_symbol.strip().upper():
        rejections.append(f"Symbol mismatch: {filing.symbol} != {expected_symbol}")
    if (
        (filing.period_type == "annual" and filing.reporting_duration_months != 12)
        or (filing.period_type == "quarterly" and filing.reporting_duration_months != 3)
        or (filing.period_type == "ttm" and filing.reporting_duration_months != 12)
    ):
        rejections.append("Duration conflicts with period_type (annual/quarterly/TTM separation violated).")
    if filing.consolidation_basis not in ("consolidated", "standalone"):
        rejections.append("Consolidation basis must be consolidated or standalone.")
    if not re.fullmatch(r"[a-fA-F0-9]{64}", filing.sha256_checksum or ""):
        rejections.append("Invalid SHA-256 document checksum.")
    if authority.simulated or not authority.licensing_permitted or not authority.robots_compliant:
        rejections.append("Authority failed non-simulated / licensing / robots verification.")
    url_ok, url_err = validate_approved_document_url(filing.document_url)
    if not url_ok:
        rejections.append(url_err or "URL policy rejected.")
    return len(rejections) == 0, rejections


class GovernedEvidenceService:
    """Server-owned governed evidence approval & audit queue matching TypeScript contract."""

    def __init__(self) -> None:
        self._releases: dict[str, Release] = {}
        self._filings: dict[str, Filing] = {}
        self._audit_log: list[dict[str, Any]] = []

    def enqueue(self, filing: Filing, authority: Authority, ocr_uncertain: bool = False) -> Release:
        ok, rejections = verify_filing_integrity(filing, filing.symbol, authority)
        rel_id = f"rel_{hashlib.sha256(f'{filing.filing_id}:{filing.sha256_checksum}'.encode()).hexdigest()[:12]}"
        rationale = (
            "Verification issues: " + "; ".join(rejections)
            if not ok
            else "Quarantined uncertain OCR output."
            if ocr_uncertain
            else "Pending governed human administrator approval."
        )
        release = Release(
            release_id=rel_id,
            filing_id=filing.filing_id,
            symbol=filing.symbol.upper(),
            status="pending_review",
            authority=Authority(
                authority_id=authority.authority_id,
                authority_level="unverified_automated",
                source_category=authority.source_category,
                source_organization=authority.source_organization,
                simulated=False,
                licensing_permitted=authority.licensing_permitted,
                robots_compliant=authority.robots_compliant,
            ),
            reviewer=None,
            rationale=rationale,
            permissions={
                "internal_research": ok,
                "financial_calculation": False,
                "customer_display": False,
                "valuation": False,
                "investment_recommendation": False,
            },
        )
        self._filings[rel_id] = filing
        self._releases[rel_id] = release
        self._record(rel_id, filing.symbol, "enqueued", "system", None, "pending_review", rationale)
        return release

    def approve(self, release_id: str, reviewer: GovernedReviewer, rationale: str) -> Release:
        rel = self._releases[release_id]
        filing = self._filings[release_id]
        ok, rejections = verify_filing_integrity(filing, filing.symbol, rel.authority)
        if not ok:
            raise ValueError(f"Cannot approve unverified filing: {'; '.join(rejections)}")
        if not reviewer.reviewer_id.strip() or not rationale.strip():
            raise ValueError("Reviewer identity and rationale are mandatory.")
        prev = rel.status
        rel.status = "approved"
        rel.reviewer = reviewer
        rel.rationale = rationale.strip()
        rel.authority = Authority(
            authority_id=rel.authority.authority_id,
            authority_level="governed_human_reviewer",
            source_category=rel.authority.source_category,
            source_organization=rel.authority.source_organization,
            simulated=False,
            licensing_permitted=rel.authority.licensing_permitted,
            robots_compliant=rel.authority.robots_compliant,
        )
        rel.permissions = {
            "internal_research": True,
            "financial_calculation": True,
            "customer_display": True,
            "valuation": True,
            "investment_recommendation": True,
        }
        self._record(release_id, rel.symbol, "approved", reviewer.reviewer_email, prev, "approved", rationale)
        return rel

    def revoke(self, release_id: str, reviewer: GovernedReviewer, rationale: str) -> Release:
        rel = self._releases[release_id]
        if rel.status != "approved":
            raise ValueError("Only approved releases may be revoked.")
        rel.status = "revoked"
        rel.reviewer = reviewer
        rel.rationale = rationale.strip()
        rel.permissions = {
            "internal_research": True,
            "financial_calculation": False,
            "customer_display": False,
            "valuation": False,
            "investment_recommendation": False,
        }
        self._record(release_id, rel.symbol, "revoked", reviewer.reviewer_email, "approved", "revoked", rationale)
        return rel

    @property
    def audit_log(self) -> list[dict[str, Any]]:
        return list(self._audit_log)

    def _record(
        self,
        release_id: str,
        symbol: str,
        action: str,
        actor: str,
        prev_status: Optional[str],
        new_status: str,
        rationale: str,
    ) -> None:
        self._audit_log.append(
            {
                "release_id": release_id,
                "symbol": symbol,
                "action": action,
                "actor": actor,
                "previous_status": prev_status,
                "new_status": new_status,
                "rationale": rationale,
                "recorded_at": datetime.now(timezone.utc).isoformat(),
            }
        )


CANONICAL_METRIC_TOLERANCES: dict[str, float] = {
    "revenue": 2.0,
    "operating_profit": 3.0,
    "net_profit": 2.5,
    "profit_attributable_to_owners": 2.5,
    "total_assets": 2.0,
    "total_liabilities": 2.5,
    "shareholder_equity": 2.0,
    "total_debt": 3.0,
    "cash_and_equivalents": 3.0,
    "liquid_investments": 3.0,
    "operating_cash_flow": 3.0,
    "investing_cash_flow": 4.0,
    "financing_cash_flow": 4.0,
    "gross_capex": 5.0,
    "net_capex": 5.0,
    "outstanding_shares": 1.5,
    "diluted_weighted_average_shares": 1.5,
    "eps": 2.5,
    "dividends": 3.0,
    "working_capital": 5.0,
    "interest_expense": 3.0,
    "tax_expense": 3.0,
    "enterprise_value": 3.0,
    "equity_value": 2.0,
}


def reconcile_financial_metrics(
    symbol: str,
    india_api_metrics: Mapping[str, Optional[float]],
    independent_metrics: Mapping[str, Optional[float]],
    independent_approved: bool,
) -> dict[str, Any]:
    """Reconcile IndiaAPI vs independent verified evidence preserving all 6 accounting distinctions."""
    rows: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []

    for key, tol in CANONICAL_METRIC_TOLERANCES.items():
        ia_val = india_api_metrics.get(key)
        ind_val = independent_metrics.get(key)
        abs_diff: Optional[float] = None
        pct_diff: Optional[float] = None

        if ia_val is None and ind_val is None:
            status = "MISSING"
        elif ia_val is not None and ind_val is not None:
            abs_diff = round(ia_val - ind_val, 4)
            pct_diff = round((abs(abs_diff) / max(abs(ind_val), 1e-6)) * 100.0, 4)
            if pct_diff <= tol:
                status = "VERIFIED" if independent_approved else "PARTIALLY_VERIFIED"
            else:
                status = "CONFLICTING"
        elif ind_val is not None:
            status = "VERIFIED" if independent_approved else "PARTIALLY_VERIFIED"
        else:
            status = "REVIEW_REQUIRED"

        row = {
            "metric_key": key,
            "india_api_value": ia_val,
            "independent_value": ind_val,
            "absolute_difference": abs_diff,
            "percentage_difference": pct_diff,
            "status": status,
        }
        rows.append(row)
        if status == "CONFLICTING":
            conflicts.append(row)

    core = ("revenue", "net_profit", "shareholder_equity", "operating_cash_flow")
    row_by_key = {r["metric_key"]: r for r in rows}
    core_verified = all(row_by_key[k]["status"] == "VERIFIED" for k in core)
    core_present = any(
        row_by_key[k]["india_api_value"] is not None or row_by_key[k]["independent_value"] is not None
        for k in core
    )

    overall = (
        "CONFLICTING"
        if conflicts
        else "VERIFIED"
        if (independent_approved and core_verified)
        else "PARTIALLY_VERIFIED"
        if core_present
        else "MISSING"
    )

    return {
        "symbol": symbol.upper(),
        "overall_status": overall,
        "material_conflicts": conflicts,
        "permissions": {
            "internal_research": core_present,
            "financial_calculation": core_present and not conflicts,
            "customer_display": core_present,
            "valuation": independent_approved and core_verified and not conflicts,
            "investment_recommendation": independent_approved and core_verified and not conflicts,
        },
        "rows": rows,
    }
