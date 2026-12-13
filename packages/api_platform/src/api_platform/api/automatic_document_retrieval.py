"""Opt-in retrieval of issuer-bound, reviewed SEC JSON evidence candidates.

Discovery is never permission. Both SEC endpoints are complementary, not
interchangeable statements. No retrieved evidence authorizes valuation.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
from collections import deque
from copy import deepcopy
from pathlib import Path
from threading import Lock
from time import monotonic

_MAX_BYTES = 20_000_000
_MAX_STORAGE_BYTES = 256_000_000
_LOCK = Lock()
_ATTEMPTS = deque()
_CACHE = {}


def _issuer(exchange, symbol):
    from dsp_platform import SEC_REVIEWED_ISSUERS as ISSUERS
    return ISSUERS.get((exchange, symbol))


def _permitted(source_id, capability, url):
    from dsp_platform import evaluate_public_source_access as evaluate_source_access
    return evaluate_source_access(source_id, capability, url).permitted is True


def _fetch(url):
    from dsp_platform import (
        DefaultSafeHttpFetcher, UrlSafetyPolicy,
    )
    return DefaultSafeHttpFetcher(policy=UrlSafetyPolicy(
        timeout_seconds=10, max_redirects=0, max_body_bytes=_MAX_BYTES,
        allowed_content_types=frozenset({"application/json"}),
    )).fetch_with_raw(url)


def _result(status, reason=None, attempts=(), cached=False):
    return dict(status=status, limitation=reason, attempts=list(attempts),
                cache_hit=cached, independently_verified=False,
                financial_metrics_verified=False, authorized_for_valuation=False,
                authorized_for_buffett=False)


def _targets(cik):
    return (
        ("SEC_SUBMISSIONS", "filing_discovery", f"https://data.sec.gov/submissions/CIK{cik}.json"),
        ("SEC_COMPANY_FACTS", "structured_fundamentals", f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"),
    )


def _root():
    # Separate opt-in, private storage; never modify the pinned evidence catalog.
    configured = os.getenv("DSP_AUTO_EVIDENCE_ROOT", "")
    if not configured:
        raise ValueError("storage_not_configured")
    path = Path(configured)
    if (not path.is_absolute() or path.name != "automatic-research"
            or path.resolve() != path or not path.is_dir()
            or path.stat().st_mode & 0o077 or path.stat().st_uid != os.geteuid()):
        raise ValueError("invalid_private_storage")
    return path


def _retain(root, suffix, raw):
    digest = hashlib.sha256(raw).hexdigest()
    path = root / (digest + suffix)
    # Content-addressed, private, atomic replace. Never follow existing symlinks.
    if path.is_symlink():
        raise ValueError("unsafe_storage_object")
    if path.exists():
        if not path.is_file() or path.stat().st_size != len(raw) or path.read_bytes() != raw:
            raise ValueError("storage_integrity_conflict")
        return digest
    used = 0
    for item in root.iterdir():
        if item.is_symlink() or not item.is_file():
            raise ValueError("unexpected_storage_entry")
        used += item.stat().st_size
    if used + len(raw) > _MAX_STORAGE_BYTES:
        raise ValueError("storage_quota_exceeded")
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=root, delete=False) as handle:
            tmp = Path(handle.name)
            handle.write(raw)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
        return digest
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def _reject_duplicates(pairs):
    obj = {}
    for k, v in pairs:
        if k in obj:
            raise ValueError("duplicate_json_key")
        obj[k] = v
    return obj


def _reject_constant(value):
    raise ValueError("nonfinite_json")


def _acquire(root, target, cik, identity):
    source, capability, url = target
    entry = {"source_id": source, "url": url, "status": "unavailable", "request_attempted": False}
    try:
        if not _permitted(source, capability, url):
            return dict(entry, status="blocked", reason="access_review_required")
        entry["request_attempted"] = True
        doc, raw = _fetch(url)
        if (doc.status_code != 200 or doc.url != url or doc.final_url != url
                or doc.redirect_chain or doc.content_type != "application/json"
                or not isinstance(raw, bytes) or not 0 < len(raw) <= _MAX_BYTES
                or hashlib.sha256(raw).hexdigest() != doc.content_hash):
            return dict(entry, reason="response_integrity_failure")
        payload = json.loads(raw, object_pairs_hook=_reject_duplicates, parse_constant=_reject_constant)
        if not isinstance(payload, dict) or str(payload.get("cik")).zfill(10) != cik:
            return dict(entry, reason="issuer_cik_mismatch")
        field = "filings" if source == "SEC_SUBMISSIONS" else "facts"
        if not isinstance(payload.get(field), dict) or not payload[field]:
            return dict(entry, reason="unexpected_document_schema")
        digest = _retain(root, ".json", raw)
        record = {"schema_version": 1, "source_id": source, "url": url,
                  "cik": cik, "exchange": identity["exchange"], "symbol": identity["symbol"],
                  "candidate_isin": identity["isin"], "retrieved_at": doc.fetched_at,
                  "bytes": len(raw), "content_hash": digest,
                  "financial_metrics_verified": False, "authorized_for_valuation": False}
        manifest_hash = _retain(root, ".manifest.json", json.dumps(record, sort_keys=True).encode())
        return dict(entry, status="retrieved_for_review", content_hash=digest,
                    manifest_hash=manifest_hash, retrieved_at=doc.fetched_at, bytes=len(raw))
    except TimeoutError:
        return dict(entry, reason="source_timeout")
    except Exception:
        # No raw provider or filesystem errors in public API responses.
        return dict(entry, reason="source_or_storage_unavailable")




def _canonical_registry_targets(discovery):
    """Derive candidate routes from the existing source registry.

    Registry membership is not authorization. Every candidate
    must pass the central endpoint access policy.
    """
    from data_engine.universal_source_registry import (
        SOURCE_REGISTRY,
        source_matches_url,
    )
    from dsp_platform.research_retrieval.universal_acquisition import (
        AcquisitionTarget,
    )
    from dsp_platform.research_retrieval.url_safety import (
        validate_url_safety,
    )
    from urllib.parse import urlsplit

    allowed_capabilities = frozenset({
        "filings",
        "fundamentals",
        "structured_fundamentals",
        "company_identity",
        "filing_discovery",
        "fund_nav",
        "fund_identity",
        "fund_portfolio",
        "fund_expenses",
        "corporate_actions",
        "shares",
        "credit_ratings",
    })

    if not isinstance(discovery, dict):
        return ()

    documents = discovery.get("documents", [])

    if not isinstance(documents, list):
        return ()

    targets = []
    seen = set()

    for item in documents[:8]:

        if not isinstance(item, dict):
            continue

        url = item.get("url")

        if (
            not isinstance(url, str)
            or len(url) > 4096
            or url in seen
            or any(
                ord(c) <= 32
                or ord(c) == 127
                or c == chr(92)
                for c in url
            )
        ):
            continue

        try:
            validate_url_safety(url)

            parsed = urlsplit(url)

            if (
                parsed.query
                or parsed.fragment
                or parsed.username is not None
                or parsed.password is not None
            ):
                continue

            # Preserve issuer-specific SEC CIK validation.
            if parsed.hostname == "data.sec.gov":
                continue

        except (ValueError, TypeError):
            continue

        for source in SOURCE_REGISTRY.values():

            if source.authority not in {
                "primary",
                "secondary",
                "issuer_specific",
            }:
                continue

            if not source_matches_url(
                source.source_id, url
            ):
                continue

            capabilities = sorted(
                source.capabilities
                & allowed_capabilities
            )

            selected = None

            for capability in capabilities:

                if _permitted(
                    source.source_id,
                    capability,
                    url,
                ) is True:

                    selected = AcquisitionTarget(
                        source_id=source.source_id,
                        capability=capability,
                        url=url,
                    )

                    break

            if selected is not None:
                targets.append(selected)
                seen.add(url)
                break

    return tuple(targets)


def _universal_targets(discovery):
    """Resolve discovered URLs through server-configured routes.

    Route configuration does not itself grant access.
    The existing central access policy must also permit every request.
    """
    from urllib.parse import urlsplit
    from dsp_platform.research_retrieval.universal_acquisition import (
        AcquisitionTarget,
    )

    configured = os.getenv("DSP_UNIVERSAL_SOURCE_ROUTES", "")

    if not configured:
        return _canonical_registry_targets(discovery)

    if len(configured) > 32768:
        return ()

    try:
        routes = json.loads(
            configured,
            object_pairs_hook=_reject_duplicates,
            parse_constant=_reject_constant,
        )
    except (ValueError, TypeError):
        return ()

    if not isinstance(routes, list) or len(routes) > 32:
        return ()

    documents = (discovery or {}).get("documents", [])

    if not isinstance(documents, list):
        return ()

    targets = []
    seen = set()

    for item in documents[:8]:

        if not isinstance(item, dict):
            continue

        url = item.get("url")

        if not isinstance(url, str) or len(url) > 4096:
            continue

        if url in seen:
            continue

        try:
            parsed = urlsplit(url)
            if (
                parsed.scheme != "https"
                or parsed.username is not None
                or parsed.password is not None
                or parsed.port not in (None, 443)
                or parsed.query
                or parsed.fragment
            ):
                continue
        except ValueError:
            continue

        for route in routes:

            if not isinstance(route, dict):
                continue

            host = route.get("host")
            prefix = route.get("path_prefix")
            source_id = route.get("source_id")
            capability = route.get("capability")

            if not all(
                isinstance(v, str) and v
                for v in (
                    host, prefix, source_id, capability
                )
            ):
                continue

            # Preserve the existing SEC schema-specific pathway.
            if parsed.hostname == "data.sec.gov":
                continue

            if (
                parsed.hostname == host
                and prefix.startswith("/")
                and parsed.path.startswith(prefix)
            ):
                targets.append(
                    AcquisitionTarget(
                        source_id=source_id,
                        capability=capability,
                        url=url,
                    )
                )

                seen.add(url)
                break

    return tuple(targets)


def _retain_universal_candidate(root, raw, manifest):

    digest = hashlib.sha256(raw).hexdigest()

    if digest != manifest.get("content_hash"):
        raise ValueError("candidate_hash_mismatch")

    retained = _retain(root, ".candidate", raw)

    if retained != digest:
        raise ValueError("retained_hash_mismatch")

    _retain(
        root,
        ".manifest.json",
        json.dumps(
            manifest,
            sort_keys=True,
            allow_nan=False,
        ).encode(),
    )


def _maybe_retrieve_universal(assessment, discovery):
    """Private, bounded acquisition without financial authorization."""

    from dsp_platform.research_retrieval.universal_acquisition import (
        AcquisitionIdentity,
        UniversalDocumentAcquirer,
    )

    identity = assessment.get("identity") or {}

    if not isinstance(identity, dict):
        return _result("blocked", "invalid_candidate_identity")

    if identity.get("ambiguous") is not False:
        return _result("blocked", "ambiguous_identity")

    try:
        subject = AcquisitionIdentity(
            symbol=identity.get("symbol"),
            exchange=identity.get("exchange"),
            isin=identity.get("isin"),
            currency=identity.get("currency"),
            asset_class=identity.get("asset_class"),
        )
    except ValueError:
        return _result("blocked", "invalid_candidate_identity")

    targets = _universal_targets(discovery)

    if not targets:
        return None

    try:
        root = _root()
    except (OSError, ValueError):
        return _result(
            "deferred",
            "private_evidence_storage_unavailable",
        )

    if not _LOCK.acquire(blocking=False):
        return _result(
            "deferred",
            "retrieval_capacity_busy",
        )

    try:
        now = monotonic()

        while _ATTEMPTS and now - _ATTEMPTS[0] >= 3600:
            _ATTEMPTS.popleft()

        if (
            len(_ATTEMPTS) >= 3
            or (
                _ATTEMPTS
                and now - _ATTEMPTS[-1] < 60
            )
        ):
            return _result(
                "deferred",
                "retrieval_request_budget",
            )

        _ATTEMPTS.append(now)

        engine = UniversalDocumentAcquirer(
            access_policy=_permitted,
            retain=lambda raw, manifest:
                _retain_universal_candidate(
                    root, raw, manifest
                ),
        )

        result = engine.collect(subject, targets)

        result.update({
            "cache_hit": False,
            "authorized_for_buffett": False,
            "authorized_for_valuation": False,
            "financial_metrics_verified": False,
            "independently_verified": False,
        })

        if result["status"] != "retrieved_for_review":
            result["limitation"] = (
                "some_or_all_documents_unavailable"
            )
        else:
            result["limitation"] = None

        return result

    finally:
        _LOCK.release()


def maybe_retrieve_documents(assessment, discovery=None):
    """Return metadata only. Both reviewed endpoints are tried once per batch.

    Per-process limits: one concurrent batch, three batches/hour; cache complete
    results for 15 minutes, partial/failed results for five minutes. Each HTTP
    request uses the existing bounded-body, DNS-pinned, no-redirect fetcher.
    """
    if (os.getenv("DSP_AUTO_DOCUMENT_RETRIEVAL", "false").strip().lower() != "true"
            or os.getenv("DSP_ENVIRONMENT", "").strip().lower() not in {"test", "staging"}):
        return None
    if assessment.get("status") not in {"reference_candidate", "legacy_identity"}:
        return None
    if (
        os.getenv(
            "DSP_UNIVERSAL_DOCUMENT_RETRIEVAL",
            "false",
        ).strip().lower() == "true"
    ):
        universal = _maybe_retrieve_universal(
            assessment, discovery
        )
        if universal is not None:
            return universal

    identity = assessment.get("identity") or {}
    if (identity.get("ambiguous") is not False or identity.get("asset_class") != "equity"
            or identity.get("currency") != "INR" or identity.get("exchange") not in {"NSE", "BSE"}):
        return None
    issuer = _issuer(identity.get("exchange"), identity.get("symbol"))
    if not issuer or issuer["isin"] != identity.get("isin"):
        return _result("blocked", "no_reviewed_issuer_mapping")
    cik = issuer["cik"]
    if not isinstance(cik, str) or not re.fullmatch(r"[0-9]{10}", cik):
        return _result("blocked", "invalid_issuer_mapping")
    try:
        root = _root()
    except (OSError, ValueError):
        return _result("deferred", "private_evidence_storage_unavailable")
    if not _LOCK.acquire(blocking=False):
        return _result("deferred", "retrieval_capacity_busy")
    try:
        key = (str(root), identity["exchange"], identity["symbol"], identity["isin"], cik)
        now = monotonic()
        for old in list(_CACHE):
            if _CACHE[old][0] <= now:
                del _CACHE[old]
        cached = _CACHE.get(key)
        if cached:
            return dict(deepcopy(cached[1]), cache_hit=True)
        while _ATTEMPTS and now - _ATTEMPTS[0] >= 3600:
            _ATTEMPTS.popleft()
        if len(_ATTEMPTS) >= 3 or (_ATTEMPTS and now - _ATTEMPTS[-1] < 60):
            return _result("deferred", "retrieval_request_budget")
        _ATTEMPTS.append(now)
        # Prefer eligible discovered targets; never fetch an arbitrary AI URL.
        discovered = {d.get("url") for d in (discovery or {}).get("documents", [])
                      if isinstance(d, dict) and isinstance(d.get("url"), str)}
        targets = sorted(_targets(cik), key=lambda target: target[2] not in discovered)
        attempts = [_acquire(root, target, cik, identity) for target in targets]
        count = sum(a["status"] == "retrieved_for_review" for a in attempts)
        status = "retrieved_for_review" if count == 2 else "partial" if count else "unavailable"
        result = _result(status, None if count == 2 else "some_or_all_documents_unavailable", attempts)
        _CACHE[key] = (monotonic() + (900 if count == 2 else 300), deepcopy(result))
        return result
    finally:
        _LOCK.release()
