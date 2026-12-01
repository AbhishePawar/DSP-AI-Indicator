"""Accounting consistency checks for public statement candidates."""

from decimal import Decimal, localcontext


def rounding_bound(metric):

    bounds = []

    for evidence in metric.get("evidence", []):

        decimals = evidence.get("decimals")

        if decimals == "INF":

            bounds.append(Decimal(0))
            continue

        if not isinstance(decimals, str):
            continue

        exponent = int(decimals)

        if not -18 <= exponent <= 18:
            raise ValueError("Unsupported rounding precision")

        bounds.append(
            Decimal("0.5") * Decimal(10) ** (-exponent)
        )

    if not bounds:
        raise ValueError("Unknown rounding precision")

    return min(bounds)


def check_equation(metrics, *, terms, currency):

    selected = []

    for name, coefficient in terms:

        metric = metrics.get(name, {})

        if metric.get("status") != "candidate":

            return {
                "status": "insufficient_evidence",
                "missing_metric": name,
            }

        if (
            metric.get("currency") != currency
            or metric.get("unit_kind") != "money"
        ):

            return {
                "status": "fail",
                "reason": "currency_or_unit_mismatch",
            }

        selected.append((metric, coefficient))

    try:

        values = [
            Decimal(metric["value"])
            for metric, _ in selected
        ]

        if not all(v.is_finite() for v in values):

            return {
                "status": "fail",
                "reason": "non_finite_value",
            }

        with localcontext() as ctx:

            ctx.prec = 160

            difference = sum(
                Decimal(coefficient) * value
                for value, (_, coefficient)
                in zip(values, selected)
            )

            tolerance = sum(
                abs(Decimal(coefficient)) * rounding_bound(metric)
                for metric, coefficient in selected
            )

    except (KeyError, ValueError, ArithmeticError):

        return {
            "status": "review_required",
            "reason": "invalid_value_or_precision",
        }

    return {
        "status": (
            "pass" if abs(difference) <= tolerance else "fail"
        ),
        "difference": str(difference),
        "rounding_tolerance": str(tolerance),
        "currency": currency,
    }


def validate_statement(statement):

    metrics = statement["metrics"]
    currency = statement["currency"]

    checks = {}

    checks["balance_sheet"] = check_equation(
        metrics,
        currency=currency,
        terms=(
            ("total_assets", 1),
            ("total_liabilities", -1),
            ("total_equity", -1),
        ),
    )

    if statement["business_type"] == "bank":

        checks["net_interest_income"] = check_equation(
            metrics,
            currency=currency,
            terms=(
                ("interest_income", 1),
                ("interest_expense", -1),
                ("net_interest_income", -1),
            ),
        )

    constraints = {
        "total_assets": "positive",
        "total_liabilities": "nonnegative",
    }

    if statement["business_type"] == "bank":
        constraints["deposits"] = "nonnegative"
        constraints["interest_expense"] = "nonnegative"

    for name, constraint in constraints.items():

        metric = metrics.get(name, {})

        if metric.get("status") != "candidate":
            continue

        try:
            value = Decimal(metric["value"])

            valid = (
                value.is_finite()
                and metric.get("currency") == currency
                and metric.get("unit_kind") == "money"
                and (
                    value > 0
                    if constraint == "positive"
                    else value >= 0
                )
            )

        except (KeyError, ValueError, TypeError, ArithmeticError):
            valid = False

        if not valid:

            checks[f"{name}_constraint"] = {
                "status": "fail",
                "reason": "invalid_financial_value",
            }

    statuses = {
        item["status"] for item in checks.values()
    }

    if "fail" in statuses:
        status = "fail"

    elif statuses == {"pass"}:
        status = "pass"

    else:
        status = "incomplete"

    return {
        "ticker": statement["ticker"],
        "fiscal_year": statement["fiscal_year"],
        "status": status,
        "checks": checks,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
    }
