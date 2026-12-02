from dataclasses import replace
from datetime import date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest

from data_engine.market_quote.latest_observation import (
    PriceObservation,
    TradingCalendar,
    TradingSession,
    select_latest_price,
)


IST = ZoneInfo("Asia/Kolkata")


def ts(day, hour=12, minute=0):
    return datetime(
        2026, 1, day,
        hour, minute,
        tzinfo=IST,
    )


# Synthetic exchange schedule:
# January 6 is deliberately omitted as a test holiday.
# This is NOT an actual official exchange calendar.
CALENDAR = TradingCalendar(
    exchange="NSE",
    timezone="Asia/Kolkata",
    coverage_start=date(2026, 1, 2),
    coverage_end=date(2026, 1, 7),
    sessions=tuple(
        TradingSession(
            session_date=date(2026, 1, day),
            opens_at=ts(day, 9, 15),
            closes_at=ts(day, 15, 30),
        )
        for day in (2, 5, 7)
    ),
)


def observation(day=7, hour=12, minute=0, price="1500"):

    return PriceObservation(
        symbol="INFY",
        exchange="NSE",
        currency="INR",
        isin="INE009A01021",
        price=Decimal(price),
        price_basis="last_trade",
        observed_at=ts(day, hour, minute),
        retrieved_at=ts(7, 16),
        source_id="NSE",
        source_url="https://www.nseindia.com/test",
        content_hash="a" * 64,
    )


def select(items, **overrides):

    settings = {
        "symbol": "INFY",
        "exchange": "NSE",
        "currency": "INR",
        "isin": "INE009A01021",
        "calendar": CALENDAR,
        "evaluation_time": ts(7, 16),
        "source_permitted": lambda item: True,
        "evidence_verified": lambda item: True,
        "instrument_tradable": True,
        "corporate_actions_current": True,
    }

    settings.update(overrides)

    return select_latest_price(
        items,
        **settings,
    )


def test_latest_wins_regardless_of_input_order():

    old = observation(5)
    recent = observation(7, 13)

    assert select([old, recent]).observation == recent
    assert select([recent, old]).observation == recent


def test_latest_intraday_price_preferred():

    a = observation(7, 12)
    b = observation(7, 12, 30)

    assert select([a, b]).observation == b


def test_previous_trading_day_accepted_after_holiday():

    previous = observation(5)

    assert select([previous]).observation == previous


def test_more_than_one_session_old_rejected():

    assert select([observation(2)]).status == "unavailable"


def test_holiday_price_rejected():

    assert select([observation(6)]).status == "unavailable"


def test_weekend_price_rejected():

    assert select([observation(4)]).status == "unavailable"


def test_weekend_accepts_latest_completed_session():

    extended = replace(
        CALENDAR,
        coverage_start=date(2026, 1, 1),
        sessions=(
            TradingSession(
                date(2026, 1, 1),
                ts(1, 9, 15),
                ts(1, 15, 30),
            ),
            *CALENDAR.sessions,
        ),
    )

    friday = replace(
        observation(2),
        retrieved_at=ts(2, 16),
    )

    result = select(
        [friday],
        calendar=extended,
        evaluation_time=ts(4),
    )

    assert result.observation == friday


def test_retrieval_time_does_not_override_observation_time():

    older = observation(5)

    newer = replace(
        observation(7, 13),
        retrieved_at=ts(7, 13, 1),
    )

    assert select([older, newer]).observation == newer


def test_unverified_latest_does_not_override_verified_price():

    old = observation(5)
    new = observation(7)

    result = select(
        [old, new],
        evidence_verified=lambda item: item == old,
    )

    assert result.observation == old


def test_unapproved_latest_does_not_override_approved_price():

    old = observation(5)
    new = observation(7)

    result = select(
        [old, new],
        source_permitted=lambda item: item == old,
    )

    assert result.observation == old


@pytest.mark.parametrize(
    "field,value",
    [
        ("symbol", "TCS"),
        ("exchange", "BSE"),
        ("currency", "USD"),
        ("isin", "INE467B01029"),
        ("price", Decimal("0")),
        ("price", Decimal("-1")),
        ("price", Decimal("NaN")),
        ("price", Decimal("Infinity")),
        ("price", None),
        ("price_basis", "estimated"),
        ("observed_at", None),
        ("observed_at", ts(7).replace(tzinfo=None)),
        ("observed_at", ts(7, 8)),
        ("retrieved_at", ts(8)),
        ("retrieved_at", ts(7, 11)),
        ("source_url", "http://example.com"),
        ("source_url", "https://user:pass@example.com"),
        ("source_url", "https://example.com/#fragment"),
        ("content_hash", "invalid"),
    ],
)
def test_invalid_observations_rejected(field, value):

    candidate = replace(
        observation(),
        **{field: value},
    )

    assert select([candidate]).status == "unavailable"


def test_missing_calendar_coverage_fails_closed():

    result = select(
        [observation()],
        evaluation_time=ts(8),
    )

    assert result.reason == "trading_calendar_unavailable"


def test_instrument_suspension_or_unknown_status():

    assert select(
        [observation()],
        instrument_tradable=False,
    ).status == "unavailable"


def test_unverified_corporate_actions():

    assert select(
        [observation()],
        corporate_actions_current=False,
    ).status == "unavailable"


def test_price_before_effective_corporate_action_rejected():

    assert select(
        [observation(5)],
        corporate_action_cutoff=ts(7, 9, 15),
    ).status == "unavailable"


def test_same_time_price_conflict_blocks_selection():

    a = observation(price="1500")
    b = replace(
        observation(price="1510"),
        source_id="OTHER_SOURCE",
    )

    result = select([a, b])

    assert result.status == "conflict"
    assert result.observation is None


def test_equal_observations_can_be_selected():

    a = observation()
    b = replace(a, source_id="OTHER_SOURCE")

    assert select([a, b]).status == "selected"


def test_official_close_preferred_at_same_time():

    trade = observation(7, 15, 30)

    close = replace(
        trade,
        price_basis="official_close",
        price=Decimal("1499"),
    )

    assert select([trade, close]).observation == close


def test_false_closing_timestamp_rejected():

    candidate = replace(
        observation(),
        price_basis="official_close",
    )

    assert select([candidate]).status == "unavailable"


def test_actual_source_policy_does_not_authorize_unreviewed_price():

    result = select_latest_price(
        [observation()],
        symbol="INFY",
        exchange="NSE",
        currency="INR",
        isin="INE009A01021",
        calendar=CALENDAR,
        evaluation_time=ts(7, 16),
        evidence_verified=lambda item: True,
        instrument_tradable=True,
        corporate_actions_current=True,
    )

    assert result.status == "unavailable"
