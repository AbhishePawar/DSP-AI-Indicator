"""Unified historical public financial research service."""

from decimal import Decimal, InvalidOperation

from financial import FinancialEngine

from dsp_platform.research_retrieval.xbrl_financial_statements import (
    ISSUERS,
    SUPPLEMENTAL_METRICS,
    extract_annual_statements,
)

from dsp_platform.research_retrieval.xbrl_evidence_store import (
    XbrlEvidenceStore,
)

from dsp_platform.research_retrieval.xbrl_statement_adapter import (
    build_xbrl_financial_statements,
)

from dsp_platform.research_retrieval.xbrl_banking_analysis import (
    analyze_banking_history,
)


class PublicXbrlResearchError(ValueError):
    """Unsupported or unavailable public research request."""


def _supplemental_history(source, *, ticker, fiscal_year):
    """Compact source-bound research evidence, separate from canonical valuation."""
    issuer = ISSUERS[ticker]
    names = tuple(SUPPLEMENTAL_METRICS[ticker])
    if issuer["business_type"] == "non_financial":
        names += ("reported_free_cash_flow",)

    def summarize(item, name, year):
        status = item.get("status")
        if status not in {"candidate", "missing", "conflict", "review_required"}:
            raise PublicXbrlResearchError("Unexpected evidence status")
        if (item.get("authorized_for_valuation") is not False
                or item.get("financial_evidence_verified") is not False):
            raise PublicXbrlResearchError("Unexpected supplemental authority")
        value = None
        if status == "candidate":
            kind = "shares" if name == "outstanding_shares" else "money"
            currency = None if kind == "shares" else issuer["currency"]
            if (item.get("unit_kind") != kind or item.get("currency") != currency
                    or item.get("period_end") != f"{year}-03-31"
                    or item.get("issuer_cik") != issuer["cik"]):
                raise PublicXbrlResearchError("Supplemental evidence identity mismatch")
            try:
                amount = Decimal(item["value"])
            except (KeyError, TypeError, InvalidOperation):
                raise PublicXbrlResearchError("Invalid supplemental value") from None
            if not amount.is_finite():
                raise PublicXbrlResearchError("Non-finite supplemental value")
            if name != "reported_free_cash_flow" and amount < 0:
                raise PublicXbrlResearchError("Negative supplemental amount")
            value = str(amount)
        result = {
            "status": status,
            "value": value,
            "currency": None if name == "outstanding_shares" else issuer["currency"],
            "unit_kind": "shares" if name == "outstanding_shares" else "money",
            "period_end": f"{year}-03-31",
            "issuer_cik": issuer["cik"],
            "financial_evidence_verified": False,
            "authorized_for_valuation": False,
        }
        if name == "reported_free_cash_flow":
            result["methodology"] = "computed_ocf_minus_abs_capex"
            result["input_concepts"] = {
                key: {"concept": fact.get("concept"), "namespace": fact.get("namespace")}
                for key, fact in item.get("input_evidence", {}).items()
                if key in {"operating_cash_flow", "capital_expenditure"}
            }
        else:
            result["concept"] = item.get("concept")
            result["namespace"] = item.get("namespace")
            result["matching_fact_count"] = len(item.get("evidence", []))
        return result

    periods = []
    for year in (fiscal_year - 1, fiscal_year):
        statement = extract_annual_statements(source, ticker=ticker, fiscal_year=year)
        supplemental = statement["supplemental_metrics"]
        aliases = {
            "reported_free_cash_flow": "calculated_free_cash_flow",
            "share_buyback_payments": "share_acquisition_or_redemption_payments",
        }
        metrics = {
            aliases.get(name, name): summarize(supplemental[name], name, year)
            for name in names
        }
        core = {
            name: summarize(statement["metrics"][name], name, year)
            for name in ("cash_and_equivalents", "outstanding_shares")
        }
        periods.append({"fiscal_year": year, "period_end": statement["period_end"],
                        "metrics": metrics, "core_reference_metrics": core})
    return {
        "schema_version": 1,
        "source_url": issuer["source_url"],
        "source_hash": issuer["source_hash"],
        "currency": issuer["currency"],
        "unit_scale": "actual",
        "evidence_class": "historical_public_xbrl_candidates",
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
        "periods": periods,
        "limitations": [
            "Lease liabilities are separate from conventional borrowings.",
            "Restricted cash is not unrestricted cash or available net cash.",
            "Share acquisition or redemption payments are not confirmed buybacks.",
            "Historical outstanding shares are not current market share counts.",
            "Calculated free cash flow is not valuation-ready FCFF.",
            "Bank credit-loss allowance and provision are not NPA ratios.",
        ],
    }


class PublicXbrlResearchService:

    def __init__(self, storage):

        self._evidence = XbrlEvidenceStore(storage)

    def supported_issuers(self):

        return tuple(sorted(ISSUERS))

    def analyze(
        self,
        ticker,
        *,
        exchange,
        fiscal_year,
    ):

        if not isinstance(ticker, str):
            raise PublicXbrlResearchError(
                "Invalid ticker"
            )

        if not isinstance(exchange, str):
            raise PublicXbrlResearchError(
                "Invalid exchange"
            )

        ticker = ticker.strip().upper()

        exchange = exchange.strip().upper()

        if exchange != "NSE":
            raise PublicXbrlResearchError(
                "Unsupported exchange"
            )

        if (
            type(fiscal_year) is not int
            or fiscal_year != 2026
        ):
            raise PublicXbrlResearchError(
                "Unsupported historical research period"
            )

        issuer = ISSUERS.get(ticker)

        if issuer is None:
            raise PublicXbrlResearchError(
                "Unsupported public filing issuer"
            )

        source = self._evidence.load_normalized_source(
            ticker
        )

        if issuer["business_type"] == "bank":

            payload = analyze_banking_history(
                source,
                ticker=ticker,
                fiscal_year=fiscal_year,
            )

            mode = "banking_historical_analysis"

        elif issuer["business_type"] == "non_financial":

            statements = tuple(
                build_xbrl_financial_statements(
                    source,
                    ticker=ticker,
                    fiscal_year=year,
                )
                for year in (
                    fiscal_year - 1,
                    fiscal_year,
                )
            )

            analysis = FinancialEngine().analyze_financials(
                statements
            )

            payload = analysis.to_dict()

            mode = "canonical_financial_analysis"

        else:
            raise PublicXbrlResearchError(
                "Unsupported analytical methodology"
            )

        return {
            "ticker": ticker,
            "exchange": exchange,
            "isin": issuer["isin"],
            "fiscal_year": fiscal_year,
            "periods": [
                fiscal_year - 1,
                fiscal_year,
            ],
            "currency": issuer["currency"],
            "accounting_basis": issuer["accounting_basis"],
            "business_type": issuer["business_type"],
            "analysis_mode": mode,
            "source_url": issuer["source_url"],
            "source_hash": issuer["source_hash"],
            "evidence_class": "historical_public_xbrl_research",
            "authenticated_provider": False,
            "taxonomy_validated": False,
            "financial_evidence_verified": False,
            "authorized_for_valuation": False,
            "limitations": [
                "Historical public regulatory filing candidates.",
                "Pinned source integrity verified.",
                "Full taxonomy and consolidation validation pending.",
                "Current market prices and corporate actions unavailable.",
                "Not authorized for investment recommendations.",
            ],
            "analysis": payload,
            "supplemental_evidence": _supplemental_history(
                source, ticker=ticker, fiscal_year=fiscal_year,
            ),
        }
