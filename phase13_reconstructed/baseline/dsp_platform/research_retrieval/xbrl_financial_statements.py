"""Source-bound annual financial statement candidate extraction."""

from collections import Counter
from decimal import Decimal

from dsp_platform.research_retrieval.xbrl_fact_selection import (
    select_annual_fact,
)


ISSUERS = {
    "INFY": {
        "cik": "0001067491",
        "isin": "INE009A01021",
        "currency": "USD",
        "accounting_basis": "IFRS",
        "business_type": "non_financial",
        "namespace": (
            "https://xbrl.ifrs.org/taxonomy/"
            "2025-03-27/ifrs-full"
        ),
        "source_hash": (
            "d9f02c5257f5b8d3ee9413c8031c896b4"
            "aed52c5945a908854e63099d16dc1f4"
        ),
        "source_url": (
            "https://www.sec.gov/Archives/edgar/data/"
            "1067491/000119312526270520/infy-20260331.htm"
        ),
        "metrics": {
            "total_assets": ("Assets", "instant", "money"),
            "total_liabilities": ("Liabilities", "instant", "money"),
            "total_equity": ("Equity", "instant", "money"),
            "parent_equity": (
                "EquityAttributableToOwnersOfParent",
                "instant", "money",
            ),
            "revenue": (
                "RevenueFromContractsWithCustomers",
                "duration", "money",
            ),
            "net_income": ("ProfitLoss", "duration", "money"),
            "parent_income": (
                "ProfitLossAttributableToOwnersOfParent",
                "duration", "money",
            ),
            "operating_profit": (
                "ProfitLossFromOperatingActivities",
                "duration", "money",
            ),
            "operating_cash_flow": (
                "CashFlowsFromUsedInOperatingActivities",
                "duration", "money",
            ),
            "investing_cash_flow": (
                "CashFlowsFromUsedInInvestingActivities",
                "duration", "money",
            ),
            "financing_cash_flow": (
                "CashFlowsFromUsedInFinancingActivities",
                "duration", "money",
            ),
            "current_assets": (
                "CurrentAssets", "instant", "money",
            ),
            "current_liabilities": (
                "CurrentLiabilities", "instant", "money",
            ),
            "goodwill": ("Goodwill", "instant", "money"),
            "cash_and_equivalents": (
                "CashAndCashEquivalents",
                "instant", "money",
            ),
            "outstanding_shares": (
                "NumberOfSharesOutstanding",
                "instant", "shares",
            ),
            "basic_eps": (
                "BasicEarningsLossPerShare",
                "duration", "per_share",
            ),
            "diluted_eps": (
                "DilutedEarningsLossPerShare",
                "duration", "per_share",
            ),
        },
    },
    "HDFCBANK": {
        "cik": "0001144967",
        "isin": "INE040A01034",
        "currency": "INR",
        "accounting_basis": "US_GAAP",
        "business_type": "bank",
        "namespace": "http://fasb.org/us-gaap/2025",
        "source_hash": (
            "eb9da406e4d4e454cec8703a9b7021a2c"
            "5e88319a68d416ee70ebc25595d3d0c"
        ),
        "source_url": (
            "https://www.sec.gov/Archives/edgar/data/"
            "1144967/000119312526322004/d88195d20f.htm"
        ),
        "metrics": {
            "total_assets": ("Assets", "instant", "money"),
            "total_liabilities": ("Liabilities", "instant", "money"),
            "total_equity": (
                "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
                "instant", "money",
            ),
            "parent_equity": (
                "StockholdersEquity",
                "instant", "money",
            ),
            "deposits": ("Deposits", "instant", "money"),
            "net_income": ("ProfitLoss", "duration", "money"),
            "parent_income": (
                "NetIncomeLoss", "duration", "money",
            ),
            "interest_income": (
                "InterestAndDividendIncomeOperating",
                "duration", "money",
            ),
            "interest_expense": (
                "InterestExpenseOperating",
                "duration", "money",
            ),
            "net_interest_income": (
                "InterestIncomeExpenseNet",
                "duration", "money",
            ),
            "operating_cash_flow": (
                "NetCashProvidedByUsedInOperatingActivities",
                "duration", "money",
            ),
            "investing_cash_flow": (
                "NetCashProvidedByUsedInInvestingActivities",
                "duration", "money",
            ),
            "financing_cash_flow": (
                "NetCashProvidedByUsedInFinancingActivities",
                "duration", "money",
            ),
            "goodwill": ("Goodwill", "instant", "money"),
            "cash_and_equivalents": (
                "CashAndCashEquivalentsAtCarryingValue",
                "instant", "money",
            ),
            "outstanding_shares": (
                "CommonStockSharesOutstanding",
                "instant", "shares",
            ),
            "basic_eps": (
                "EarningsPerShareBasic",
                "duration", "per_share",
            ),
            "diluted_eps": (
                "EarningsPerShareDiluted",
                "duration", "per_share",
            ),
        },
    },
}



