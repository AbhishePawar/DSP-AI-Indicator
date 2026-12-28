"""Normalize structured research candidates without
changing their reported financial context.
"""

from dataclasses import dataclass
from collections.abc import Mapping
from datetime import date
from decimal import Decimal, InvalidOperation
from types import MappingProxyType
import re


IFRS_CONCEPTS = {
    "RevenueFromContractsWithCustomers": "revenue",
    "Revenue": "revenue",
    "ProfitLoss": "net_profit",
    "ProfitLossAttributableToOwnersOfParent":
        "net_profit_attributable_to_owners",
    "Assets": "total_assets",
    "Liabilities": "total_liabilities",
    "Equity": "equity",
    "CashFlowsFromUsedInOperatingActivities":
        "operating_cash_flow",
    "CashFlowsFromUsedInInvestingActivities":
        "investing_cash_flow",
    "CashFlowsFromUsedInFinancingActivities":
        "financing_cash_flow",
    "NumberOfSharesOutstanding":
        "outstanding_shares",
}

US_GAAP_CONCEPTS = {
    "Assets": "total_assets",
    "Liabilities": "total_liabilities",
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest":
        "equity",
    "StockholdersEquity":
        "shareholders_equity",
    "NetIncomeLoss":
        "net_profit_attributable_to_owners",
    "ProfitLoss": "net_profit",
    "Deposits": "deposits",
    "InterestIncomeExpenseNet":
        "net_interest_income",
    "NetCashProvidedByUsedInOperatingActivities":
        "operating_cash_flow",
    "NetCashProvidedByUsedInInvestingActivities":
        "investing_cash_flow",
    "NetCashProvidedByUsedInFinancingActivities":
        "financing_cash_flow",
    "CommonStockSharesOutstanding":
        "outstanding_shares",
}

TAXONOMIES = MappingProxyType({
    "ifrs-full": MappingProxyType(IFRS_CONCEPTS),
    "us-gaap": MappingProxyType(US_GAAP_CONCEPTS),
    "dei": MappingProxyType({
        "EntityCommonStockSharesOutstanding":
            "outstanding_shares",
    }),
})

POINT_IN_TIME = {
    "total_assets",
    "total_liabilities",
    "equity",
    "shareholders_equity",
    "deposits",
    "outstanding_shares",
}


@dataclass(frozen=True, slots=True)
class StructuredCandidate:

    symbol: str
    metric: str
    value: Decimal
    unit: str
    taxonomy: str
    original_concept: str
    period_start: date | None
    period_end: date
    source_url: str
    document_sha256: str
    accession: str
    filed: date
    accounting_basis: str = "unknown"
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False


def normalize_sec_facts(
    dataset,
    *,
    symbol,
    period_end,
    period_start,
):

    if (
        not isinstance(dataset, Mapping)
        or type(period_end) is not date
        or type(period_start) is not date
        or period_start >= period_end
        or not isinstance(symbol, str)
        or not re.fullmatch(
            r"[A-Z0-9.&_-]{1,40}", symbol
        )
    ):

        raise ValueError("Invalid SEC request")

    if dataset.get("ticker") != symbol:

        raise ValueError("SEC identity mismatch")

    source = dataset.get("source_url", "")
    digest = dataset.get("content_hash", "")
    filing = dataset.get("filing", {})
    facts = dataset.get("facts", [])

    if (
        not re.fullmatch(
            r"https://data\.sec\.gov/api/xbrl/"
            r"companyfacts/CIK\d{10}\.json",
            source,
        )
        or not re.fullmatch(
            r"[0-9a-f]{64}", digest
        )
        or not isinstance(facts, (list, tuple))
        or len(facts) > 10000
        or not isinstance(filing, Mapping)
        or filing.get("form") != "20-F"
        or str(filing.get("period_end"))
            != period_end.isoformat()
    ):

        raise ValueError("Invalid SEC evidence")

    accession = filing.get("accession")

    if (
        not isinstance(accession, str)
        or not re.fullmatch(
            r"\d{10}-\d{2}-\d{6}",
            accession,
        )
    ):

        raise ValueError("Invalid filing accession")

    filed = date.fromisoformat(
        str(filing["filed"])
    )

    if filed < period_end:

        raise ValueError("Invalid filing date")

    candidates = []

    for fact in facts:

        if not isinstance(fact, Mapping):

            continue

        taxonomy = fact.get("taxonomy")
        concept = fact.get("concept")

        metric = TAXONOMIES.get(
            taxonomy, {}
        ).get(concept)

        if metric is None:

            continue

        if (
            str(fact.get("end"))
                != period_end.isoformat()
            or fact.get("accession") != accession
            or str(fact.get("filed"))
                != filed.isoformat()
        ):

            continue

        start = fact.get("start")

        if metric in POINT_IN_TIME:

            if start is not None:

                continue

            start_date = None

        else:

            if str(start) != period_start.isoformat():

                continue

            start_date = period_start

        unit = fact.get("unit", "")

        if metric == "outstanding_shares":

            if unit != "shares":

                continue

        elif not isinstance(
            unit, str
        ) or not re.fullmatch(
            r"[A-Z]{3}", unit
        ):

            continue

        try:

            raw_value = fact["value"]

            if isinstance(raw_value, bool):

                continue

            value = Decimal(str(raw_value))

        except (
            KeyError,
            ValueError,
            InvalidOperation,
        ):

            continue

        if not value.is_finite():

            continue

        if metric == "outstanding_shares":

            if (
                value <= 0
                or value != value.to_integral_value()
            ):

                continue

        candidates.append(
            StructuredCandidate(
                symbol=symbol,
                metric=metric,
                value=value,
                unit=unit,
                taxonomy=taxonomy,
                original_concept=concept,
                period_start=start_date,
                period_end=period_end,
                source_url=source,
                document_sha256=digest,
                accession=accession,
                filed=filed,
            )
        )

    return tuple(candidates)


def structured_coverage(candidates):

    groups = {}

    for item in candidates:

        if not isinstance(
            item, StructuredCandidate
        ):

            raise ValueError("Invalid candidate")

        if (
            item.financial_metrics_verified
            or item.authorized_for_valuation
            or not item.value.is_finite()
        ):

            raise ValueError("Invalid authorization")

        key = (
            item.symbol,
            item.metric,
            item.unit,
            item.taxonomy,
            item.accounting_basis,
            item.period_start,
            item.period_end,
        )

        groups.setdefault(
            key, []
        ).append(item)

    result = []

    for key, items in groups.items():

        values = {
            item.value
            for item in items
        }

        conflict = len(values) != 1

        result.append({
            "context": key,
            "status": (
                "conflicting"
                if conflict
                else "candidate"
            ),
            "value": (
                None
                if conflict
                else next(iter(values))
            ),
            "evidence": tuple(items),
            "financial_metrics_verified": False,
            "authorized_for_valuation": False,
        })

    return tuple(result)


def amfi_record_rows(dataset):

    if not isinstance(dataset, Mapping):

        raise ValueError("Invalid AMFI dataset")

    records = dataset.get("records")

    if isinstance(records, Mapping):

        records = tuple(records.values())

    elif isinstance(records, (tuple, list)):

        records = tuple(records)

    else:

        raise ValueError("Unsupported AMFI records")

    if len(records) > 100000:

        raise ValueError("AMFI record limit exceeded")

    if any(
        not isinstance(item, Mapping)
        for item in records
    ):

        raise ValueError(
            "Invalid AMFI record structure"
        )

    return records
