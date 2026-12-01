"""Unified historical public financial research service."""

from financial import FinancialEngine

from dsp_platform.research_retrieval.xbrl_financial_statements import (
    ISSUERS,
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
        }
