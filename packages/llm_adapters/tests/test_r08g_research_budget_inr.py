from contextlib import contextmanager
from dataclasses import replace
from datetime import datetime, timezone, timedelta

import pytest

from llm_adapters.model_catalog import DEFAULT_CATALOG

from llm_adapters.research_budget_inr import (
    INRBudgetLimits,
    INRResearchBudgetLedger,
    convert_reservation,
    estimate_inr_reservation,
    rupees_to_microinr,
    LOCK_SQL,
    SCHEMA_SQL,
)


class DB:

    def __init__(self):

        self.rows = []
        self.fail = False
        self.locked = False

    @contextmanager
    def transaction(self):

        if self.fail:
            raise RuntimeError("unavailable")

        before = list(self.rows)

        try:

            yield self

        except Exception:

            self.rows = before
            raise

    def execute(self, sql, params=None):

        if sql == LOCK_SQL:
            self.locked = True
            return

        assert self.locked

        keys = (
            "reservation_id",
            "operation_id",
            "provider",
            "day_key",
            "month_key",
            "reserved_microinr",
            "original_microusd",
            "usd_inr_rate",
            "buffer_percent",
        )

        self.rows.append(dict(zip(keys, params)))

    def fetchall(self, sql, params):

        assert self.locked

        field = sql.split("WHERE ")[1].split("=")[0]

        matches = [
            row for row in self.rows
            if row[field] == params[0]
        ]

        if "SUM(" in sql:

            return [{
                "total": sum(
                    row["reserved_microinr"]
                    for row in matches
                )
            }]

        return matches


def quote(amount=1000, rate="90", buffer="10"):

    # Synthetic FX rate; not a live market quote.

    return convert_reservation(
        amount,
        usd_inr_rate=rate,
        buffer_percent=buffer,
        exchange_rate_reviewed=True,
    )


def setup(daily=1, monthly=10, operation=1):

    db = DB()

    clock = [
        datetime(
            2026, 12, 11, 18, 29,
            tzinfo=timezone.utc,
        )
    ]

    ledger = INRResearchBudgetLedger(
        db,
        INRBudgetLimits.from_rupees(
            daily, monthly, operation
        ),
        clock=lambda: clock[0],
    )

    return db, ledger, clock


def reserve(
    ledger,
    rid="r1",
    oid="o1",
    amount=None,
):

    return ledger.reserve(
        rid, oid, "openai",
        amount or quote(),
        authorized=True,
    )


def test_rupee_conversion():

    assert rupees_to_microinr("1") == 1000000

    assert rupees_to_microinr("0.01") == 10000


def test_fx_conversion():

    assert quote().reserved_microinr == 99000


def test_fx_buffer():

    assert quote(buffer="0").reserved_microinr == 90000


def test_budget_configuration():

    limits = INRBudgetLimits.from_rupees(
        50, 1000, 5
    )

    assert limits.daily_microinr == 50000000
    assert limits.monthly_microinr == 1000000000
    assert limits.operation_microinr == 5000000


def test_unreviewed_fx_rejected():

    with pytest.raises(ValueError):

        convert_reservation(
            1000,
            usd_inr_rate=90,
            buffer_percent=10,
        )


@pytest.mark.parametrize(
    "rate",
    [0, -1, "NaN", "Infinity", True],
)
def test_invalid_exchange_rate(rate):

    with pytest.raises(ValueError):

        quote(rate=rate)


@pytest.mark.parametrize(
    "buffer",
    [-1, 101, "NaN", True],
)
def test_invalid_buffer(buffer):

    with pytest.raises(ValueError):

        quote(buffer=buffer)


def test_reservation():

    db, ledger, clock = setup()

    assert reserve(ledger)

    assert db.rows[0]["reserved_microinr"] == 99000

    assert db.rows[0]["original_microusd"] == 1000

    assert db.rows[0]["usd_inr_rate"] == "90"


def test_duplicate():

    db, ledger, clock = setup()

    assert reserve(ledger)

    assert not reserve(ledger)


def test_ist_midnight():

    db, ledger, clock = setup()

    assert reserve(ledger)

    assert db.rows[0]["day_key"] == "2026-12-11"

    clock[0] += timedelta(minutes=1)

    assert reserve(ledger, rid="r2", oid="o2")

    assert db.rows[1]["day_key"] == "2026-12-12"


def test_ist_month_rollover():

    db, ledger, clock = setup(
        daily="0.10",
        monthly="0.10",
    )

    clock[0] = datetime(
        2026, 12, 31, 18, 29,
        tzinfo=timezone.utc,
    )

    assert reserve(ledger)

    clock[0] += timedelta(minutes=1)

    assert reserve(ledger, rid="r2", oid="o2")

    assert db.rows[1]["month_key"] == "2027-01"


def test_daily_limit():

    db, ledger, clock = setup(daily="0.10")

    assert reserve(ledger)

    assert not reserve(ledger, rid="r2", oid="o2")


def test_operation_limit():

    db, ledger, clock = setup(operation="0.10")

    assert reserve(ledger)

    assert not reserve(ledger, rid="r2")


def test_tampered_amount():

    db, ledger, clock = setup()

    invalid = replace(
        quote(),
        reserved_microinr=1,
    )

    assert not reserve(ledger, amount=invalid)


def test_database_failure():

    db, ledger, clock = setup()

    db.fail = True

    assert not reserve(ledger)


def test_inr_separate_from_usd():

    assert "dsp_research_budget_inr_v1" in SCHEMA_SQL


def test_additional_fees_included():

    out = estimate_inr_reservation(
        "openai:gpt-4o-mini",
        1000,
        500,
        reviewed_catalog=DEFAULT_CATALOG,
        usd_inr_rate="90",
        buffer_percent="10",
        additional_microusd=100,
        transport_limits_confirmed=True,
        exchange_rate_reviewed=True,
        additional_fees_reviewed=True,
    )

    assert out.original_microusd == 550

    assert out.reserved_microinr == 54450


def test_unreviewed_fees_blocked():

    with pytest.raises(ValueError):

        estimate_inr_reservation(
            "openai:gpt-4o-mini",
            1000,
            500,
            reviewed_catalog=DEFAULT_CATALOG,
            usd_inr_rate=90,
            buffer_percent=10,
            additional_microusd=0,
            transport_limits_confirmed=True,
            exchange_rate_reviewed=True,
        )
