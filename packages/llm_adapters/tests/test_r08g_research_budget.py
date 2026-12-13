from contextlib import contextmanager
from dataclasses import replace
from datetime import datetime, timezone, timedelta

import pytest

from llm_adapters.model_catalog import (
    DEFAULT_CATALOG,
    ModelPricing,
)

from llm_adapters.research_budget import (
    BudgetLimits,
    ResearchBudgetLedger,
    estimate_reservation,
    LOCK_SQL,
    SCHEMA_SQL,
)

IDENTITY = "openai:gpt-4o-mini"

NOW = datetime(
    2026, 12, 11,
    tzinfo=timezone.utc,
)


class FakeDatabase:

    def __init__(self):

        self.rows = []
        self.fail = False
        self.lock_seen = False

    @contextmanager
    def transaction(self):

        if self.fail:
            raise RuntimeError("database unavailable")

        before = list(self.rows)

        try:
            yield self

        except Exception:
            self.rows = before
            raise

    def execute(self, sql, params=None):

        if sql == LOCK_SQL:
            self.lock_seen = True
            return

        assert self.lock_seen

        rid, oid, provider, day, month, amount = params

        self.rows.append({
            "reservation_id": rid,
            "operation_id": oid,
            "provider": provider,
            "day_key": day,
            "month_key": month,
            "reserved_microusd": amount,
        })

    def fetchall(self, sql, params):

        assert self.lock_seen

        if "SUM(" in sql:

            field = sql.split("WHERE ")[1].split("=")[0]

            return [{
                "total": sum(
                    r["reserved_microusd"]
                    for r in self.rows
                    if r[field] == params[0]
                )
            }]

        return [
            r for r in self.rows
            if r["reservation_id"] == params[0]
        ]


def setup(daily=1000, monthly=5000, operation=500):

    db = FakeDatabase()

    clock = [NOW]

    ledger = ResearchBudgetLedger(
        db,
        BudgetLimits(daily, monthly, operation),
        clock=lambda: clock[0],
    )

    return db, ledger, clock


def reserve(
    ledger,
    rid="request-1",
    oid="operation-1",
    amount=100,
    provider="openai",
):

    return ledger.reserve(
        rid, oid, provider, amount,
        authorized=True,
    )


def estimate(
    identity=IDENTITY,
    input_cap=1000,
    output_cap=500,
    catalog=DEFAULT_CATALOG,
    confirmed=True,
):

    return estimate_reservation(
        identity,
        input_cap,
        output_cap,
        reviewed_catalog=catalog,
        transport_limits_confirmed=confirmed,
    )


def test_cost_reservation():

    # Synthetic pricing test using existing catalog.
    # 1000 * 0.15 + 500 * 0.60 = 450 micro-USD.

    assert estimate() == 450


def test_fractional_cost_rounds_up():

    assert estimate(
        input_cap=1,
        output_cap=1,
    ) == 1


def test_unknown_model_rejected():

    with pytest.raises(KeyError):

        estimate(identity="unknown:model")


def test_unreviewed_catalog_rejected():

    with pytest.raises(ValueError):

        estimate(catalog=None)


def test_transport_limits_required():

    with pytest.raises(ValueError):

        estimate(confirmed=False)


@pytest.mark.parametrize(
    "input_cap,output_cap",
    [
        (0, 100),
        (-1, 100),
        (True, 100),
        (100, 0),
        (100, 50000),
        (128000, 1000),
    ],
)
def test_invalid_token_limits(input_cap, output_cap):

    with pytest.raises(ValueError):

        estimate(
            input_cap=input_cap,
            output_cap=output_cap,
        )


@pytest.mark.parametrize(
    "price",
    [0, -1, float("nan"), float("inf")],
)
def test_invalid_pricing(price):

    model = replace(
        DEFAULT_CATALOG[IDENTITY],
        pricing=ModelPricing(price, 0.60),
    )

    with pytest.raises(ValueError):

        estimate(catalog={IDENTITY: model})


def test_reservation_success():

    db, ledger, clock = setup()

    assert reserve(ledger)
    assert len(db.rows) == 1
    assert db.lock_seen


def test_explicit_authorization_required():

    db, ledger, clock = setup()

    assert not ledger.reserve(
        "r1", "o1", "openai", 100
    )

    assert not db.rows


def test_duplicate_reservation():

    db, ledger, clock = setup()

    assert reserve(ledger)
    assert not reserve(ledger)
    assert len(db.rows) == 1


def test_operation_budget():

    db, ledger, clock = setup()

    assert reserve(ledger, amount=400)

    assert not reserve(
        ledger,
        rid="r2",
        amount=101,
    )


def test_daily_budget_across_providers():

    db, ledger, clock = setup(
        daily=500,
        operation=500,
    )

    assert reserve(
        ledger,
        amount=400,
    )

    assert not reserve(
        ledger,
        rid="r2",
        oid="o2",
        amount=101,
        provider="gemini",
    )


def test_monthly_budget():

    db, ledger, clock = setup(
        daily=1000,
        monthly=500,
        operation=500,
    )

    assert reserve(ledger, amount=400)

    clock[0] += timedelta(days=1)

    assert not reserve(
        ledger,
        rid="r2",
        oid="o2",
        amount=101,
    )


def test_daily_budget_rollover():

    db, ledger, clock = setup(
        daily=500,
        operation=500,
    )

    assert reserve(ledger, amount=500)

    clock[0] += timedelta(days=1)

    assert reserve(
        ledger,
        rid="r2",
        oid="o2",
        amount=500,
    )


def test_monthly_budget_rollover():

    db, ledger, clock = setup(
        monthly=500,
    )

    assert reserve(ledger, amount=500)

    clock[0] += timedelta(days=31)

    assert reserve(
        ledger,
        rid="r2",
        oid="o2",
        amount=500,
    )


def test_database_failure_blocks_reservation():

    db, ledger, clock = setup()

    db.fail = True

    assert not reserve(ledger)


@pytest.mark.parametrize(
    "amount",
    [0, -1, True, 10**13],
)
def test_invalid_reservation_amount(amount):

    db, ledger, clock = setup()

    assert not reserve(
        ledger,
        amount=amount,
    )

    assert not db.rows


def test_invalid_reservation_identity():

    db, ledger, clock = setup()

    assert not reserve(
        ledger,
        rid="invalid identity",
    )


def test_naive_clock_rejected():

    db, ledger, clock = setup()

    clock[0] = NOW.replace(tzinfo=None)

    assert not reserve(ledger)


def test_exact_budget_boundary():

    db, ledger, clock = setup()

    assert reserve(ledger, amount=500)

    assert not reserve(
        ledger,
        rid="r2",
        amount=1,
    )


def test_schema_not_automatically_created():

    db, ledger, clock = setup()

    assert not db.rows
    assert not db.lock_seen
    assert "CREATE TABLE IF NOT EXISTS" in SCHEMA_SQL
