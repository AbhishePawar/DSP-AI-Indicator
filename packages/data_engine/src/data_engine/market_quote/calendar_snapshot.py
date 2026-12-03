"""Load pinned, explicitly reviewed exchange calendar evidence.

No weekday-based fallback.
No automatic authorization of prices or valuation.
Only regular cash non-CAS sessions are supported initially.
"""

from __future__ import annotations

import hashlib
import json
import re

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit

from data_engine.market_quote.latest_observation import (
    TradingCalendar,
    TradingSession,
)


class CalendarSnapshotError(ValueError):
    """Calendar evidence cannot safely be used."""


@dataclass(frozen=True, slots=True)
class CalendarDocument:
    url: str
    sha256: str


@dataclass(frozen=True, slots=True)
class ReviewedCalendar:
    calendar: TradingCalendar
    profile: str
    reviewed_at: datetime
    documents: tuple[CalendarDocument, ...]
    snapshot_sha256: str


def _require(condition, message):
    if not condition:
        raise CalendarSnapshotError(message)


def _unique_object(pairs):
    result = {}

    for key, value in pairs:
        _require(key not in result, "Duplicate JSON key")
        result[key] = value

    return result


def _sha(value):
    return (
        isinstance(value, str)
        and re.fullmatch(r"[a-f0-9]{64}", value)
        is not None
    )


def _timestamp(value):

    _require(
        isinstance(value, str),
        "Invalid timestamp type",
    )

    result = datetime.fromisoformat(
        value.replace("Z", "+00:00")
    )

    _require(
        result.utcoffset() is not None,
        "Timezone-aware timestamp required",
    )

    return result


def _date(value):

    _require(
        isinstance(value, str),
        "Invalid date type",
    )

    result = date.fromisoformat(value)

    _require(
        result.isoformat() == value,
        "Noncanonical date",
    )

    return result


def _official_url(url, exchange):

    if not isinstance(url, str) or len(url) > 4096:
        return False

    if any(ord(c) <= 32 or ord(c) == 127 for c in url):
        return False

    try:
        parsed = urlsplit(url)

        domain = {
            "NSE": "nseindia.com",
            "BSE": "bseindia.com",
        }[exchange]

        host = parsed.hostname or ""

        return (
            parsed.scheme == "https"
            and parsed.username is None
            and parsed.password is None
            and parsed.port in (None, 443)
            and not parsed.fragment
            and (
                host == domain
                or host.endswith("." + domain)
            )
        )

    except (ValueError, KeyError):
        return False


def load_reviewed_calendar(
    raw: bytes,
    *,
    expected_sha256: str,
    expected_exchange: str,
    expected_profile: str,
    evaluation_time: datetime,
) -> ReviewedCalendar:

    try:
        return _load(
            raw,
            expected_sha256=expected_sha256,
            expected_exchange=expected_exchange,
            expected_profile=expected_profile,
            evaluation_time=evaluation_time,
        )

    except CalendarSnapshotError:
        raise

    except (
        ValueError,
        TypeError,
        KeyError,
        AttributeError,
        OverflowError,
    ) as exc:
        raise CalendarSnapshotError(
            "Invalid calendar snapshot"
        ) from exc


