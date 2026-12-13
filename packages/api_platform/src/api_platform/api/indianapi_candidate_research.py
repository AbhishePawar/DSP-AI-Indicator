"""Optional internal research bridge for IndianAPI; no raw payload exposure.

The feature is disabled by default and restricted to staging/test. It does
not confer rights to retain or redistribute vendor data. Existing analysis
and source discovery remain available when the provider fails.
"""
from collections import OrderedDict, deque
from threading import Lock
from time import monotonic
import os
import re

from dsp_platform.research_retrieval.indianapi_primary import IndianApiPrimary
from dsp_platform.research_retrieval.amfi_identity import valid_isin
from dsp_platform.research_retrieval.indianapi_snapshot_normalization import normalize_stock_snapshot

_lock = Lock()
_attempts = deque()
_cache = OrderedDict()
_busy = False
_client = None

def _flag(name):
    return os.getenv(name, "").strip().lower() == "true"

def _unavailable(reason):
    return {
        "status": "unavailable",
        "limitation": reason,
        "provider": "indianapi",
        "financial_metrics_verified": False,
        "authorized_for_valuation": False,
        "authorized_for_customer_display": False,
    }

def maybe_indianapi_candidates(assessment):
    global _busy, _client
    if not (_flag("DSP_INDIANAPI_ENABLED") and _flag("DSP_INDIANAPI_ACCESS_AUTHORIZED")):
        return None
    if os.getenv("DSP_ENVIRONMENT", "").strip().lower() not in {"test", "staging"}:
        return None
    if not isinstance(assessment, dict) or assessment.get("status") not in {"legacy_identity", "reference_candidate"}:
        return None
    identity = assessment.get("identity")
    if not isinstance(identity, dict):
        return None
    symbol, isin = identity.get("symbol"), identity.get("isin")
    if (identity.get("exchange") != "NSE" or identity.get("currency") != "INR"
            or identity.get("asset_class") not in {"equity", "etf"}
            or identity.get("ambiguous") is not False
            or not isinstance(symbol, str) or not re.fullmatch(r"[A-Z0-9.&_-]{1,40}", symbol)
            or not isinstance(isin, str) or not valid_isin(isin)):
        return None
    key = (symbol, isin)
    with _lock:
        now = monotonic()
        cached = _cache.get(key)
        if cached and cached[0] > now:
            return dict(cached[1])
        if cached:
            del _cache[key]
        while _attempts and now - _attempts[0] >= 3600:
            _attempts.popleft()
        if _busy or len(_attempts) >= 6 or (_attempts and now - _attempts[-1] < 60):
            return _unavailable("research_capacity_deferred")
        _attempts.append(now)
        _busy = True
    result = _unavailable("provider_unavailable")
    try:
        if _client is None:
            _client = IndianApiPrimary(
                api_key=os.getenv("DSP_INDIANAPI_API_KEY", ""),
                host=os.getenv("DSP_INDIANAPI_HOST", "stock.indianapi.in"),
                enabled=True, access_authorized=True,
            )
        candidate = _client.stock(symbol, isin=isin)
        if candidate.provider_identity_matched:
            # Expose status only, not provider payload, prices or financial values.
            result = {**_unavailable(None), "status": "candidate_retrieved_for_review",
                      "provider_identity_matched": True,
                      "identity_independently_verified": False}
            # Financial coverage is calculated in memory; vendor values are
            # neither exposed nor persisted by this bridge.
            result.update(normalization_status="unavailable",
                          normalized_period_count=0, numeric_candidate_count=0)
            try:
                normalized = normalize_stock_snapshot(candidate)
                periods = normalized["periods"]
                count = sum(
                    item.get("decimal") is not None
                    for period in periods
                    for item in period.get("mapped_candidates", {}).values()
                    if isinstance(item, dict)
                )
                result.update(
                    normalization_status="partial_candidates" if count else "no_numeric_candidates",
                    normalized_period_count=len(periods),
                    numeric_candidate_count=count,
                )
            except Exception:
                # Identity-only retrieval still succeeds; other sources remain eligible.
                pass
    except Exception:
        # Do not leak provider exceptions or credentials; discovery can continue.
        pass
    finally:
        with _lock:
            _cache[key] = (monotonic() + 60, dict(result))
            _cache.move_to_end(key)
            while len(_cache) > 128:
                _cache.popitem(last=False)
            _busy = False
    return result
