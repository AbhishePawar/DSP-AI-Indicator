"""Historical banking research from public XBRL candidates."""

from decimal import Decimal, localcontext

from dsp_platform.research_retrieval.xbrl_financial_statements import (
    extract_annual_statements,
)

from dsp_platform.research_retrieval.xbrl_accounting_integrity import (
    validate_statement,
)


class BankingEvidenceError(ValueError):
    pass


def analyze_banking_history(source, *, ticker, fiscal_year):

    if type(fiscal_year) is not int:
        raise BankingEvidenceError("Invalid fiscal year")

    previous, current = (
        extract_annual_statements(
            source,
            ticker=ticker,
            fiscal_year=year,
        )
        for year in (fiscal_year - 1, fiscal_year)
    )

    for statement in (previous, current):

        if statement["business_type"] != "bank":
            raise BankingEvidenceError("Banking issuer required")

        if validate_statement(statement)["status"] != "pass":
            raise BankingEvidenceError("Incomplete accounting evidence")

    if (
        previous["currency"] != current["currency"]
        or previous["accounting_basis"] != current["accounting_basis"]
        or previous["issuer_cik"] != current["issuer_cik"]
    ):
        raise BankingEvidenceError("Incompatible reporting periods")

    def value(statement, name, kind="money"):

        metric = statement["metrics"].get(name, {})

        if metric.get("status") != "candidate":
            return None

        currency = None if kind == "shares" else statement["currency"]

        if (
            metric.get("unit_kind") != kind
            or metric.get("currency") != currency
        ):
            raise BankingEvidenceError("Metric unit mismatch")

        number = Decimal(metric["value"])

        if not number.is_finite():
            raise BankingEvidenceError("Invalid numeric metric")

        return number

    def divide(numerator, denominator):

        if (
            numerator is None
            or denominator is None
            or denominator <= 0
        ):
            return None

        return numerator / denominator

    def average(name):

        a = value(previous, name)
        b = value(current, name)

        if a is None or b is None:
            return None

        if a <= 0 or b <= 0:
            return None

        return (a + b) / 2

    def growth(name):

        a = value(previous, name)
        b = value(current, name)

        if a is None or b is None or a <= 0:
            return None

        return (b - a) / a

    with localcontext() as ctx:

        ctx.prec = 40

        metrics = {
            "parent_roe": divide(
                value(current, "parent_income"),
                average("parent_equity"),
            ),
            "consolidated_roa": divide(
                value(current, "net_income"),
                average("total_assets"),
            ),
            "net_interest_income_growth": growth(
                "net_interest_income"
            ),
            "parent_income_growth": growth(
                "parent_income"
            ),
            "deposit_growth": growth("deposits"),
            "reported_book_value_per_share": divide(
                value(current, "parent_equity"),
                value(current, "outstanding_shares", "shares"),
            ),
            "goodwill_to_assets": divide(
                value(current, "goodwill"),
                value(current, "total_assets"),
            ),
        }

    return {
        "ticker": current["ticker"],
        "isin": current["isin"],
        "currency": current["currency"],
        "accounting_basis": current["accounting_basis"],
        "period_end": current["period_end"],
        "source_url": current["source_url"],
        "source_hash": current["source_hash"],
        "business_type": "bank",
        "evidence_class": "historical_public_banking_research",
        "metrics": {
            name: float(number) if number is not None else None
            for name, number in metrics.items()
        },
        "unavailable_metrics": [
            "net_interest_margin",
            "capital_adequacy_ratio",
            "gross_npa_ratio",
            "net_npa_ratio",
            "current_market_price",
            "current_shares_outstanding",
            "intrinsic_value",
        ],
        "limitations": [
            "Public financial candidates, not audited extraction approval.",
            "ROE uses parent income and average parent equity.",
            "ROA uses consolidated income and average total assets.",
            "Book value per share uses historical reported share count.",
            "No current share-class or corporate-action reconciliation.",
            "Industrial FCFF valuation is not applicable.",
        ],
        "financial_evidence_verified": False,
        "authenticated_provider": False,
        "authorized_for_valuation": False,
    }
