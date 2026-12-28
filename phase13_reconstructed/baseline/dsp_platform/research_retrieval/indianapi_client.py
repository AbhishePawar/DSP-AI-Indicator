"""Explicit IndianAPI candidate retrieval; never an authoritative data adapter."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, datetime
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import (
    HTTPRedirectHandler, ProxyHandler, Request, build_opener,
)

from .indianapi_normalizer import normalize_payload

HOSTS = frozenset({
    "stock.indianapi.in", "dev.indianapi.in",
    "analyst.indianapi.in", "pro.indianapi.in",
})
MAX_BYTES = 4 * 1024 * 1024


class IndianApiCandidateError(RuntimeError):
    """Sanitized provider failure; no response body or credentials in message."""


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def _invalid_constant(_value):
    raise ValueError("nonfinite JSON number")


def fetch_research_candidate(*, symbol: str, api_key: str,
                             host: str = "stock.indianapi.in") -> dict:
    """Fetch once; preserve raw units and deny all investment/display authority."""
    if host not in HOSTS:
        raise IndianApiCandidateError("UNAPPROVED_HOST")
    if not isinstance(symbol, str) or not re.fullmatch(r"[A-Z0-9][A-Z0-9&.\-]{0,31}", symbol):
        raise IndianApiCandidateError("INVALID_SYMBOL")
    if (not isinstance(api_key, str) or not api_key or len(api_key) > 1024
            or not api_key.isascii() or any(c.isspace() or ord(c) < 33 for c in api_key)):
        raise IndianApiCandidateError("MISSING_OR_INVALID_KEY")
    url = f"https://{host}/stock?{urlencode({'name': symbol})}"
    request = Request(url, headers={"X-API-Key": api_key,
                                    "Accept": "application/json"}, method="GET")
    # Fixed official HTTPS hosts; never send credentials through redirects or
    # environment-configured proxies. Default HTTPS certificate checks remain.
    opener = build_opener(ProxyHandler({}), _NoRedirect())
    try:
        with opener.open(request, timeout=20) as response:
            if response.status != 200:
                raise IndianApiCandidateError(f"HTTP_{int(response.status)}")
            raw = response.read(MAX_BYTES + 1)
    except HTTPError as exc:
        code = exc.code
        exc.close()
        raise IndianApiCandidateError(f"HTTP_{code}") from None
    except (URLError, TimeoutError, OSError):
        raise IndianApiCandidateError("NETWORK_UNAVAILABLE") from None
    if not raw or len(raw) > MAX_BYTES:
        raise IndianApiCandidateError("INVALID_RESPONSE_SIZE")
    try:
        payload = json.loads(raw, object_pairs_hook=_strict_object,
                             parse_constant=_invalid_constant)
        result = normalize_payload(payload, requested_symbol=symbol,
                                   source_hash=hashlib.sha256(raw).hexdigest())
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
        raise IndianApiCandidateError("INVALID_OR_UNAVAILABLE_PAYLOAD") from None
    if not result.get("periods"):
        raise IndianApiCandidateError("NO_USABLE_CANDIDATE_PERIODS")
    result.update({
        "provider_id": "indianapi_research_candidate",
        "source_host": host,
        "retrieved_at": datetime.now(UTC).isoformat(),
        "provider_request_succeeded": True,
        "identity_status": "review_required",
        "authenticated_provider": False,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
        "authorized_for_buffett": False,
        "authorized_for_recommendation": False,
        "authorized_for_customer_display": False,
    })
    return result
