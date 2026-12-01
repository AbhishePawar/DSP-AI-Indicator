"""Research-only adapter for non-financial public XBRL statements."""

from datetime import date
from decimal import Decimal, InvalidOperation

from financial.balance_sheet import BalanceSheet
from financial.cash_flow import CashFlowStatement
from financial.currency import CurrencyRef
from financial.income_statement import IncomeStatement
from financial.models import FinancialStatements
from financial.period import FinancialPeriod, PeriodType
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
                "Full taxonomy and consolidation verification pending. "
                "Not authorized for production valuation."
            ),
        ),
    )
