import csv
import hashlib
import io
from datetime import date
from decimal import Decimal

import pytest
from data_engine.market_quote.udiff import UDiffError, parse_nse_cm_csv

DAY = date(2023, 12, 7)
BASE = dict(TradDt=str(DAY), BizDt=str(DAY), Sgmt='CM', Src='NSE',
    FinInstrmTp='STK', FinInstrmId='123', ISIN='INE219X23014',
    TckrSymb='INDIGRID', SctySrs='IV', ClsPric='95.05', LastPric='95.00',
    PrvsClsgPric='94.99', TtlTradgVol='12', SsnId='1')


def make(*rows):
    f = io.StringIO(newline='')
    w = csv.DictWriter(f, fieldnames=list(BASE))
    w.writeheader()
    w.writerows(rows)
    return f.getvalue().encode()


def parse(raw, **kwargs):
    settings = dict(expected_date=DAY, expected_sha256=hashlib.sha256(raw).hexdigest())
    settings.update(kwargs)
    return parse_nse_cm_csv(raw, **settings)


def find(data, series='IV', isin=BASE['ISIN']):
    return data.find_close(symbol='INDIGRID', isin=isin, series=series)


def test_prices_and_series_are_distinct():
    data = parse(make(BASE, dict(BASE, SctySrs='ND', ClsPric='100')))
    assert len(data.rows) == 2
    assert find(data).close == Decimal('95.05')
    assert find(data).last == Decimal('95.00')
    assert find(data, 'ND').close == Decimal('100')
    assert find(data, 'EQ') is None
    assert find(data, isin='INE296A01024') is None
    assert data.rows[0].trading_date == DAY


@pytest.mark.parametrize('key,value', [
    ('TradDt','2026-12-03'), ('BizDt','2026-12-03'), ('Src','BSE'),
    ('Sgmt','FO'), ('SsnId','2'), ('FinInstrmTp','OTHER'),
    ('ISIN',''), ('ISIN','INVALID'), ('TckrSymb',''), ('SctySrs',''),
    ('FinInstrmId',''), ('ClsPric','NaN'), ('ClsPric','-1'),
    ('LastPric','Infinity'), ('PrvsClsgPric','1e20'),
    ('TtlTradgVol','-1'), ('TtlTradgVol','1.5'),
])
def test_invalid_record_rejected(key, value):
    with pytest.raises(UDiffError):
        parse(make(dict(BASE, **{key:value})))


@pytest.mark.parametrize('key,value', [('ClsPric','0'),('ClsPric',''),('TtlTradgVol','0'),('TtlTradgVol','')])
def test_no_close_candidate(key, value):
    assert find(parse(make(dict(BASE, **{key:value})))) is None


def test_duplicate_identity():
    with pytest.raises(UDiffError):
        parse(make(BASE, BASE))


def test_digest_mismatch():
    with pytest.raises(UDiffError):
        parse(make(BASE), expected_sha256='a'*64)


def test_old_file_cannot_be_redated():
    with pytest.raises(UDiffError):
        parse(make(BASE), expected_date=date(2026,12,3))


@pytest.mark.parametrize('raw', [b'', b'\xff', b'foo,bar\n1,2\n', make(), make(BASE)+b'x,y\n', make(BASE).replace(b'TradDt,BizDt',b'TradDt,TradDt',1)])
def test_invalid_file(raw):
    with pytest.raises(UDiffError):
        parse(raw)
