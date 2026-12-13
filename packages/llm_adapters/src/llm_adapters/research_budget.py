"""Opt-in USD budget reservation foundation, not a provider billing guarantee.

Only a trusted server-side transport with enforced token limits and reviewed
all-inclusive pricing may use this ledger. No provider calls occur here.
"""
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, ROUND_CEILING
import re

from .model_catalog import get_model_info

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS dsp_research_budget_v1 (
    reservation_id TEXT PRIMARY KEY,
    operation_id TEXT NOT NULL,
    provider TEXT NOT NULL,
    day_key TEXT NOT NULL,
    month_key TEXT NOT NULL,
    reserved_microusd BIGINT NOT NULL CHECK (reserved_microusd > 0)
)
"""
# Single transaction-scoped PostgreSQL advisory lock across all workers.
LOCK_SQL = "SELECT pg_advisory_xact_lock(82070301)"

@dataclass(frozen=True, slots=True)
class BudgetLimits:
    daily_microusd: int
    monthly_microusd: int
    operation_microusd: int

    def __post_init__(self):
        if any(type(x) is not int or not 0 < x <= 10**12 for x in (
            self.daily_microusd, self.monthly_microusd, self.operation_microusd
        )):
            raise ValueError("invalid budget limits")


def estimate_reservation(identity, input_cap, output_cap, *, reviewed_catalog,
                         transport_limits_confirmed=False):
    if transport_limits_confirmed is not True or reviewed_catalog is None:
        raise ValueError("reviewed bounded transport required")
    info = get_model_info(identity, reviewed_catalog)
    if info.identity != identity:
        raise ValueError("model identity mismatch")
    if any(type(x) is not int or x <= 0 for x in (input_cap, output_cap)):
        raise ValueError("invalid token limits")
    if (input_cap + output_cap > info.limits.context_window_tokens
            or output_cap > info.limits.max_output_tokens):
        raise ValueError("model limits exceeded")
    prices = tuple(Decimal(str(x)) for x in (
        info.pricing.input_usd_per_1m, info.pricing.output_usd_per_1m))
    if any(not p.is_finite() or p <= 0 for p in prices):
        raise ValueError("invalid reviewed pricing")
    amount = int((prices[0]*input_cap + prices[1]*output_cap)
                 .to_integral_value(rounding=ROUND_CEILING))
    if not 0 < amount <= 10**12:
        raise ValueError("reservation out of range")
    return amount


class ResearchBudgetLedger:
    """PostgreSQL-only transaction adapter; reservations never auto-refund."""

    def __init__(self, database, limits, *, clock=None):
        if not isinstance(limits, BudgetLimits):
            raise ValueError("invalid limits")
        self.db = database
        self.limits = limits
        self.clock = clock or (lambda: datetime.now(timezone.utc))

    def reserve(self, reservation_id, operation_id, provider, amount, *,
                authorized=False):
        if authorized is not True:
            return False
        if any(not isinstance(x, str) or not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", x)
               for x in (reservation_id, operation_id, provider)):
            return False
        if type(amount) is not int or not 0 < amount <= 10**12:
            return False
        try:
            now = self.clock()
            if now.tzinfo is None or now.utcoffset() is None:
                return False
            now = now.astimezone(timezone.utc)
            day, month = now.strftime("%Y-%m-%d"), now.strftime("%Y-%m")
            with self.db.transaction() as tx:
                tx.execute(LOCK_SQL)
                if tx.fetchall("SELECT reservation_id FROM dsp_research_budget_v1 "
                               "WHERE reservation_id=%s", (reservation_id,)):
                    return False
                for field, key, cap in (
                    ("day_key", day, self.limits.daily_microusd),
                    ("month_key", month, self.limits.monthly_microusd),
                    ("operation_id", operation_id, self.limits.operation_microusd),
                ):
                    rows = tx.fetchall(
                        "SELECT COALESCE(SUM(reserved_microusd),0) AS total "
                        "FROM dsp_research_budget_v1 WHERE " + field + "=%s", (key,))
                    if len(rows) != 1 or int(rows[0]["total"]) + amount > cap:
                        return False
                tx.execute("INSERT INTO dsp_research_budget_v1 "
                           "(reservation_id,operation_id,provider,day_key,month_key,reserved_microusd) "
                           "VALUES (%s,%s,%s,%s,%s,%s)",
                           (reservation_id,operation_id,provider,day,month,amount))
            return True
        except Exception:
            return False
