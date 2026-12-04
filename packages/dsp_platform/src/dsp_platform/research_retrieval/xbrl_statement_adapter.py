"""Research-only adapter for non-financial public XBRL statements."""

import math
from datetime import date
from decimal import Decimal, InvalidOperation

from financial import BalanceSheet
from financial import CashFlowStatement
from financial import CurrencyRef
from financial import IncomeStatement
from financial import FinancialStatements
from financial import FinancialPeriod, PeriodType
from financial.metadata import StatementMetadata, UnitScale

from dsp_platform.research_retrieval.xbrl_financial_statements import (
    extract_annual_statements,
)

from dsp_platform.research_retrieval.xbrl_accounting_integrity import (
    validate_statement,
)


class XbrlStatementError(ValueError):
    pass


def build_xbrl_financial_statements(
    source,
    *,
    ticker,
    fiscal_year,
):

    statement = extract_annual_statements(
        source,
        ticker=ticker,
        fiscal_year=fiscal_year,
    )

    if statement["business_type"] != "non_financial":

        raise XbrlStatementError(
            "Banking companies require a sector-specific adapter"
        )

    integrity = validate_statement(statement)

    if integrity["status"] != "pass":

        raise XbrlStatementError(
            "Accounting integrity requirements not satisfied"
        )

    metrics = statement["metrics"]
    currency = statement["currency"]
    supplemental = statement.get("supplemental_metrics", {})

    def supplemental_outflow(name):
        item = supplemental.get(name, {})
        if item.get("status") != "candidate":
            return None
        if (
            item.get("currency") != currency
            or item.get("unit_kind") != "money"
            or item.get("period_end") != statement["period_end"]
            or item.get("issuer_cik") != statement["issuer_cik"]
            or item.get("authorized_for_valuation") is not False
            or item.get("financial_evidence_verified") is not False
        ):
            raise XbrlStatementError(f"Invalid supplemental evidence: {name}")
        try:
            value = Decimal(item["value"])
        except (KeyError, TypeError, InvalidOperation):
            raise XbrlStatementError(f"Invalid supplemental amount: {name}") from None
        if not value.is_finite() or value < 0:
            raise XbrlStatementError(f"Invalid supplemental outflow: {name}")
        result = float(value)
        if not math.isfinite(result):
            raise XbrlStatementError(f"Non-finite supplemental amount: {name}")
        return result

    def number(name, *, kind="money"):

        item = metrics.get(name, {})

        if item.get("status") != "candidate":
            return None

        expected_currency = (
            None if kind == "shares" else currency
        )

        if (
            item.get("unit_kind") != kind
            or item.get("currency") != expected_currency
        ):

            raise XbrlStatementError(
                f"Invalid currency or unit: {name}"
            )

        try:

            value = Decimal(item["value"])

        except (KeyError, TypeError, InvalidOperation):

            raise XbrlStatementError(
                f"Invalid numeric metric: {name}"
            ) from None

        if not value.is_finite():

            raise XbrlStatementError(
                f"Non-finite metric: {name}"
            )

        return float(value)

    period_end = date.fromisoformat(
        statement["period_end"]
    )

    currency_ref = CurrencyRef.parse(currency)

    return FinancialStatements(
        period=FinancialPeriod(
            period_type=PeriodType("annual"),
            period_end=period_end,
            fiscal_year=fiscal_year,
            currency=currency_ref,
            source="public_sec_xbrl_candidate",
        ),
        income_statement=IncomeStatement(
            revenue=number("revenue"),
            net_income=number("net_income"),
            ebit=number("operating_profit"),
            eps=number(
                "basic_eps",
                kind="per_share",
            ),
            diluted_eps=number(
                "diluted_eps",
                kind="per_share",
            ),
        ),
        balance_sheet=BalanceSheet(
            total_assets=number("total_assets"),
            total_liabilities=number("total_liabilities"),
            equity=number("total_equity"),
            total_equity=number("total_equity"),
            current_assets=number("current_assets"),
            current_liabilities=number("current_liabilities"),
            cash=number("cash_and_equivalents"),
            goodwill=number("goodwill"),
        ),
        cash_flow=CashFlowStatement(
            operating_cash_flow=number(
                "operating_cash_flow"
            ),
            investing_cash_flow=number(
                "investing_cash_flow"
            ),
            financing_cash_flow=number(
                "financing_cash_flow"
            ),
            capex=supplemental_outflow("capital_expenditure"),
            dividends_paid=supplemental_outflow("dividends_paid"),
            # Let the existing engine derive FCF; never label it reported.
            free_cash_flow=None,
        ),
        statement_metadata=StatementMetadata(
            unit_scale=UnitScale.ACTUAL,
            currency=currency_ref,
            source=statement["source_url"],
            notes=(
                "Historical public XBRL research candidates. "
                "Original reporting currency preserved. "
                "Accounting equations reconciled. "
                "CapEx includes PPE and intangible purchases. "
                "Calculated FCF is OCF less absolute CapEx, not valuation-ready FCFF. "
                "Full taxonomy and consolidation verification pending. "
                "Not authorized for production valuation."
            ),
        ),
    )
