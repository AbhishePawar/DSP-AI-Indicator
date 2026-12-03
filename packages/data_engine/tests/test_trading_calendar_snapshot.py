import hashlib
import json

from datetime import datetime

import pytest

from data_engine.market_quote.calendar_snapshot import (
    CalendarSnapshotError,
    load_reviewed_calendar,
)


NOW = datetime.fromisoformat(
    "2026-01-07T16:00:00+05:30"
)


def sample():

    # Synthetic schedule: not an official exchange calendar.
    days = []

    for day in range(2, 8):

        value = f"2026-01-{day:02d}"

        if day in (3, 4, 6):

            days.append({
                "date": value,
                "status": "closed",
                "reason": "synthetic closure",
            })

        else:

            opening = "09:15:00"
            closing = "15:30:00"

            if day == 7:
                opening = "14:20:00"
                closing = "15:30:00"

            days.append({
                "date": value,
                "status": "open",
                "opens_at": f"{value}T{opening}+05:30",
                "closes_at": f"{value}T{closing}+05:30",
            })

    return {
        "schema_version": 1,
        "exchange": "NSE",
        "profile": "regular_cash_non_cas",
        "timezone": "Asia/Kolkata",
        "coverage_start": "2026-01-02",
        "coverage_end": "2026-01-07",
        "reviewed_at": "2026-01-07T10:00:00+05:30",
        "documents": [{
            "url": "https://archives.nseindia.com/test.pdf",
            "sha256": "a" * 64,
        }],
        "days": days,
    }


def load(data, **overrides):

    raw = json.dumps(data).encode()

    settings = {
        "expected_sha256": hashlib.sha256(raw).hexdigest(),
        "expected_exchange": "NSE",
        "expected_profile": "regular_cash_non_cas",
        "evaluation_time": NOW,
    }

    settings.update(overrides)

    return load_reviewed_calendar(raw, **settings)


def test_valid_explicit_calendar():

    result = load(sample())

    assert len(result.calendar.sessions) == 3

    eligible = result.calendar.eligible_sessions(NOW)

    assert [s.session_date.day for s in eligible] == [5, 7]

    assert eligible[-1].opens_at.hour == 14
    assert eligible[-1].opens_at.minute == 20


def test_modified_snapshot_rejected():

    with pytest.raises(CalendarSnapshotError):
        load(
            sample(),
            expected_sha256="b" * 64,
        )


@pytest.mark.parametrize(
    "field,value",
    [
        ("exchange", "BSE"),
        ("profile", "closing_auction"),
        ("timezone", "UTC"),
        ("schema_version", 2),
        ("schema_version", True),
        ("reviewed_at", "2026-01-05T10:00:00+05:30"),
        ("reviewed_at", "2026-01-08T10:00:00+05:30"),
        ("reviewed_at", "2026-01-07T10:00:00"),
        ("coverage_end", "2026-01-08"),
        ("documents", []),
    ],
)
def test_invalid_snapshot_rejected(field, value):

    data = sample()
    data[field] = value

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_missing_calendar_day_rejected():

    data = sample()
    data["days"].pop()

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_duplicate_calendar_day_rejected():

    data = sample()
    data["days"][1] = data["days"][0].copy()

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_unsupported_session_rejected():

    data = sample()
    data["days"][0]["status"] = "unknown"

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_invalid_trading_time_rejected():

    data = sample()

    data["days"][0]["closes_at"] = (
        "2026-01-02T08:00:00+05:30"
    )

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_missing_closure_reason_rejected():

    data = sample()
    data["days"][1]["reason"] = ""

    with pytest.raises(CalendarSnapshotError):
        load(data)


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/calendar.pdf",
        "https://nseindia.com.example.com/calendar.pdf",
        "http://nseindia.com/calendar.pdf",
        "https://user:pass@nseindia.com/calendar.pdf",
    ],
)
def test_unapproved_publisher_rejected(url):

    data = sample()
    data["documents"][0]["url"] = url

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_invalid_document_hash_rejected():

    data = sample()
    data["documents"][0]["sha256"] = "invalid"

    with pytest.raises(CalendarSnapshotError):
        load(data)


def test_duplicate_json_key_rejected():

    raw = b'{"schema_version":1,"schema_version":2}'

    with pytest.raises(CalendarSnapshotError):

        load_reviewed_calendar(
            raw,
            expected_sha256=hashlib.sha256(raw).hexdigest(),
            expected_exchange="NSE",
            expected_profile="regular_cash_non_cas",
            evaluation_time=NOW,
        )
