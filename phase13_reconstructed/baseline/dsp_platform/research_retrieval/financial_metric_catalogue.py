"""Asset-specific financial metric rules.

The catalogue defines extraction candidates, not verified
financial facts or valuation permissions.
"""

from types import MappingProxyType

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricRule,
)


BS = "balance_sheet"

PL = "income_statement"

CF = "cash_flow"

FP = "fund_portfolio"

DIST = "distribution"

DISC = "instrument_disclosure"


def rule(
    metric,
    statement,
    *labels,
    schedule=None,
    value_type="monetary",
):

    return MetricRule(
        metric=metric,
        statement_type=statement,
        labels=tuple(labels),
        has_schedule=schedule,
        value_type=value_type,
    )


COMMON_BALANCE = (
    rule(
        "total_assets",
        BS,
        "Total assets",
        schedule=False,
    ),
    rule(
        "total_liabilities",
        BS,
        "Total liabilities",
        schedule=False,
    ),
    rule(
        "equity",
        BS,
        "Total equity",
        schedule=False,
    ),
    rule(
        "borrowings",
        BS,
        "Borrowings",
        "Total borrowings",
        schedule=None,
    ),
)


COMMON_INCOME = (
    rule(
        "revenue",
        PL,
        "Revenue from operations",
        "Revenue",
        schedule=None,
    ),
    rule(
        "profit_before_tax",
        PL,
        "Profit before tax",
        schedule=None,
    ),
    rule(
        "net_profit",
        PL,
        "Profit after tax",
        "Net profit for the year",
        "Profit for the year",
        schedule=False,
    ),
    rule(
        "net_profit_attributable_to_owners",
        PL,
        "Profit attributable to owners of the parent",
        "Consolidated Net Profit for the year attributable to the group",
        schedule=False,
    ),
    rule(
        "operating_expenses",
        PL,
        "Operating expenses",
        schedule=None,
    ),
)


COMMON_CASH_FLOW = (
    rule(
        'foreign_exchange_effect',
        CF,
        'Effect of fluctuation in foreign currency translation reserve',
        schedule=False,
    ),
    rule(
        "opening_cash",
        CF,
        "Cash and cash equivalents at the beginning of the year",
        schedule=False,
    ),
    rule(
        "net_increase_in_cash",
        CF,
        "Net increase in cash and cash equivalents",
        schedule=False,
    ),
    rule(
        "operating_cash_flow",
        CF,
        "Net cash generated from operating activities",
        "Net cash from operating activities",
        "Net cash flow from operating activities",
        "Net cash flows from operating activities",
        "Net cash provided by operating activities",
        "Net cash generated from / (used in) operating activities",
        schedule=False,
    ),
    rule(
        "investing_cash_flow",
        CF,
        "Net cash used in investing activities",
        "Net cash from investing activities",
        "Net cash flow from investing activities",
        "Net cash flow from / (used in) investing activities",
        "Net cash generated from / (used in) investing activities",
        schedule=False,
    ),
    rule(
        "financing_cash_flow",
        CF,
        "Net cash from financing activities",
        "Net cash used in financing activities",
        "Net cash flow used in financing activities",
        "Net cash flow from financing activities",
        "Net cash generated from / (used in) financing activities",
        schedule=False,
    ),
    rule(
        "fixed_asset_purchase_cash_flow",
        CF,
        "Purchase of fixed assets",
        "Purchase of property, plant and equipment",
        schedule=False,
    ),
    rule(
        "closing_cash",
        CF,
        "Cash and cash equivalents at the end of the year",
        "Cash and cash equivalents as at the end of the year",
        schedule=False,
    ),
)


EQUITY = (
    COMMON_BALANCE
    + COMMON_INCOME
    + COMMON_CASH_FLOW
)


BANK = (
    COMMON_BALANCE
    + (
    rule(
        'minority_profit',
        PL,
        'Less : Minority Interest',
        schedule=False,
    ),
        rule(
            "share_capital",
            BS,
            "Capital",
            schedule=True,
        ),
        rule(
            "reserves_and_surplus",
            BS,
            "Reserves and surplus",
            schedule=True,
        ),
        rule(
            "employee_stock_options",
            BS,
            "Employees stock options / units outstanding",
            schedule=True,
        ),
        rule(
            "minority_interest",
            BS,
            "Minority interest",
            schedule=True,
        ),
        rule(
            "other_liabilities",
            BS,
            "Other liabilities and provisions",
            schedule=True,
        ),
        rule(
            "policyholders_funds",
            BS,
            "Policyholders' funds",
            schedule=False,
        ),
        rule(
            "cash_with_rbi",
            BS,
            "Cash and balances with Reserve Bank of India",
            schedule=True,
        ),
        rule(
            "interbank_cash",
            BS,
            "Balances with banks and money at call and short notice",
            schedule=True,
        ),
        rule(
            "investments",
            BS,
            "Investments",
            schedule=True,
        ),
        rule(
            "fixed_assets",
            BS,
            "Fixed assets",
            schedule=True,
        ),
        rule(
            "other_assets",
            BS,
            "Other assets",
            schedule=True,
        ),
        rule(
            "deposits",
            BS,
            "Deposits",
            schedule=True,
        ),
        rule(
            "advances",
            BS,
            "Advances",
            schedule=True,
        ),
        rule(
            "interest_income",
            PL,
            "Interest earned",
            "Interest income",
            schedule=True,
        ),
        rule(
            "interest_expense",
            PL,
            "Interest expended",
            "Interest expense",
            schedule=True,
        ),
        rule(
            "other_income",
            PL,
            "Other income",
            schedule=True,
        ),
        rule(
            "operating_expenses",
            PL,
            "Operating expenses",
            schedule=True,
        ),
        rule(
            "provisions_and_contingencies",
            PL,
            "Provisions and contingencies",
            schedule=True,
        ),
        rule(
            "net_profit",
            PL,
            "Net profit for the year",
            schedule=False,
        ),
        rule(
            "net_profit_before_minority_interest",
            PL,
            "Consolidated Net Profit for the year before Minority Interest",
            schedule=False,
        ),
        rule(
            "net_profit_attributable_to_owners",
            PL,
            "Consolidated Net Profit for the year attributable to the group",
            schedule=False,
        ),
        rule(
            "gross_npa_ratio",
            DISC,
            "Gross NPA ratio",
            "Gross NPA (%)",
            schedule=False,
            value_type="percentage",
        ),
        rule(
            "net_npa_ratio",
            DISC,
            "Net NPA ratio",
            "Net NPA (%)",
            schedule=False,
            value_type="percentage",
        ),
        rule(
            "capital_adequacy_ratio",
            DISC,
            "Capital adequacy ratio",
            schedule=False,
            value_type="percentage",
        ),
    )
    + COMMON_CASH_FLOW
)


