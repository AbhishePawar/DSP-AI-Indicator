"""Evidence-preserving derived financial metrics.

Calculations remain candidates until their underlying
financial observations are independently verified.
"""

from dataclasses import dataclass
from decimal import Decimal, localcontext
from datetime import date

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricObservation,
)


@dataclass(frozen=True, slots=True)
class DerivedMetric:

    metric: str

    value: Decimal

    unit: str

    formula: str

    period_end: date

    accounting_basis: str

    inputs: tuple

    financial_metrics_verified: bool = False

    authorized_for_valuation: bool = False


@dataclass(frozen=True, slots=True)
class DerivationResult:

    metrics: tuple[DerivedMetric, ...]

    withheld: tuple[tuple[str, str], ...]

    authorized_for_valuation: bool = False


def derive_bank_metrics(
    observations,
    *,
    period_end,
    previous_period_end,
    accounting_basis,
    equity_components_reviewed=False,
    annual_period_reviewed=False,
):

    if (
        not isinstance(observations, tuple)
        or len(observations) > 4096
        or type(period_end) is not date
        or type(previous_period_end) is not date
        or previous_period_end >= period_end
        or accounting_basis not in (
            "standalone",
            "consolidated",
        )
    ):

        raise ValueError(
            "Invalid derivation context"
        )

    values = {}

    evidence = {}

    conflicts = set()

    identities = set()

    for item in observations:

        if not isinstance(
            item, MetricObservation
        ):

            raise ValueError(
                "Invalid observation"
            )

        if (
            item.accounting_basis
                != accounting_basis
            or item.period_end not in (
                period_end,
                previous_period_end,
            )
        ):

            continue

        identities.add((
            item.symbol,
            item.exchange,
            item.isin,
            item.normalized_unit,
        ))

        if (
            item.authorized_for_valuation
            or item.financial_metrics_verified
            or not isinstance(
                item.normalized_value,
                Decimal,
            )
            or not item.normalized_value.is_finite()
        ):

            raise ValueError(
                "Invalid candidate input"
            )

        if item.normalized_unit != "INR":

            continue

        key = (
            item.period_end,
            item.metric,
        )

        if (
            key in values
            and values[key]
                != item.normalized_value
        ):

            conflicts.add(key)

        values[key] = item.normalized_value

        evidence.setdefault(
            key, []
        ).append(item)

    if len({
        identity[:3]
        for identity in identities
    }) > 1:

        raise ValueError(
            "Mixed security identities"
        )

    for key in conflicts:

        values.pop(key, None)

        evidence.pop(key, None)

    results = []

    withheld = []

    def get(metric, period=period_end):

        key = (period, metric)

        if key not in values:

            raise KeyError(metric)

        return values[key]

    def record(
        metric,
        value,
        unit,
        formula,
        keys,
    ):

        if not value.is_finite():

            raise ValueError(
                "Non-finite calculation"
            )

        inputs = tuple(
            item
            for key in dict.fromkeys(keys)
            for item in evidence[key]
        )

        results.append(
            DerivedMetric(
                metric=metric,
                value=value,
                unit=unit,
                formula=formula,
                period_end=period_end,
                accounting_basis=accounting_basis,
                inputs=inputs,
            )
        )

    def compute(
        metric,
        required,
        formula,
        calculation,
        unit="INR",
    ):

        keys = tuple(
            (period_end, name)
            for name in required
        )

        try:

            inputs = [
                get(name)
                for name in required
            ]

            with localcontext() as ctx:

                ctx.prec = 40

                value = calculation(*inputs)

            record(
                metric,
                value,
                unit,
                formula,
                keys,
            )

        except KeyError:

            withheld.append(
                (metric, "missing_or_conflicting_inputs")
            )

        except ArithmeticError:

            withheld.append(
                (metric, "invalid_denominator")
            )

    def ratio(numerator, denominator):

        if denominator <= 0:

            raise ZeroDivisionError()

        return (
            numerator
            / denominator
            * Decimal("100")
        )

    compute(
        "net_interest_income",
        (
            "interest_income",
            "interest_expense",
        ),
        "interest_income - interest_expense",
        lambda income, expense:
            income - expense,
    )

    compute(
        "net_operating_income_before_provisions",
        (
            "interest_income",
            "interest_expense",
            "other_income",
            "operating_expenses",
        ),
        "interest_income - interest_expense "
        "+ other_income - operating_expenses",
        lambda income, expense, other, operating:
            income - expense + other - operating,
    )

    compute(
        "cost_to_income_ratio",
        (
            "interest_income",
            "interest_expense",
            "other_income",
            "operating_expenses",
        ),
        "operating_expenses / "
        "(interest_income - interest_expense "
        "+ other_income) * 100",
        lambda income, expense, other, operating:
            ratio(
                operating,
                income - expense + other,
            ),
        "%",
    )

    compute(
        "credit_to_deposit_ratio",
        (
            "advances",
            "deposits",
        ),
        "advances / deposits * 100",
        ratio,
        "%",
    )

    owner_components = (
        "share_capital",
        "reserves_and_surplus",
        "employee_stock_options",
    )

    total_components = (
        owner_components
        + ("minority_interest",)
        if accounting_basis == "consolidated"
        else owner_components
    )

    liability_components = (
        (
            "deposits",
            "borrowings",
            "other_liabilities",
            "policyholders_funds",
        )
        if accounting_basis == "consolidated"
        else (
            "deposits",
            "borrowings",
            "other_liabilities",
        )
    )

    def equity(period, components):

        if not equity_components_reviewed:

            raise ValueError(
                "equity_components_not_reviewed"
            )

        owner_equity = sum(
            (
                get(name, period)
                for name in components
            ),
            Decimal("0"),
        )

        total_equity = sum(
            (
                get(name, period)
                for name in total_components
            ),
            Decimal("0"),
        )

        liabilities = sum(
            (
                get(name, period)
                for name in liability_components
            ),
            Decimal("0"),
        )

        assets = get("total_assets", period)

        reported_total = get(
            "total_capital_and_liabilities",
            period,
        )

        if (
            assets != reported_total
            or total_equity + liabilities != assets
            or total_equity <= 0
            or liabilities < 0
        ):

            raise ValueError(
                "balance_sheet_components_do_not_reconcile"
            )

        keys = tuple(
            (period, name)
            for name in (
                total_components
                + liability_components
                + (
                    "total_assets",
                    "total_capital_and_liabilities",
                )
            )
        )

        return owner_equity, keys

    for metric, components in (
        ("shareholders_equity", owner_components),
        ("total_equity", total_components),
    ):

        try:

            value, keys = equity(
                period_end,
                components,
            )

            record(
                metric,
                value,
                "INR",
                " + ".join(components),
                keys,
            )

        except (KeyError, ValueError) as exc:

            withheld.append(
                (metric, str(exc))
            )

    try:

        value, keys = equity(
            period_end,
            total_components,
        )

        record(
            "total_liabilities",
            get("total_assets") - value,
            "INR",
            "total_assets - total_equity",
            keys,
        )

    except (KeyError, ValueError) as exc:

        withheld.append(
            ("total_liabilities", str(exc))
        )

    profit_metric = (
        "net_profit_attributable_to_owners"
        if accounting_basis == "consolidated"
        else "net_profit"
    )

    roa_profit_metric = (
        "net_profit_before_minority_interest"
        if accounting_basis == "consolidated"
        else "net_profit"
    )

    annual = (
        annual_period_reviewed is True
        and 365 <= (
            period_end - previous_period_end
        ).days <= 366
    )

    if not annual:

        withheld.extend((
            ("return_on_assets", "annual_period_not_reviewed"),
            ("return_on_equity", "annual_period_not_reviewed"),
        ))

    else:

        try:

            opening = get(
                "total_assets",
                previous_period_end,
            )

            closing = get("total_assets")

            if opening <= 0 or closing <= 0:

                raise ValueError(
                    "invalid_asset_balance"
                )

            record(
                "return_on_assets",
                ratio(
                    get(roa_profit_metric),
                    (opening + closing) / Decimal("2"),
                ),
                "%",
                f"{roa_profit_metric} / "
                "average_total_assets * 100",
                (
                    (period_end, roa_profit_metric),
                    (period_end, "total_assets"),
                    (previous_period_end, "total_assets"),
                ),
            )

        except (
            KeyError,
            ValueError,
            ArithmeticError,
        ) as exc:

            withheld.append(
                ("return_on_assets", str(exc))
            )

        try:

            opening, opening_keys = equity(
                previous_period_end,
                owner_components,
            )

            closing, closing_keys = equity(
                period_end,
                owner_components,
            )

            if opening <= 0 or closing <= 0:

                raise ValueError(
                    "invalid_equity_balance"
                )

            record(
                "return_on_equity",
                ratio(
                    get(profit_metric),
                    (opening + closing) / Decimal("2"),
                ),
                "%",
                f"{profit_metric} / "
                "average_shareholders_equity * 100",
                opening_keys
                + closing_keys
                + ((period_end, profit_metric),),
            )

        except (
            KeyError,
            ValueError,
            ArithmeticError,
        ) as exc:

            withheld.append(
                ("return_on_equity", str(exc))
            )

    return DerivationResult(
        metrics=tuple(results),
        withheld=tuple(withheld),
    )
