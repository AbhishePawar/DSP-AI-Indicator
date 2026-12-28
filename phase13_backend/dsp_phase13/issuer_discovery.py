"""Scalable Server-Owned Issuer Document Discovery & Review Triage (Phase 13 Step 5).

Replaces the single-issuer hardcoded `issuer_registry.py` bottleneck (1 INFY route,
0 TCS routes) with a scalable, policy-driven, DB-extensible discovery engine
covering all 11 target securities plus general issuers:
  - Indian operating equities: TCS, INFY, ASIANPAINT, VBL (Dec FY), KPIGREEN
  - Indian financial institutions: HDFCBANK (bank), BAJFINANCE (nbfc)
  - Indian REIT / InvIT: MINDSPACE (reit), PGINVIT (invit)
  - Indian Mutual Fund (AMFI): 120716 (fund)
  - US Equity (SEC EDGAR): AAPL (equity, Sep FY)

Hard Governance Rules:
  - NO direct NSE/BSE scraping (`nseindia.com`, `bseindia.com` always rejected).
  - HTTPS-only, strict SSRF host & private-IP rejection, no credentials in URLs.
  - IndiaAPI remains primary structured financial provider for Indian equities.
  - Discovery NEVER grants `financial_metrics_verified=True` or `authorized_for_valuation=True`.
  - Uncertain identity, conflicting figures, ambiguous basis, OCR uncertainty, or
    unresolved permissions are ALWAYS routed to mandatory human review.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
import json
import re
from typing import Any, Mapping
from urllib.parse import urlsplit

from .repositories import DatabasePort, _valid_isin


FORBIDDEN_SCRAPE_HOSTS = frozenset({"nseindia.com", "bseindia.com"})

APPROVED_REGULATORY_AND_RATING_HOSTS = frozenset(
    {
        "sec.gov",
        "data.sec.gov",
        "www.sec.gov",
        "amfiindia.com",
        "www.amfiindia.com",
        "portal.amfiindia.com",
        "crisil.com",
        "www.crisil.com",
        "crisilratings.com",
        "www.crisilratings.com",
        "icra.in",
        "www.icra.in",
        "careratings.com",
        "www.careratings.com",
        "indiaratings.co.in",
        "www.indiaratings.co.in",
        "rbi.org.in",
        "www.rbi.org.in",
        "sebi.gov.in",
        "www.sebi.gov.in",
    }
)

PRIVATE_HOST_RE = re.compile(
    r"^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|"
    r"172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\]|::1)$",
    re.IGNORECASE,
)


class DiscoverySourceChannel(StrEnum):
    INDIA_API_PRIMARY = "india_api_primary"
    OFFICIAL_ISSUER_IR = "official_issuer_ir"
    SEC_EDGAR = "sec_edgar"
    AMFI_OFFICIAL = "amfi_official"
    CREDIT_RATING_AGENCY = "credit_rating_agency"
    REGULATORY_DISCLOSURE = "regulatory_disclosure"


class ReviewDisposition(StrEnum):
    ELIGIBLE_FOR_HUMAN_APPROVAL = "eligible_for_human_approval"
    MANUAL_REVIEW_REQUIRED = "manual_review_required"
    BLOCKED_POLICY = "blocked_policy"


@dataclass(frozen=True)
class IssuerDiscoveryPolicy:
    symbol: str
    exchange: str
    isin: str
    asset_class: str
    subtype: str | None
    legal_name: str
    reporting_currency: str
    fiscal_year_end_month: int
    primary_structured_provider: str
    approved_hosts: frozenset[str]
    allowed_path_prefixes: tuple[str, ...]
    source_channels: tuple[DiscoverySourceChannel, ...]
    required_accounting_bases: tuple[str, ...]
    review_reference: str


# Default server-verified baseline policies for all 11 Phase 13 target securities
TARGET_11_ISSUER_POLICIES: tuple[IssuerDiscoveryPolicy, ...] = (
    IssuerDiscoveryPolicy(
        symbol="TCS",
        exchange="NSE",
        isin="INE467B01029",
        asset_class="equity",
        subtype=None,
        legal_name="Tata Consultancy Services Limited",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"tcs.com", "www.tcs.com"}),
        allowed_path_prefixes=("/investor-relations", "/content/dam/tcs/investor-relations"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-TCS-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="INFY",
        exchange="NSE",
        isin="INE009A01021",
        asset_class="equity",
        subtype=None,
        legal_name="Infosys Limited",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"infosys.com", "www.infosys.com"}),
        allowed_path_prefixes=("/investors/",),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.SEC_EDGAR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-INFY-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="HDFCBANK",
        exchange="NSE",
        isin="INE040A01034",
        asset_class="equity",
        subtype="bank",
        legal_name="HDFC Bank Limited",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"hdfcbank.com", "www.hdfcbank.com"}),
        allowed_path_prefixes=("/personal/about-us/investor-relations", "/content/bbp/repositories"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.SEC_EDGAR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
            DiscoverySourceChannel.REGULATORY_DISCLOSURE,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-HDFCBANK-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="BAJFINANCE",
        exchange="NSE",
        isin="INE296A01024",
        asset_class="equity",
        subtype="nbfc",
        legal_name="Bajaj Finance Limited",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"bajajfinserv.in", "www.bajajfinserv.in"}),
        allowed_path_prefixes=("/investor-relations", "/finance-investor-relations"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
            DiscoverySourceChannel.REGULATORY_DISCLOSURE,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-BAJFINANCE-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="ASIANPAINT",
        exchange="NSE",
        isin="INE021A01026",
        asset_class="equity",
        subtype=None,
        legal_name="Asian Paints Limited",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"asianpaints.com", "www.asianpaints.com"}),
        allowed_path_prefixes=("/more/investors", "/content/dam/asian_paints/investors"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-ASIANPAINT-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="VBL",
        exchange="NSE",
        isin="INE200M01039",
        asset_class="equity",
        subtype=None,
        legal_name="Varun Beverages Limited",
        reporting_currency="INR",
        fiscal_year_end_month=12,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"varunbeverages.com", "www.varunbeverages.com"}),
        allowed_path_prefixes=("/investor-relations", "/wp-content/uploads"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-VBL-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="KPIGREEN",
        exchange="NSE",
        isin="INE542W01025",
        asset_class="equity",
        subtype=None,
        legal_name="KPI Green Energy Limited",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"kpigreenenergy.com", "www.kpigreenenergy.com"}),
        allowed_path_prefixes=("/investor", "/financial"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-KPIGREEN-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="PGINVIT",
        exchange="NSE",
        isin="INE0GGX23010",
        asset_class="equity",
        subtype="invit",
        legal_name="POWERGRID Infrastructure Investment Trust",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"pginvit.in", "www.pginvit.in"}),
        allowed_path_prefixes=("/investor", "/financial", "/disclosures"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
            DiscoverySourceChannel.REGULATORY_DISCLOSURE,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-PGINVIT-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="MINDSPACE",
        exchange="NSE",
        isin="INE0CCU25019",
        asset_class="equity",
        subtype="reit",
        legal_name="Mindspace Business Parks REIT",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="indianapi",
        approved_hosts=frozenset({"mindspacereit.com", "www.mindspacereit.com"}),
        allowed_path_prefixes=("/investor-relations", "/financial"),
        source_channels=(
            DiscoverySourceChannel.INDIA_API_PRIMARY,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.CREDIT_RATING_AGENCY,
            DiscoverySourceChannel.REGULATORY_DISCLOSURE,
        ),
        required_accounting_bases=("consolidated", "standalone"),
        review_reference="DSP-P13-POLICY-MINDSPACE-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="120716",
        exchange="AMFI",
        isin="INF209K01YM2",
        asset_class="fund",
        subtype=None,
        legal_name="UTI Nifty 50 Index Fund - Direct Plan - Growth",
        reporting_currency="INR",
        fiscal_year_end_month=3,
        primary_structured_provider="amfi_official",
        approved_hosts=frozenset({"utimf.com", "www.utimf.com", "amfiindia.com", "www.amfiindia.com", "portal.amfiindia.com"}),
        allowed_path_prefixes=("/downloads", "/factsheet", "/spages", "/nav"),
        source_channels=(
            DiscoverySourceChannel.AMFI_OFFICIAL,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
            DiscoverySourceChannel.REGULATORY_DISCLOSURE,
        ),
        required_accounting_bases=("instrument",),
        review_reference="DSP-P13-POLICY-AMFI120716-V1",
    ),
    IssuerDiscoveryPolicy(
        symbol="AAPL",
        exchange="NASDAQ",
        isin="US0378331005",
        asset_class="equity",
        subtype=None,
        legal_name="Apple Inc.",
        reporting_currency="USD",
        fiscal_year_end_month=9,
        primary_structured_provider="sec_edgar",
        approved_hosts=frozenset({"investor.apple.com", "s2.q4cdn.com", "sec.gov", "www.sec.gov", "data.sec.gov"}),
        allowed_path_prefixes=("/sec-filings", "/investor-relations", "/Archives/edgar/data/0000320193", "/api/xbrl"),
        source_channels=(
            DiscoverySourceChannel.SEC_EDGAR,
            DiscoverySourceChannel.OFFICIAL_ISSUER_IR,
        ),
        required_accounting_bases=("consolidated",),
        review_reference="DSP-P13-POLICY-AAPL-V1",
    ),
)


@dataclass(frozen=True)
class DocumentCandidateEvaluation:
    symbol: str
    exchange: str
    url: str
    url_allowed: bool
    disposition: ReviewDisposition
    reasons: tuple[str, ...]
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False


class ScalableIssuerDiscoveryEngine:
    """Server-owned issuer discovery policy registry and manual-review triage gate."""

    def __init__(self, database: DatabasePort | None = None) -> None:
        self._db = database
        self._policies: dict[tuple[str, str], IssuerDiscoveryPolicy] = {
            (p.exchange.upper(), p.symbol.upper()): p for p in TARGET_11_ISSUER_POLICIES
        }

    def list_policies(self) -> tuple[IssuerDiscoveryPolicy, ...]:
        return tuple(self._policies.values())

    def resolve_policy(self, *, symbol: str, exchange: str) -> IssuerDiscoveryPolicy | None:
        key = (str(exchange or "").strip().upper(), str(symbol or "").strip().upper())
        if key in self._policies:
            return self._policies[key]
        if self._db is not None:
            try:
                rows = self._db.fetchall(
                    "SELECT * FROM dsp_issuer_document_policies "
                    "WHERE symbol=%s AND exchange=%s AND active=%s",
                    (key[1], key[0], True),
                )
                if rows:
                    row = rows[0]
                    return IssuerDiscoveryPolicy(
                        symbol=str(row["symbol"]).upper(),
                        exchange=str(row["exchange"]).upper(),
                        isin=str(row["isin"]).upper(),
                        asset_class=str(row["asset_class"]),
                        subtype=row.get("subtype"),
                        legal_name=str(row["legal_name"]),
                        reporting_currency="INR" if key[0] in ("NSE", "BSE", "AMFI") else "USD",
                        fiscal_year_end_month=int(row["fiscal_year_end_month"]),
                        primary_structured_provider="indianapi" if key[0] in ("NSE", "BSE") else "official_regulatory",
                        approved_hosts=frozenset(json.loads(row["approved_hosts_json"])),
                        allowed_path_prefixes=tuple(json.loads(row["allowed_prefixes_json"])),
                        source_channels=tuple(
                            DiscoverySourceChannel(c) for c in json.loads(row["source_categories_json"])
                        ),
                        required_accounting_bases=(
                            ("instrument",) if row["asset_class"] in ("fund", "etf", "fixed_income") else ("consolidated", "standalone")
                        ),
                        review_reference=str(row["review_reference"]),
                    )
            except Exception:
                return None
        return None

    def validate_candidate_url(
        self,
        *,
        symbol: str,
        exchange: str,
        isin: str,
        url: str,
    ) -> tuple[bool, str | None]:
        if not isinstance(url, str) or not 1 <= len(url) <= 4096 or re.search(r"[\x00-\x20\\]", url):
            return False, "Malformed or control-character URL rejected."
        try:
            parsed = urlsplit(url)
        except ValueError:
            return False, "Unparseable URL rejected."

        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https":
            return False, "Only HTTPS official document URLs are permitted."
        if parsed.username is not None or parsed.password is not None or parsed.port not in (None, 443):
            return False, "Credentials or non-standard ports are prohibited in document URLs."
        if not host or PRIVATE_HOST_RE.match(host) or host.endswith((".local", ".internal")):
            return False, "Private, loopback, or metadata hosts are blocked."
        if any(host == h or host.endswith(f".{h}") for h in FORBIDDEN_SCRAPE_HOSTS):
            return False, "Direct NSE/BSE exchange scraping is prohibited; use IndiaAPI instead."

        # Official rating agencies / regulatory bodies are permitted once identity is verified
        if host in APPROVED_REGULATORY_AND_RATING_HOSTS:
            return True, None

        policy = self.resolve_policy(symbol=symbol, exchange=exchange)
        if policy is None:
            return False, f"No server-approved issuer IR policy registered for {exchange}:{symbol}."
        if not _valid_isin(isin) or policy.isin != isin.strip().upper():
            return False, "Candidate ISIN does not match server-registered issuer identity."
        if host not in policy.approved_hosts:
            return False, f"Host '{host}' is not in approved official IR hosts for {symbol}."
        if policy.allowed_path_prefixes and not any(
            parsed.path.lower().startswith(prefix.lower()) for prefix in policy.allowed_path_prefixes
        ):
            return False, f"Path '{parsed.path}' is outside approved IR path prefixes for {symbol}."
        return True, None

    def evaluate_candidate(
        self,
        *,
        symbol: str,
        exchange: str,
        isin: str,
        url: str,
        identity_confirmed: bool,
        has_metric_conflict: bool = False,
        accounting_basis_ambiguous: bool = False,
        ocr_uncertain: bool = False,
        permission_resolved: bool = True,
    ) -> DocumentCandidateEvaluation:
        url_ok, url_err = self.validate_candidate_url(
            symbol=symbol, exchange=exchange, isin=isin, url=url
        )
        if not url_ok:
            return DocumentCandidateEvaluation(
                symbol=symbol.upper(),
                exchange=exchange.upper(),
                url=url,
                url_allowed=False,
                disposition=ReviewDisposition.BLOCKED_POLICY,
                reasons=(url_err or "URL policy rejected.",),
            )

        manual_reasons: list[str] = []
        if not identity_confirmed:
            manual_reasons.append("Uncertain security/issuer identity requires manual verification.")
        if has_metric_conflict:
            manual_reasons.append("Conflicting financial metric values require manual reconciliation.")
        if accounting_basis_ambiguous:
            manual_reasons.append("Ambiguous consolidated/standalone or duration basis requires review.")
        if ocr_uncertain:
            manual_reasons.append("OCR extraction uncertainty quarantined for manual review.")
        if not permission_resolved:
            manual_reasons.append("Unresolved licensing or retention permission requires admin review.")

        if manual_reasons:
            return DocumentCandidateEvaluation(
                symbol=symbol.upper(),
                exchange=exchange.upper(),
                url=url,
                url_allowed=True,
                disposition=ReviewDisposition.MANUAL_REVIEW_REQUIRED,
                reasons=tuple(manual_reasons),
            )

        return DocumentCandidateEvaluation(
            symbol=symbol.upper(),
            exchange=exchange.upper(),
            url=url,
            url_allowed=True,
            disposition=ReviewDisposition.ELIGIBLE_FOR_HUMAN_APPROVAL,
            reasons=("Candidate passed automated policy screening; human governance approval still required.",),
        )

    def build_discovery_plan(self, *, symbol: str, exchange: str) -> dict[str, Any]:
        """Return structured discovery routing plan for a security without spending live credits."""
        policy = self.resolve_policy(symbol=symbol, exchange=exchange)
        if policy is None:
            return {
                "symbol": symbol.upper(),
                "exchange": exchange.upper(),
                "policy_registered": False,
                "manual_review_required": True,
                "primary_structured_provider": "indianapi" if exchange.upper() in ("NSE", "BSE") else "manual_review",
                "direct_exchange_scraping_allowed": False,
                "channels": [],
                "approved_hosts": [],
                "requires_other_fiscal_year_flag": False,
            }
        return {
            "symbol": policy.symbol,
            "exchange": policy.exchange,
            "isin": policy.isin,
            "asset_class": policy.asset_class,
            "subtype": policy.subtype,
            "legal_name": policy.legal_name,
            "reporting_currency": policy.reporting_currency,
            "fiscal_year_end_month": policy.fiscal_year_end_month,
            "requires_other_fiscal_year_flag": policy.fiscal_year_end_month != 3,
            "policy_registered": True,
            "primary_structured_provider": policy.primary_structured_provider,
            "direct_exchange_scraping_allowed": False,
            "channels": [c.value for c in policy.source_channels],
            "approved_hosts": sorted(policy.approved_hosts),
            "required_accounting_bases": list(policy.required_accounting_bases),
            "review_reference": policy.review_reference,
            "v2_valuation_adapter_eligible": (
                policy.exchange == "NSE"
                and policy.reporting_currency == "INR"
                and policy.asset_class == "equity"
                and policy.subtype is None
            ),
        }