NBFC = (
    EQUITY
    + (
        rule(
            "aum",
            DISC,
            "Assets under management",
            schedule=False,
        ),
        rule(
            "interest_income",
            PL,
            "Interest income",
            schedule=None,
        ),
        rule(
            "interest_expense",
            PL,
            "Interest expense",
            schedule=None,
        ),
        rule(
            "gross_npa_ratio",
            DISC,
            "Gross NPA ratio",
            schedule=False,
            value_type="percentage",
        ),
        rule(
            "capital_adequacy_ratio",
            DISC,
            "Capital adequacy ratio",
            schedule=False,
            value_type="percentage",
        ),
    )
)


TRUST_COMMON = (
    EQUITY
    + (
        rule(
            "nav_per_unit",
            DISC,
            "NAV per unit",
            "Net asset value per unit",
            schedule=False,
            value_type="per_unit",
        ),
        rule(
            "distribution_per_unit",
            DIST,
            "Distribution per unit",
            schedule=False,
            value_type="per_unit",
        ),
        rule(
            "cash_flow_available_for_distribution",
            DIST,
            "Net distributable cash flows",
            "Net distributable cash flow",
            schedule=False,
        ),
        rule(
            "net_debt",
            DISC,
            "Net debt",
            schedule=False,
        ),
    )
)


REIT = (
    TRUST_COMMON
    + (
        rule(
            "rental_income",
            PL,
            "Rental income",
            "Income from rentals",
            schedule=None,
        ),
        rule(
            "net_operating_income",
            DISC,
            "Net operating income",
            schedule=False,
        ),
        rule(
            "occupancy",
            DISC,
            "Occupancy rate",
            schedule=False,
            value_type="percentage",
        ),
    )
)


INVIT = TRUST_COMMON


FUND = (
    rule(
        "nav",
        DISC,
        "Net asset value per unit",
        "NAV per unit",
        schedule=False,
        value_type="per_unit",
    ),
    rule(
        "aum",
        FP,
        "Net assets",
        "Assets under management",
        schedule=False,
    ),
    rule(
        "expense_ratio",
        DISC,
        "Total expense ratio",
        schedule=False,
        value_type="percentage",
    ),
)


ETF = (
    FUND
    + (
        rule(
            "tracking_error",
            DISC,
            "Tracking error",
            schedule=False,
            value_type="percentage",
        ),
    )
)


FIXED_INCOME = (
    rule(
        "coupon",
        DISC,
        "Coupon rate",
        schedule=False,
        value_type="percentage",
    ),
    rule(
        "yield",
        DISC,
        "Yield to maturity",
        schedule=False,
        value_type="percentage",
    ),
)


CATALOGUE = MappingProxyType({
    "equity": EQUITY,
    "bank": BANK,
    "nbfc": NBFC,
    "reit": REIT,
    "invit": INVIT,
    "fund": FUND,
    "etf": ETF,
    "fixed_income": FIXED_INCOME,
})


def select_metric_rules(
    asset_class,
    *,
    subtype=None,
    statement_type=None,
):

    if hasattr(asset_class, "value"):

        asset_class = asset_class.value

    if asset_class == "equity":

        if subtype not in (
            None, "bank", "nbfc",
            "reit", "invit",
        ):

            raise ValueError(
                "Unsupported equity subtype"
            )

        profile = subtype or "equity"

    elif asset_class == "fund":

        if subtype not in (
            None, "reit", "invit",
        ):

            raise ValueError(
                "Unsupported fund subtype"
            )

        profile = subtype or "fund"

    elif asset_class in (
        "etf", "fixed_income",
    ):

        if subtype is not None:

            raise ValueError(
                "Unsupported subtype"
            )

        profile = asset_class

    else:

        raise ValueError(
            "Unsupported asset class"
        )

    rules = CATALOGUE[profile]

    if len({
        item.metric for item in rules
    }) != len(rules):

        raise ValueError(
            "Duplicate catalogue metric"
        )

    if statement_type is not None:

        rules = tuple(
            item for item in rules
            if item.statement_type == statement_type
        )

    return rules
