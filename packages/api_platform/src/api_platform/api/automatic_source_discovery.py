"""Bounded, opt-in discovery of unverified document candidates.

This adapter never fetches a discovered URL, verifies a metric, or authorizes
an investment calculation. The server-side feature flag is off by default.
"""
from __future__ import annotations

import os
import re
from collections import OrderedDict, deque
from threading import Lock
from time import monotonic
from urllib.parse import unquote_plus, urlsplit, urlunsplit

_TRACKING = frozenset({"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"})
_HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}")


def _candidate_url(url):
    if not isinstance(url, str) or len(url) > 4096:
        return None
    if any(ord(c) <= 32 or ord(c) == 127 or c == "\\" for c in url):
        return None
    try:
        p = urlsplit(url)
        host = p.hostname or ""
        if (p.scheme != "https" or not _HOST.fullmatch(host)
                or host.endswith((".internal", ".local", ".localhost", ".test", ".invalid"))
                or p.username is not None or p.password is not None
                or p.port not in (None, 443)):
            return None
        # Preserve the exact order, encoding and values of non-tracking fields.
        # Do not expose signed/authenticated URLs in this public candidate list.
        fields = [part for part in p.query.split("&") if part]
        remaining = [part for part in fields
                     if unquote_plus(part.partition("=")[0]).lower() not in _TRACKING]
        if remaining:
            return None  # endpoint review is needed; never silently rewrite a meaningful query
        page = re.fullmatch(r"page=([1-9][0-9]{0,4})", p.fragment)
        return urlunsplit(("https", host, p.path or "/", "", "")), (int(page[1]) if page else None)
    except (ValueError, UnicodeError):
        return None


def _group_sources(sources):
    groups = {}
    for index, source in enumerate(sources):
        if index >= 20:
            break
        parsed = _candidate_url(getattr(source, "url", None))
        if parsed is None:
            continue
        url, page = parsed
        if url not in groups:
            if len(groups) >= 8:
                continue
            groups[url] = set()
        if page is not None:
            groups[url].add(page)
    return tuple((url, tuple(sorted(pages))) for url, pages in groups.items())


def _discover(query):
    from llm_adapters.web_research import OpenAIWebResearch
    return OpenAIWebResearch().discover(query)


class _DiscoveryState:
    def __init__(self):
        self.lock = Lock()
        self.attempts = deque()
        self.cache = OrderedDict()
        self.busy = False


_STATE = _DiscoveryState()


def _response(status, reason, documents=()):
    return {
        "status": status,
        "limitation": reason,
        "documents": [{"url": url, "citation_pages": list(pages)} for url, pages in documents],
        "independently_verified": False,
        "financial_metrics_verified": False,
        "authorized_for_valuation": False,
        "retrieval_performed": False,
    }


def maybe_discover_sources(assessment):
    """Return None when disabled/ineligible, otherwise unverified candidates.

    Budgets are process-local: one concurrent call, one start per minute,
    six starts per rolling hour. Success cache: 15 min. Failure cache: 60 s.
    """
    if os.getenv("DSP_AUTO_SOURCE_DISCOVERY", "false").strip().lower() != "true":
        return None
    if os.getenv("DSP_ENVIRONMENT", "").strip().lower() not in {"test", "staging"}:
        return None
    if assessment.get("status") not in {"reference_candidate", "legacy_identity"}:
        return None
    identity = assessment.get("identity") or {}
    symbol, venue, isin = (identity.get(k) for k in ("symbol", "exchange", "isin"))
    if (venue not in {"NSE", "BSE"} or identity.get("currency") != "INR"
            or identity.get("asset_class") != "equity"
            or identity.get("ambiguous") is not False
            or not isinstance(symbol, str) or not re.fullmatch(r"[A-Z0-9.&-]{1,32}", symbol)
            or not isinstance(isin, str) or not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", isin)):
        return None
    key = (venue, symbol, isin)
    state = _STATE
    now = monotonic()
    with state.lock:
        cached = state.cache.get(key)
        if cached is not None and cached[0] > now:
            return _response(*cached[1])
        if cached is not None:
            del state.cache[key]
        while state.attempts and now - state.attempts[0] >= 3600:
            state.attempts.popleft()
        if state.busy:
            return _response("deferred", "discovery_capacity_busy")
        if len(state.attempts) >= 6 or (state.attempts and now - state.attempts[-1] < 60):
            return _response("deferred", "discovery_request_budget")
        state.busy = True
        state.attempts.append(now)
    result = ("unavailable", "discovery_failed", ())
    try:
        query = (
            f"Find official financial disclosure URLs for Indian listed security "
            f"{venue} {symbol}, candidate ISIN {isin}. Independently confirm issuer "
            "identity; look for the latest published consolidated annual and quarterly "
            "financial results, outstanding share disclosures and corporate actions. "
            "Prefer issuer and regulatory filings; return citations, not guessed values "
            "or investment recommendations."
        )
        response = _discover(query)
        if response.status == "discovered":
            docs = _group_sources(response.sources)
            result = ("discovered", None, docs) if docs else ("unavailable", "no_eligible_citation_urls", ())
        else:
            result = ("unavailable", "provider_discovery_unavailable", ())
    except Exception:
        # Do not expose provider error strings, credentials or request internals.
        result = ("unavailable", "discovery_failed", ())
    finally:
        with state.lock:
            ttl = 900 if result[0] == "discovered" else 60
            state.cache[key] = (monotonic() + ttl, result)
            state.cache.move_to_end(key)
            while len(state.cache) > 128:
                state.cache.popitem(last=False)
            state.busy = False
    return _response(*result)