def _load(
    raw,
    *,
    expected_sha256,
    expected_exchange,
    expected_profile,
    evaluation_time,
):

    _require(
        isinstance(raw, bytes)
        and 0 < len(raw) <= 262144,
        "Invalid snapshot size",
    )

    _require(
        _sha(expected_sha256),
        "Invalid trusted snapshot digest",
    )

    digest = hashlib.sha256(raw).hexdigest()

    _require(
        digest == expected_sha256,
        "Calendar snapshot digest mismatch",
    )

    _require(
        isinstance(evaluation_time, datetime)
        and evaluation_time.utcoffset() is not None,
        "Timezone-aware evaluation required",
    )

    data = json.loads(
        raw.decode("utf-8"),
        object_pairs_hook=_unique_object,
    )

    _require(
        isinstance(data, dict),
        "Invalid calendar envelope",
    )

    _require(
        set(data) == {
            "schema_version",
            "exchange",
            "profile",
            "timezone",
            "coverage_start",
            "coverage_end",
            "reviewed_at",
            "documents",
            "days",
        },
        "Unexpected calendar schema",
    )

    _require(
        type(data["schema_version"]) is int
        and data["schema_version"] == 1,
        "Unsupported calendar schema",
    )

    exchange = data["exchange"]

    _require(
        exchange in ("NSE", "BSE")
        and exchange == expected_exchange,
        "Calendar exchange mismatch",
    )

    profile = data["profile"]

    _require(
        profile == expected_profile
        and profile == "regular_cash_non_cas",
        "Unsupported trading profile",
    )

    _require(
        data["timezone"] == "Asia/Kolkata",
        "Incorrect exchange timezone",
    )

    reviewed = _timestamp(data["reviewed_at"])

    _require(
        reviewed <= evaluation_time,
        "Future calendar review",
    )

    _require(
        evaluation_time - reviewed <= timedelta(hours=24),
        "Calendar review expired",
    )

    start = _date(data["coverage_start"])
    end = _date(data["coverage_end"])

    days_count = (end - start).days + 1

    _require(
        1 <= days_count <= 370,
        "Invalid calendar coverage range",
    )

    documents = data["documents"]

    _require(
        isinstance(documents, list)
        and 1 <= len(documents) <= 50,
        "Missing calendar source documents",
    )

    retained_documents = []
    seen_urls = set()

    for document in documents:

        _require(
            isinstance(document, dict)
            and set(document) == {"url", "sha256"},
            "Invalid source document",
        )

        url = document["url"]

        _require(
            _official_url(url, exchange),
            "Unapproved calendar publisher",
        )

        _require(
            _sha(document["sha256"]),
            "Missing document fingerprint",
        )

        _require(
            url not in seen_urls,
            "Duplicate calendar document",
        )

        seen_urls.add(url)

        retained_documents.append(
            CalendarDocument(
                url=url,
                sha256=document["sha256"],
            )
        )

    rows = data["days"]

    _require(
        isinstance(rows, list)
        and len(rows) == days_count,
        "Incomplete calendar coverage",
    )

    seen_dates = set()
    sessions = []

    for row in rows:

        _require(
            isinstance(row, dict),
            "Invalid calendar day",
        )

        day = _date(row["date"])

        _require(
            start <= day <= end
            and day not in seen_dates,
            "Duplicate or out-of-range date",
        )

        seen_dates.add(day)

        if row["status"] == "closed":

            _require(
                set(row) == {
                    "date", "status", "reason"
                }
                and isinstance(row["reason"], str)
                and bool(row["reason"].strip()),
                "Closure requires explicit reason",
            )

            continue

        _require(
            row["status"] == "open"
            and set(row) == {
                "date", "status",
                "opens_at", "closes_at",
            },
            "Unsupported or incomplete trading day",
        )

        sessions.append(
            TradingSession(
                session_date=day,
                opens_at=_timestamp(row["opens_at"]),
                closes_at=_timestamp(row["closes_at"]),
            )
        )

    expected_dates = {
        start + timedelta(days=i)
        for i in range(days_count)
    }

    _require(
        seen_dates == expected_dates,
        "Missing trading calendar dates",
    )

    calendar = TradingCalendar(
        exchange=exchange,
        timezone=data["timezone"],
        coverage_start=start,
        coverage_end=end,
        sessions=tuple(sessions),
    )

    calendar.eligible_sessions(evaluation_time)

    return ReviewedCalendar(
        calendar=calendar,
        profile=profile,
        reviewed_at=reviewed,
        documents=tuple(retained_documents),
        snapshot_sha256=digest,
    )
