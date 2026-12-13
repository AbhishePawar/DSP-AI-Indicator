"""Bounded IndianAPI acquisition for internal research, never valuation authority.

The provider reports its own instrument identity. Matching that identity is not
independent verification. Storage, redistribution and valuation must pass
separate entitlement and financial evidence controls.
"""
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
from threading import Lock
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, build_opener, ProxyHandler, HTTPRedirectHandler
import json
import re

HOSTS = frozenset({"stock.indianapi.in", "dev.indianapi.in", "analyst.indianapi.in", "pro.indianapi.in"})
MAX_BYTES = 8_000_000
STATS = frozenset({"yoy_results", "quarter_results", "balancesheet", "cashflow", "ratios"})

class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

class SourceUnavailable(RuntimeError):
    """Sanitized failure; callers may continue with another source."""

def _strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result

def _bad_constant(_):
    raise ValueError("nonfinite JSON")

def _symbol(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z0-9.&_-]{1,40}", value):
        raise ValueError("invalid security symbol")
    return value

@dataclass(frozen=True, slots=True)
class IndianApiSnapshot:
    symbol: str
    endpoint: str
    source_url: str
    retrieved_at: str
    response_sha256: str
    payload: dict = field(repr=False)
    provider_identity_matched: bool = False
    identity_independently_verified: bool = False
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False
    authorized_for_customer_display: bool = False

class IndianApiPrimary:
    """Use a server-owned instance; cooldown is process-local, not a distributed quota."""
    def __init__(self, *, api_key, host="stock.indianapi.in", enabled=False,
                 access_authorized=False, opener=None, clock=monotonic):
        if host not in HOSTS:
            raise ValueError("unsupported IndianAPI host")
        self._enabled = enabled is True and access_authorized is True
        if self._enabled and (not isinstance(api_key, str) or not api_key.strip()
                              or any(ord(c) <= 32 or ord(c) == 127 for c in api_key)):
            raise ValueError("missing or invalid API credential")
        self._key = api_key
        self._host = host
        self._opener = opener or build_opener(ProxyHandler({}), _NoRedirect())
        self._clock = clock
        self._lock = Lock()
        self._blocked_until = 0
        self._routes = {}
        self._busy = False

    def _get(self, symbol, endpoint, params, *, isin=None):
        symbol = _symbol(symbol)
        if not self._enabled:
            raise SourceUnavailable("provider_disabled")
        route = (endpoint, tuple(sorted(params.items())))
        with self._lock:
            now = self._clock()
            if self._busy or now < self._blocked_until or now < self._routes.get(route, 0):
                raise SourceUnavailable("provider_cooldown_or_busy")
            self._busy = True
        delay = 0
        global_delay = 0
        try:
            url = "https://" + self._host + endpoint + "?" + urlencode(params)
            req = Request(url, headers={"X-API-Key": self._key, "Accept": "application/json"})
            with self._opener.open(req, timeout=20) as response:
                if response.status != 200 or response.geturl() != url:
                    raise SourceUnavailable("unexpected_http_response")
                raw = response.read(MAX_BYTES + 1)
            if not 0 < len(raw) <= MAX_BYTES:
                raise SourceUnavailable("invalid_response_size")
            payload = json.loads(raw, object_pairs_hook=_strict_object,
                                 parse_float=Decimal, parse_constant=_bad_constant)
            if not isinstance(payload, dict) or not payload or payload.get("error"):
                delay = 600
                raise SourceUnavailable("no_candidate_data")
            matched = False
            if endpoint == "/stock":
                profile = payload.get("companyProfile")
                if not isinstance(profile, dict):
                    raise SourceUnavailable("missing_provider_identity")
                if profile.get("exchangeCodeNse") != symbol:
                    raise SourceUnavailable("provider_symbol_mismatch")
                if isin is not None and profile.get("isInId") != isin:
                    raise SourceUnavailable("provider_isin_mismatch")
                matched = isin is not None
            return IndianApiSnapshot(symbol, endpoint, url,
                datetime.now(timezone.utc).isoformat(), sha256(raw).hexdigest(),
                payload, matched)
        except HTTPError as exc:
            if exc.code in (401, 402, 429):
                global_delay = 900
            elif exc.code == 403:
                delay = 900
            else:
                delay = 120
            raise SourceUnavailable("http_" + str(exc.code)) from None
        except (URLError, TimeoutError, OSError):
            global_delay = 120
            raise SourceUnavailable("transport_unavailable") from None
        except SourceUnavailable:
            delay = max(delay, 120)
            raise
        except (ValueError, UnicodeError, RecursionError):
            delay = 120
            raise SourceUnavailable("invalid_payload") from None
        finally:
            with self._lock:
                self._busy = False
                now = self._clock()
                self._blocked_until = max(self._blocked_until, now + global_delay)
                self._routes = {k: v for k, v in self._routes.items() if v > now}
                if delay and len(self._routes) < 512:
                    self._routes[route] = now + delay

    def stock(self, symbol, *, isin=None):
        if isin is not None and (not isinstance(isin, str)
                                 or not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", isin)):
            raise ValueError("invalid ISIN format")
        return self._get(symbol, "/stock", {"name": symbol}, isin=isin)

    def historical_stats(self, symbol, *, stats):
        if stats not in STATS:
            raise ValueError("unsupported financial stats")
        return self._get(symbol, "/historical_stats", {"stock_name": symbol, "stats": stats})

    def historical_prices(self, symbol, *, period="5yr"):
        if period not in {"1yr", "5yr"}:
            raise ValueError("unsupported historical period")
        # No assumption that this endpoint contains daily OHLCV.
        return self._get(symbol, "/historical_data",
                         {"stock_name": symbol, "period": period, "filter": "price"})
