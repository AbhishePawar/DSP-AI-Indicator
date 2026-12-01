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
        "metric_status_counts": counts,
        "evidence_class": "public_xbrl_statement_candidates",
        "authenticated_provider": False,
        "taxonomy_validated": False,
        "consolidation_verified": False,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
    }
