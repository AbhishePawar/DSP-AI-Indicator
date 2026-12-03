"""Parse pinned NSE CM CSV bytes into unapproved dated price records.

No network, price timestamps, asset classification or valuation authorization.
"""
from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation


class UDiffError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class CashMarketRow:
    trading_date: date
    symbol: str
    isin: str
    series: str
    instrument_type: str
    instrument_id: str
    session_id: str
    close: Decimal | None
    last: Decimal | None
    previous_close: Decimal | None
    volume: int | None


@dataclass(frozen=True, slots=True)
class CashMarketFile:
    trading_date: date
    csv_sha256: str
    rows: tuple[CashMarketRow, ...]

    def find_close(self, *, symbol: str, isin: str, series: str) -> CashMarketRow | None:
        """Exact identity lookup; not an eligibility or valuation decision."""
        for row in self.rows:
            if (row.symbol, row.isin, row.series) == (symbol, isin, series):
                if row.close is not None and row.close > 0 and row.volume is not None and row.volume > 0:
                    return row
                return None
        return None


_REQUIRED = frozenset('TradDt BizDt Sgmt Src FinInstrmTp FinInstrmId ISIN TckrSymb SctySrs ClsPric LastPric PrvsClsgPric TtlTradgVol SsnId'.split())


def _price(value: str) -> Decimal | None:
    if not value:
        return None
    if len(value) > 64 or not re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', value):
        raise UDiffError('Invalid price field')
    return Decimal(value)


def _volume(value: str) -> int | None:
    if not value:
        return None
    if not re.fullmatch(r'[0-9]{1,24}', value):
        raise UDiffError('Invalid volume field')
    return int(value)


def parse_nse_cm_csv(raw: bytes, *, expected_date: date, expected_sha256: str) -> CashMarketFile:
    if not isinstance(raw, bytes) or not 0 < len(raw) <= 20 * 1024 * 1024:
        raise UDiffError('Invalid CSV size')
    digest = hashlib.sha256(raw).hexdigest()
    if digest != expected_sha256:
        raise UDiffError('CSV digest mismatch')
    if type(expected_date) is not date:
        raise UDiffError('Expected trading date required')
    day = expected_date.isoformat()
    try:
        reader = csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline=''), strict=True)
        header = next(reader, [])
        if (not _REQUIRED.issubset(header) or len(header) != len(set(header))
                or len(header) > 128 or any(not h or h != h.strip() for h in header)):
            raise UDiffError('Invalid CSV schema')
        rows = []
        seen = set()
        for values in reader:
            if len(values) != len(header) or len(rows) >= 100_000:
                raise UDiffError('Invalid row width or count')
            r = dict(zip(header, (v.strip() for v in values)))
            if (r['TradDt'], r['BizDt'], r['Sgmt'], r['Src']) != (day, day, 'CM', 'NSE'):
                raise UDiffError('Date, segment or exchange mismatch')
            if r['SsnId'] != '1' or r['FinInstrmTp'] != 'STK':
                raise UDiffError('Unsupported session or instrument code')
            symbol, isin, series = r['TckrSymb'], r['ISIN'], r['SctySrs']
            if (not re.fullmatch(r'[!-~]{1,64}', symbol)
                    or not re.fullmatch(r'[A-Z]{2}[A-Z0-9]{9}[0-9]', isin)
                    or not re.fullmatch(r'[A-Z0-9]{1,8}', series)
                    or not re.fullmatch(r'[!-~]{1,64}', r['FinInstrmId'])):
                raise UDiffError('Invalid instrument identity')
            key = (symbol, isin, series)
            if key in seen:
                raise UDiffError('Duplicate instrument-series record')
            seen.add(key)
            rows.append(CashMarketRow(expected_date, symbol, isin, series,
                r['FinInstrmTp'], r['FinInstrmId'], r['SsnId'],
                _price(r['ClsPric']), _price(r['LastPric']),
                _price(r['PrvsClsgPric']), _volume(r['TtlTradgVol'])))
        if not rows:
            raise UDiffError('Empty market dataset')
        return CashMarketFile(expected_date, digest, tuple(rows))
    except (UnicodeError, csv.Error, InvalidOperation) as exc:
        raise UDiffError('Malformed market dataset') from exc
