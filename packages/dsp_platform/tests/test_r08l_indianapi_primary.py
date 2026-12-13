import io
import json
from urllib.error import HTTPError
import pytest

from dsp_platform.research_retrieval.indianapi_primary import (
    IndianApiPrimary, SourceUnavailable, MAX_BYTES,
)

ISIN = "INE467B01029"
PAYLOAD = {"companyProfile": {"exchangeCodeNse": "TCS", "isInId": ISIN},
           "currentPrice": {"NSE": "2646.60"}, "financials": [{"FiscalYear": 2026}]}

class Response(io.BytesIO):
    status = 200
    def __init__(self, url, raw):
        super().__init__(raw)
        self.url = url
    def geturl(self):
        return self.url

class Opener:
    def __init__(self, payload=PAYLOAD, error=None, raw=None):
        self.payload, self.error, self.raw = payload, error, raw
        self.calls = []
    def open(self, request, timeout):
        self.calls.append(request.full_url)
        if self.error is not None:
            raise HTTPError(request.full_url, self.error, "test", {}, None)
        return Response(request.full_url, self.raw if self.raw is not None else json.dumps(self.payload).encode())

def client(opener, **kw):
    return IndianApiPrimary(api_key="synthetic-test-key", enabled=True,
                            access_authorized=True, opener=opener, **kw)

def test_matching_provider_identity_still_unverified():
    result = client(Opener()).stock("TCS", isin=ISIN)
    assert result.provider_identity_matched
    assert not result.identity_independently_verified
    assert not result.authorized_for_valuation
    assert not result.authorized_for_customer_display
    assert not result.financial_metrics_verified
    assert len(result.response_sha256) == 64

@pytest.mark.parametrize("options", [{}, {"enabled":True}, {"access_authorized":True}])
def test_disabled_without_both_flags(options):
    opener = Opener()
    with pytest.raises(SourceUnavailable, match="provider_disabled"):
        IndianApiPrimary(api_key=None, opener=opener, **options).stock("TCS")
    assert not opener.calls

@pytest.mark.parametrize("profile", [{}, {"exchangeCodeNse":"OTHER"},
                                      {"exchangeCodeNse":"TCS","isInId":"OTHER"}])
def test_identity_mismatch(profile):
    with pytest.raises(SourceUnavailable):
        client(Opener({"companyProfile":profile})).stock("TCS", isin=ISIN)

def test_null_ticker_supported_using_profile():
    payload = dict(PAYLOAD, tickerId=None)
    assert client(Opener(payload)).stock("TCS", isin=ISIN).provider_identity_matched

def test_http_200_error_is_unavailable():
    with pytest.raises(SourceUnavailable, match="no_candidate_data"):
        client(Opener({"error":"No data"})).stock("TCS")

@pytest.mark.parametrize("code", [401,402,429])
def test_provider_cooldown(code):
    opener = Opener(error=code)
    c = client(opener)
    with pytest.raises(SourceUnavailable, match=f"http_{code}"):
        c.stock("TCS")
    with pytest.raises(SourceUnavailable, match="cooldown"):
        c.stock("INFY")
    assert len(opener.calls) == 1

def test_route_block_does_not_block_other_security():
    opener = Opener(error=403)
    c = client(opener)
    with pytest.raises(SourceUnavailable, match="http_403"):
        c.stock("TCS")
    with pytest.raises(SourceUnavailable, match="cooldown"):
        c.stock("TCS")
    with pytest.raises(SourceUnavailable, match="http_403"):
        c.stock("INFY")
    assert len(opener.calls) == 2

def test_weekly_price_data_preserved_without_ohlcv_claim():
    payload = {"datasets":[{"metric":"Price","meta":{"is_weekly":True},
                             "values":[["2026-12-11","2646.60"]]}]}
    result = client(Opener(payload)).historical_prices("TCS")
    assert result.payload == payload
    assert not result.provider_identity_matched
    assert not result.authorized_for_valuation

@pytest.mark.parametrize("raw", [b'{"a":1,"a":2}', b'{"a":NaN}', b'[]', b'x'])
def test_invalid_payload(raw):
    with pytest.raises(SourceUnavailable):
        client(Opener(raw=raw)).stock("TCS")

def test_host_and_symbol_restrictions():
    opener = Opener()
    with pytest.raises(ValueError):
        client(opener, host="example.com")
    with pytest.raises(ValueError):
        client(opener).stock("TCS&key=x")
    assert not opener.calls
