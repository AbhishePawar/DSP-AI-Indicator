"""INR research budget reservations.

All amounts are integer micro-rupees.
Provider prices and exchange rates require
independent administrative review.
"""

from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
from decimal import Decimal, ROUND_CEILING
import re

from .research_budget import estimate_reservation


IST = timezone(timedelta(hours=5, minutes=30))

MICROINR = 1_000_000

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS dsp_research_budget_inr_v1 (
    reservation_id TEXT PRIMARY KEY,
    operation_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    day_key TEXT NOT NULL,
    month_key TEXT NOT NULL,
    reserved_microinr BIGINT NOT NULL
        CHECK (reserved_microinr > 0),
    original_microusd BIGINT NOT NULL
        CHECK (original_microusd > 0),
    usd_inr_rate TEXT NOT NULL,
    buffer_percent TEXT NOT NULL
)
"""

LOCK_SQL = "SELECT pg_advisory_xact_lock(82070304)"


def decimal_value(value):

    if isinstance(value, bool):
        raise ValueError("invalid decimal")

    try:
        out = Decimal(str(value))
    except Exception:
        raise ValueError("invalid decimal") from None

    if not out.is_finite():
        raise ValueError("nonfinite decimal")

    return out


def rupees_to_microinr(value):

    amount = decimal_value(value)

    if not 0 <= amount <= Decimal("1000000"):
        raise ValueError("amount outside supported range")

    return int(
        (amount * MICROINR).to_integral_value(
            rounding=ROUND_CEILING
        )
    )


@dataclass(frozen=True, slots=True)
class INRBudgetLimits:

    daily_microinr: int
    monthly_microinr: int
    operation_microinr: int

    def __post_init__(self):

        for value in (
            self.daily_microinr,
            self.monthly_microinr,
            self.operation_microinr,
        ):

            if type(value) is not int:
                raise ValueError("invalid budget")

            if not 0 < value <= 10**12:
                raise ValueError("invalid budget")

    @classmethod
    def from_rupees(cls, daily, monthly, operation):

        return cls(
            rupees_to_microinr(daily),
            rupees_to_microinr(monthly),
            rupees_to_microinr(operation),
        )


@dataclass(frozen=True, slots=True)
class INRReservation:

    original_microusd: int
    usd_inr_rate: Decimal
    buffer_percent: Decimal
    reserved_microinr: int


def convert_reservation(
    original_microusd,
    *,
    usd_inr_rate,
    buffer_percent,
    exchange_rate_reviewed=False,
):

    if exchange_rate_reviewed is not True:
        raise ValueError("reviewed FX rate required")

    if (
        type(original_microusd) is not int
        or not 0 < original_microusd <= 10**12
    ):
        raise ValueError("invalid original amount")

    rate = decimal_value(usd_inr_rate)
    buffer = decimal_value(buffer_percent)

    if not 0 < rate <= 1000:
        raise ValueError("invalid exchange rate")

    if not 0 <= buffer <= 100:
        raise ValueError("invalid buffer")

    amount = int(
        (
            Decimal(original_microusd)
            * rate
            * (1 + buffer / 100)
        ).to_integral_value(rounding=ROUND_CEILING)
    )

    if not 0 < amount <= 10**12:
        raise ValueError("reservation out of range")

    return INRReservation(
        original_microusd,
        rate,
        buffer,
        amount,
    )


def estimate_inr_reservation(
    identity,
    input_cap,
    output_cap,
    *,
    reviewed_catalog,
    usd_inr_rate,
    buffer_percent,
    additional_microusd,
    transport_limits_confirmed=False,
    exchange_rate_reviewed=False,
    additional_fees_reviewed=False,
):

    if additional_fees_reviewed is not True:
        raise ValueError("additional fees must be reviewed")

    if (
        type(additional_microusd) is not int
        or additional_microusd < 0
    ):
        raise ValueError("invalid additional fees")

    original = estimate_reservation(
        identity,
        input_cap,
        output_cap,
        reviewed_catalog=reviewed_catalog,
        transport_limits_confirmed=transport_limits_confirmed,
    )

    return convert_reservation(
        original + additional_microusd,
        usd_inr_rate=usd_inr_rate,
        buffer_percent=buffer_percent,
        exchange_rate_reviewed=exchange_rate_reviewed,
    )


class INRResearchBudgetLedger:

    def __init__(self, database, limits, *, clock=None):

        if not isinstance(limits, INRBudgetLimits):
            raise ValueError("invalid limits")

        self.db = database
        self.limits = limits
        self.clock = clock or (
            lambda: datetime.now(timezone.utc)
        )

    def reserve(
        self,
        reservation_id,
        operation_id,
        provider,
        reservation,
        *,
        authorized=False,
    ):

        if authorized is not True:
            return False

        if not isinstance(reservation, INRReservation):
            return False

        if any(
            not isinstance(value, str)
            or not re.fullmatch(
                r"[A-Za-z0-9._:-]{1,128}", value
            )
            for value in (
                reservation_id,
                operation_id,
                provider,
            )
        ):
            return False

        try:

            expected = convert_reservation(
                reservation.original_microusd,
                usd_inr_rate=reservation.usd_inr_rate,
                buffer_percent=reservation.buffer_percent,
                exchange_rate_reviewed=True,
            )

            if expected != reservation:
                return False

            amount = reservation.reserved_microinr

            with self.db.transaction() as tx:

                tx.execute(LOCK_SQL)

                now = self.clock()

                if (
                    now.tzinfo is None
                    or now.utcoffset() is None
                ):
                    return False

                now = now.astimezone(IST)

                day = now.strftime("%Y-%m-%d")
                month = now.strftime("%Y-%m")

                if tx.fetchall(
                    "SELECT reservation_id "
                    "FROM dsp_research_budget_inr_v1 "
                    "WHERE reservation_id=%s",
                    (reservation_id,),
                ):
                    return False

                for field, key, cap in (
                    (
                        "day_key",
                        day,
                        self.limits.daily_microinr,
                    ),
                    (
                        "month_key",
                        month,
                        self.limits.monthly_microinr,
                    ),
                    (
                        "operation_id",
                        operation_id,
                        self.limits.operation_microinr,
                    ),
                ):

                    rows = tx.fetchall(
                        "SELECT COALESCE("
                        "SUM(reserved_microinr),0"
                        ") AS total "
                        "FROM dsp_research_budget_inr_v1 "
                        "WHERE " + field + "=%s",
                        (key,),
                    )

                    if (
                        len(rows) != 1
                        or int(rows[0]["total"]) + amount > cap
                    ):
                        return False

                tx.execute(
                    "INSERT INTO dsp_research_budget_inr_v1 "
                    "(reservation_id,operation_id,provider,"
                    "day_key,month_key,reserved_microinr,"
                    "original_microusd,usd_inr_rate,"
                    "buffer_percent) "
                    "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    (
                        reservation_id,
                        operation_id,
                        provider,
                        day,
                        month,
                        amount,
                        reservation.original_microusd,
                        str(reservation.usd_inr_rate),
                        str(reservation.buffer_percent),
                    ),
                )

            return True

        except Exception:

            return False
