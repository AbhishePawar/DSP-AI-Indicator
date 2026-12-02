"""Select the newest eligible dated market observation.

Public observations are not authenticated provider quotes.
Selection does not independently verify evidence or authorize valuation.

Calendar, source access, instrument status and evidence validation
must be supplied by trusted server-side components.
"""

from __future__ import annotations

import re

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from data_engine.source_access_policy import evaluate_source_access


@dataclass(frozen=True, slots=True)
class TradingSession:
    session_date: date
    opens_at: datetime
    closes_at: datetime


@dataclass(frozen=True, slots=True)
class TradingCalendar:
    exchange: str
    timezone: str
    coverage_start: date
    coverage_end: date
    sessions: tuple[TradingSession, ...]

    def eligible_sessions(
        self,
        evaluation_time: datetime,
    ) -> tuple[TradingSession, ...]:

        if not _aware(evaluation_time):
            raise ValueError("timezone-aware evaluation required")

        zone = ZoneInfo(self.timezone)

        today = evaluation_time.astimezone(zone).date()

        if not self.coverage_start <= today <= self.coverage_end:
            raise ValueError("calendar coverage unavailable")

        ordered = sorted(
            self.sessions,
            key=lambda item: item.session_date,
        )

        seen = set()
        started = []

        for session in ordered:

            day = session.session_date

            if day in seen:
                raise ValueError("duplicate trading session")

            seen.add(day)

            if not self.coverage_start <= day <= self.coverage_end:
                raise ValueError("session outside calendar coverage")

            if not (
                _aware(session.opens_at)
                and _aware(session.closes_at)
            ):
                raise ValueError("invalid session timestamps")

            if session.opens_at >= session.closes_at:
                raise ValueError("invalid session duration")

            if (
                session.opens_at.astimezone(zone).date() != day
                or session.closes_at.astimezone(zone).date() != day
            ):
                raise ValueError("session date mismatch")

            if session.opens_at <= evaluation_time:
                started.append(session)

        if len(started) < 2:
            raise ValueError("insufficient trading calendar history")

        # The latest started session and its immediate predecessor.
        # Holidays and weekends do not create artificial sessions.
        return tuple(started[-2:])


@dataclass(frozen=True, slots=True)
class PriceObservation:

    symbol: str
    exchange: str
    currency: str
    isin: str

    price: Decimal

    # last_trade or official_close
    price_basis: str

    observed_at: datetime
    retrieved_at: datetime

    source_id: str
    source_url: str
    content_hash: str


@dataclass(frozen=True, slots=True)
class PriceSelection:

    status: str
    observation: PriceObservation | None = None
    eligible_count: int = 0
    rejected_count: int = 0
    reason: str | None = None


def _aware(value: object) -> bool:

    return (
        isinstance(value, datetime)
        and value.utcoffset() is not None
    )


def _normalized(value: str) -> str:
    return str(value or "").strip().upper()


def _safe_source_url(url: str) -> bool:

    if not isinstance(url, str):
        return False

    if len(url) > 4096:
        return False

    if any(ord(ch) <= 32 or ord(ch) == 127 for ch in url):
        return False

    try:
        parsed = urlsplit(url)

        return (
            parsed.scheme == "https"
            and bool(parsed.hostname)
            and parsed.username is None
            and parsed.password is None
            and parsed.port in (None, 443)
            and not parsed.fragment
        )

    except ValueError:
        return False


def _reviewed_source(
    observation: PriceObservation,
) -> bool:

    return evaluate_source_access(
        observation.source_id,
        "prices",
        observation.source_url,
    ).permitted


