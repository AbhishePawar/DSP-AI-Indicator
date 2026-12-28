"""Conservative selection of normalized public XBRL fact candidates."""

from decimal import Decimal, InvalidOperation
from datetime import date
import re


ISO4217 = "http://www.xbrl.org/2003/iso4217"

XBRLI = "http://www.xbrl.org/2003/instance"


def expected_unit(currency, kind):

    monetary = {
        "namespace": ISO4217,
        "local_name": currency,
    }

    shares = {
        "namespace": XBRLI,
        "local_name": "shares",
    }

    if kind == "money":

        return {
            "measures": [monetary],
            "numerator": [],
            "denominator": [],
        }

    if kind == "shares":

        return {
            "measures": [shares],
            "numerator": [],
            "denominator": [],
        }

    if kind == "per_share":

        return {
            "measures": [],
            "numerator": [monetary],
            "denominator": [shares],
        }

    raise ValueError("Unsupported unit kind")


def select_annual_fact(
    records,
    *,
    namespace,
    concept,
    issuer_cik,
    fiscal_year,
    currency,
    period_type,
    unit_kind="money",
):

    if (
        type(fiscal_year) is not int
        or not 1900 <= fiscal_year <= 2100
    ):

        raise ValueError("Invalid fiscal year")

    if date(fiscal_year, 3, 31) > date.today():

        raise ValueError("Future fiscal year")

    if not isinstance(issuer_cik, str) or not re.fullmatch(
        r"[0-9]{10}", issuer_cik
    ):

        raise ValueError("Invalid issuer CIK")

    if not isinstance(currency, str) or not re.fullmatch(
        r"[A-Z]{3}", currency
    ):

        raise ValueError("Invalid currency")

    if period_type not in {"instant", "duration"}:

        raise ValueError("Invalid reporting period type")

    start = date(
        fiscal_year - 1, 4, 1
    ).isoformat()

    end = date(
        fiscal_year, 3, 31
    ).isoformat()

    unit = expected_unit(currency, unit_kind)

    candidates = []
    invalid = []

    for record in records:

        if record.get("concept_qname") != {
            "namespace": namespace,
            "local_name": concept,
        }:

            continue

        context = record.get("context", {})

        if (
            context.get("issuer") != issuer_cik
            or context.get("issuer_scheme")
            != "http://www.sec.gov/CIK"
        ):

            continue

        if (
            context.get("has_dimensions") is not False
            or context.get("has_segment_or_scenario") is not False
        ):

            continue

        if record.get("unit") != unit:

            continue

        if period_type == "instant":

            if (
                context.get("instant") != end
                or context.get("start_date") is not None
                or context.get("end_date") is not None
            ):

                continue

        else:

            if (
                context.get("start_date") != start
                or context.get("end_date") != end
                or context.get("instant") is not None
            ):

                continue

        try:

            raw_value = record["value"]

            if not isinstance(raw_value, str):

                raise ValueError("Invalid numeric type")

            if len(raw_value) > 128 or not re.fullmatch(
                r"[+-]?[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]{1,3})?",
                raw_value,
            ):

                raise ValueError("Invalid decimal representation")

            value = Decimal(raw_value)

            if len(value.as_tuple().digits) > 80:

                raise ValueError("Excessive numeric precision")

            if value and not -30 <= value.adjusted() <= 30:

                raise ValueError("Numeric magnitude out of range")

            if not value.is_finite():

                raise ValueError("Non-finite value")

            if unit_kind == "shares" and (
                value < 0
                or value != value.to_integral_value()
            ):

                raise ValueError("Invalid share count")

        except (
            KeyError,
            ValueError,
            TypeError,
            InvalidOperation,
        ):

            invalid.append(record)
            continue

        candidates.append((value, record))

    values = {value for value, _ in candidates}

    common = {
        "concept": concept,
        "namespace": namespace,
        "issuer_cik": issuer_cik,
        "period_end": end,
        "currency": (
            None if unit_kind == "shares" else currency
        ),
        "unit_kind": unit_kind,
        "evidence": [
            record for _, record in candidates
        ],
        "invalid_candidates": invalid,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
    }

    if invalid:

        return {
            **common,
            "status": "review_required",
            "value": None,
        }

    if not values:

        return {
            **common,
            "status": "missing",
            "value": None,
        }

    if len(values) > 1:

        return {
            **common,
            "status": "conflict",
            "value": None,
        }

    return {
        **common,
        "status": "candidate",
        "value": str(next(iter(values))),
    }