# Additional issuer-specific research candidates.
# Existing core metric contracts remain unchanged.

SUPPLEMENTAL_METRICS = {
    "INFY": {
        "capital_expenditure": (
            "PurchaseOfPropertyPlantAndEquipmentAndIntangiblesClassifiedAsInvestingActivities",
            "duration", "money",
        ),
        "lease_liabilities": (
            "LeaseLiabilities",
            "instant", "money",
        ),
        "current_lease_liabilities": (
            "CurrentLeaseLiabilities",
            "instant", "money",
        ),
        "noncurrent_lease_liabilities": (
            "NoncurrentLeaseLiabilities",
            "instant", "money",
        ),
        "lease_principal_payments": (
            "PaymentsOfLeaseLiabilitiesClassifiedAsFinancingActivities",
            "duration", "money",
        ),
        "restricted_cash": (
            "RestrictedCashAndCashEquivalents",
            "instant", "money",
        ),
        "current_investments": (
            "CurrentInvestments",
            "instant", "money",
        ),
        "dividends_paid": (
            "DividendsPaidClassifiedAsFinancingActivities",
            "duration", "money",
        ),
        "share_buyback_payments": (
            "PaymentsToAcquireOrRedeemEntitysShares",
            "duration", "money",
        ),
    },
    "HDFCBANK": {
        "cash_including_restricted_cash": (
            "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
            "instant", "money",
        ),
        "financing_receivables_before_allowances": (
            "FinancingReceivableBeforeAllowanceForCreditLossAndFee",
            "instant", "money",
        ),
        "financing_receivable_credit_loss_allowance": (
            "FinancingReceivableAllowanceForCreditLosses",
            "instant", "money",
        ),
        "loan_loss_provision_expense": (
            "ProvisionForLoanLossesExpensed",
            "duration", "money",
        ),
    },
}


# Exact issuer-specific namespace from pinned FY2026 filing evidence.
SUPPLEMENTAL_NAMESPACES = {
    ("INFY", "capital_expenditure"): 'http://www.infosys.com/20260331',
}


def _derive_reported_free_cash_flow(operating, capex):

    result = {
        "status": "missing",
        "value": None,
        "currency": None,
        "unit_kind": "money",
        "methodology": "reported_operating_cash_flow_less_capex",
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
    }

    inputs = (operating, capex)

    if any(
        item.get("status") in {"conflict", "review_required"}
        for item in inputs
    ):
        return dict(result, status="review_required")

    if not all(
        item.get("status") == "candidate"
        for item in inputs
    ):
        return result

    if any(
        item.get("authorized_for_valuation") is not False
        for item in inputs
    ):
        return dict(result, status="review_required")

    if (
        not operating.get("currency")
        or operating.get("currency") != capex.get("currency")
        or operating.get("period_end") != capex.get("period_end")
        or operating.get("issuer_cik") != capex.get("issuer_cik")
        or any(
            item.get("unit_kind") != "money"
            for item in inputs
        )
    ):
        return dict(result, status="review_required")

    try:
        from decimal import localcontext

        with localcontext() as ctx:
            ctx.prec = 160

            ocf = Decimal(operating["value"])
            expenditure = Decimal(capex["value"])

            if (
                not ocf.is_finite()
                or not expenditure.is_finite()
                or expenditure < 0
            ):
                return dict(result, status="review_required")

            value = ocf - expenditure

    except (KeyError, ValueError, TypeError, ArithmeticError):
        return dict(result, status="review_required")

    return dict(
        result,
        status="candidate",
        value=str(value),
        currency=operating["currency"],
        period_end=operating["period_end"],
        issuer_cik=operating["issuer_cik"],
        source_metrics=[
            "operating_cash_flow",
            "capital_expenditure",
        ],
        input_evidence={
            "operating_cash_flow": operating,
            "capital_expenditure": capex,
        },
    )