def select_latest_price(
    observations: Iterable[PriceObservation],
    *,
    symbol: str,
    exchange: str,
    currency: str,
    isin: str,
    calendar: TradingCalendar,
    evaluation_time: datetime,
    evidence_verified: Callable[[PriceObservation], bool],
    instrument_tradable: bool,
    corporate_actions_current: bool,
    corporate_action_cutoff: datetime | None = None,
    source_permitted: Callable[
        [PriceObservation], bool
    ] = _reviewed_source,
) -> PriceSelection:

    expected = tuple(
        _normalized(v)
        for v in (symbol, exchange, currency, isin)
    )

    if not all(expected):
        return PriceSelection(
            "unavailable",
            reason="missing_instrument_identity",
        )

    if expected[1] != _normalized(calendar.exchange):
        return PriceSelection(
            "unavailable",
            reason="calendar_exchange_mismatch",
        )

    if instrument_tradable is not True:
        return PriceSelection(
            "unavailable",
            reason="instrument_trading_status_unverified",
        )

    if corporate_actions_current is not True:
        return PriceSelection(
            "unavailable",
            reason="corporate_actions_unverified",
        )

    try:
        sessions = calendar.eligible_sessions(evaluation_time)

    except (ValueError, KeyError, TypeError):
        return PriceSelection(
            "unavailable",
            reason="trading_calendar_unavailable",
        )

    if corporate_action_cutoff is not None:
        if (
            not _aware(corporate_action_cutoff)
            or corporate_action_cutoff > evaluation_time
        ):
            return PriceSelection(
                "unavailable",
                reason="invalid_corporate_action_cutoff",
            )

    eligible = []
    rejected = 0

    for item in observations:

        identity = tuple(
            _normalized(v)
            for v in (
                item.symbol,
                item.exchange,
                item.currency,
                item.isin,
            )
        )

        if identity != expected:
            rejected += 1
            continue

        if (
            not isinstance(item.price, Decimal)
            or not item.price.is_finite()
            or item.price <= 0
        ):
            rejected += 1
            continue

        if item.price_basis not in {
            "last_trade",
            "official_close",
        }:
            rejected += 1
            continue

        if not (
            _aware(item.observed_at)
            and _aware(item.retrieved_at)
        ):
            rejected += 1
            continue

        if not (
            item.observed_at
            <= item.retrieved_at
            <= evaluation_time
        ):
            rejected += 1
            continue

        if (
            corporate_action_cutoff is not None
            and item.observed_at < corporate_action_cutoff
        ):
            rejected += 1
            continue

        matching_sessions = [
            session
            for session in sessions
            if (
                session.opens_at
                <= item.observed_at
                <= session.closes_at
            )
        ]

        if len(matching_sessions) != 1:
            rejected += 1
            continue

        if (
            item.price_basis == "official_close"
            and item.observed_at
            != matching_sessions[0].closes_at
        ):
            rejected += 1
            continue

        if (
            not item.source_id.strip()
            or not _safe_source_url(item.source_url)
            or not re.fullmatch(
                r"[a-fA-F0-9]{64}",
                item.content_hash,
            )
        ):
            rejected += 1
            continue

        try:
            approved = source_permitted(item) is True

            verified = (
                approved
                and evidence_verified(item) is True
            )

        except Exception:
            verified = False

        if not verified:
            rejected += 1
            continue

        eligible.append(item)

    if not eligible:
        return PriceSelection(
            "unavailable",
            rejected_count=rejected,
            reason="no_eligible_observation",
        )

    # Select using actual observation time, never retrieval time.
    latest_time = max(
        item.observed_at
        for item in eligible
    )

    latest = [
        item for item in eligible
        if item.observed_at == latest_time
    ]

    # Official close and last trade can legitimately differ.
    # Prefer the official close at the same observation time.
    closes = [
        item for item in latest
        if item.price_basis == "official_close"
    ]

    if closes:
        latest = closes

    if len({item.price for item in latest}) != 1:
        return PriceSelection(
            "conflict",
            eligible_count=len(eligible),
            rejected_count=rejected,
            reason="conflicting_latest_observations",
        )

    selected = min(
        latest,
        key=lambda item: (
            item.source_id,
            item.source_url,
            item.content_hash,
        ),
    )

    return PriceSelection(
        "selected",
        observation=selected,
        eligible_count=len(eligible),
        rejected_count=rejected,
    )
