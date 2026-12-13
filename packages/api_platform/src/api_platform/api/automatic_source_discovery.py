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
    mode = os.getenv(
        "DSP_RESEARCH_DISCOVERY_MODE", "openai"
    ).strip().lower()

    if mode == "openai":
        from llm_adapters import OpenAIWebResearch
        return OpenAIWebResearch().discover(query)

    from llm_adapters.research_discovery_router import (
        route_discovery,
    )

    return route_discovery(
        query,
        mode,
        eligible=lambda source:
            _candidate_url(
                getattr(source, "url", None)
            ) is not None,
    )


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



def _universal_discovery_identity(identity):
    """Validate candidate identity; never certify it."""
    if not isinstance(identity, dict):
        return None

    if identity.get("ambiguous") is not False:
        return None

    fields = (
        identity.get("symbol"),
        identity.get("exchange"),
        identity.get("isin"),
        identity.get("currency"),
        identity.get("asset_class"),
    )

    if not all(isinstance(v, str) for v in fields):
        return None

    symbol, venue, isin, currency, asset = fields

    if not re.fullmatch(r"[A-Z0-9.&_-]{1,40}", symbol):
        return None

    if not re.fullmatch(r"[A-Z0-9_-]{1,20}", venue):
        return None

    if not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", isin):
        return None

    if not re.fullmatch(r"[A-Z]{3}", currency):
        return None

    if not re.fullmatch(r"[a-z][a-z0-9_]{0,39}", asset):
        return None

    return venue, symbol, isin, currency, asset


def _universal_discovery_query(key):
    venue, symbol, isin, currency, asset = key

    topics = {
        "equity": (
            "annual and interim financial statements, "
            "cash flows, share capital, corporate actions"
        ),
        "mutual_fund": (
            "scheme identity, NAV, portfolio disclosures, "
            "expense ratio and scheme documents"
        ),
        "etf": (
            "NAV, benchmark, tracking error, "
            "holdings and expense ratio"
        ),
        "reit": (
            "NAV, occupancy, distribution per unit, "
            "net operating income and leverage"
        ),
        "invit": (
            "distribution per unit, asset disclosures, "
            "debt, cash flows and coverage ratios"
        ),
        "bond": (
            "coupon, maturity, credit rating, "
            "issue terms and redemption disclosures"
        ),
        "fixed_income": (
            "coupon, maturity, issue terms, "
            "credit rating and cash flow schedule"
        ),
    }

    requirements = topics.get(
        asset,
        "official instrument disclosures, applicable "
        "financial statements, instrument terms and risk disclosures"
    )

    return (
        f"Find official disclosure documents for {venue} "
        f"{symbol}, candidate ISIN {isin}, "
        f"trading currency {currency}, asset class {asset}. "
        f"Locate {requirements}. "
        "Search multiple independent eligible sources, "
        "including applicable exchanges, issuers, regulators, "
        "fund houses and official repositories. "
        "Different required documents may come from "
        "different sources. "
        "Independently confirm instrument identity. "
        "Return document citations only, not guessed "
        "financial values or investment recommendations."
    )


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
    universal = (
        os.getenv("DSP_UNIVERSAL_SOURCE_DISCOVERY", "false")
        .strip().lower() == "true"
    )

    if universal:
        key = _universal_discovery_identity(identity)
        if key is None:
            return None
    else:
        if (venue not in {"NSE", "BSE"}
                or identity.get("currency") != "INR"
                or identity.get("asset_class") != "equity"
                or identity.get("ambiguous") is not False
                or not isinstance(symbol, str)
                or not re.fullmatch(r"[A-Z0-9.&-]{1,32}", symbol)
                or not isinstance(isin, str)
                or not re.fullmatch(r"[A-Z]{2}[A-Z0-9]{9}[0-9]", isin)):
            return None

        key = (venue, symbol, isin)
    cache_key = (
        key,
        os.getenv(
            "DSP_RESEARCH_DISCOVERY_MODE", "openai"
        ).strip().lower(),
    )
    state = _STATE
    now = monotonic()
    with state.lock:
        cached = state.cache.get(cache_key)
        if cached is not None and cached[0] > now:
            return _response(*cached[1])
        if cached is not None:
            del state.cache[cache_key]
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
        if universal:
            query = _universal_discovery_query(key)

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
            state.cache[cache_key] = (monotonic() + ttl, result)
            state.cache.move_to_end(cache_key)
            while len(state.cache) > 128:
                state.cache.popitem(last=False)
            state.busy = False
    return _response(*result)