def extract_annual_statements(source, *, ticker, fiscal_year):

    ticker = str(ticker).strip().upper()

    config = ISSUERS.get(ticker)

    if config is None:
        raise ValueError("Unsupported issuer")

    if fiscal_year not in {2024, 2025, 2026}:
        raise ValueError("Unsupported reporting period")

    if source.get("ticker") != ticker:
        raise ValueError("Ticker mismatch")

    if source.get("issuer_cik") != config["cik"]:
        raise ValueError("Issuer mismatch")

    if source.get("source_hash") != config["source_hash"]:
        raise ValueError("Source document mismatch")

    if source.get("source_url") != config["source_url"]:
        raise ValueError("Source URL mismatch")

    if source.get("authorized_for_valuation") is not False:
        raise ValueError("Unexpected evidence authorization")

    records = source.get("records")

    if not isinstance(records, list) or not records:
        raise ValueError("Missing normalized records")

    if len(records) != source.get("normalized_count"):
        raise ValueError("Normalized record count mismatch")

    metrics = {}

    for name, spec in config["metrics"].items():

        concept, period_type, unit_kind = spec

        metrics[name] = select_annual_fact(
            records,
            namespace=config["namespace"],
            concept=concept,
            issuer_cik=config["cik"],
            fiscal_year=fiscal_year,
            currency=config["currency"],
            period_type=period_type,
            unit_kind=unit_kind,
        )


    supplemental = {}

    for name, spec in SUPPLEMENTAL_METRICS.get(
        ticker, {}
    ).items():

        concept, period_type, unit_kind = spec

        supplemental[name] = select_annual_fact(
            records,
            namespace=SUPPLEMENTAL_NAMESPACES.get(
                (ticker, name), config["namespace"]
            ),
            concept=concept,
            issuer_cik=config["cik"],
            fiscal_year=fiscal_year,
            currency=config["currency"],
            period_type=period_type,
            unit_kind=unit_kind,
        )

    if config["business_type"] == "non_financial":

        supplemental["reported_free_cash_flow"] = (
            _derive_reported_free_cash_flow(
                metrics.get("operating_cash_flow", {}),
                supplemental.get("capital_expenditure", {}),
            )
        )

    counts = dict(Counter(
        metric["status"] for metric in metrics.values()
    ))

    return {
        "ticker": ticker,
        "exchange": "NSE",
        "isin": config["isin"],
        "issuer_cik": config["cik"],
        "currency": config["currency"],
        "accounting_basis": config["accounting_basis"],
        "business_type": config["business_type"],
        "fiscal_year": fiscal_year,
        "period_end": f"{fiscal_year}-03-31",
        "source_url": config["source_url"],
        "source_hash": config["source_hash"],
        "metrics": metrics,
        "supplemental_metrics": supplemental,
        "supplemental_metric_status_counts": dict(Counter(
            metric["status"]
            for metric in supplemental.values()
        )),
        "metric_status_counts": counts,
        "evidence_class": "public_xbrl_statement_candidates",
        "authenticated_provider": False,
        "taxonomy_validated": False,
        "consolidation_verified": False,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
    }
