"""Bounded multi-source acquisition of private document candidates."""

from __future__ import annotations

import hashlib
import re

from dataclasses import dataclass
from urllib.parse import urlsplit

from .url_safety import (
    DefaultSafeHttpFetcher,
    UrlSafetyPolicy,
    validate_url_safety,
)


MAX_DOCUMENTS = 8
MAX_BYTES = 20_000_000

CONTENT_TYPES = frozenset({
    "application/pdf",
    "text/html",
    "text/plain",
    "application/json",
    "application/xml",
    "text/xml",
})


@dataclass(frozen=True, slots=True)
class AcquisitionIdentity:
    symbol: str
    exchange: str
    isin: str
    currency: str
    asset_class: str

    def __post_init__(self):
        rules = (
            (self.symbol, r"[A-Z0-9.&_-]{1,40}"),
            (self.exchange, r"[A-Z0-9_-]{1,20}"),
            (self.isin, r"[A-Z]{2}[A-Z0-9]{9}[0-9]"),
            (self.currency, r"[A-Z]{3}"),
            (self.asset_class, r"[a-z][a-z0-9_]{0,39}"),
        )

        if not all(
            isinstance(value, str)
            and re.fullmatch(pattern, value)
            for value, pattern in rules
        ):
            raise ValueError("INVALID_CANDIDATE_IDENTITY")


@dataclass(frozen=True, slots=True)
class AcquisitionTarget:
    source_id: str
    capability: str
    url: str


class UniversalDocumentAcquirer:

    def __init__(
        self,
        *,
        access_policy,
        retain,
        fetcher=None,
    ):
        self.access_policy = access_policy
        self.retain = retain

        self.fetcher = (
            fetcher if fetcher is not None else
            DefaultSafeHttpFetcher(
                policy=UrlSafetyPolicy(
                    timeout_seconds=10,
                    max_redirects=0,
                    max_body_bytes=MAX_BYTES,
                    allowed_content_types=CONTENT_TYPES,
                )
            )
        )

    def _acquire(self, identity, target):

        result = {
            "source_id": target.source_id,
            "status": "unavailable",
            "request_attempted": False,
            "financial_metrics_verified": False,
            "authorized_for_valuation": False,
            "authorized_for_customer_display": False,
        }

        try:
            url = target.url

            if (
                not isinstance(url, str)
                or len(url) > 4096
                or any(
                    ord(c) <= 32
                    or ord(c) == 127
                    or c == "\\"
                    for c in url
                )
            ):
                return dict(
                    result,
                    status="blocked",
                    reason="unsafe_url",
                )

            validate_url_safety(url)

            parsed = urlsplit(url)

            if (
                parsed.username is not None
                or parsed.password is not None
                or parsed.query
                or parsed.fragment
            ):
                return dict(
                    result,
                    status="blocked",
                    reason="endpoint_review_required",
                )

            if self.access_policy(
                target.source_id,
                target.capability,
                url,
            ) is not True:
                return dict(
                    result,
                    status="blocked",
                    reason="access_review_required",
                )

            result["request_attempted"] = True

            # Prefer acquisition independent of document parsing.
            raw_fetch = getattr(self.fetcher, "fetch_raw", None)

            if callable(raw_fetch):
                doc, raw = raw_fetch(url)
            elif isinstance(self.fetcher, DefaultSafeHttpFetcher):
                raise RuntimeError("RAW_ACQUISITION_REQUIRED")
            else:
                # Compatibility for explicitly injected legacy adapters.
                doc, raw = self.fetcher.fetch_with_raw(url)

            if (
                doc.status_code != 200
                or doc.url != url
                or doc.final_url != url
                or doc.redirect_chain
                or doc.content_type not in CONTENT_TYPES
                or not isinstance(raw, bytes)
                or not 0 < len(raw) <= MAX_BYTES
            ):
                return dict(
                    result,
                    reason="response_integrity_failure",
                )

            digest = hashlib.sha256(raw).hexdigest()

            if digest != doc.content_hash:
                return dict(
                    result,
                    reason="document_hash_mismatch",
                )

            manifest = {
                "schema_version": 1,
                "source_id": target.source_id,
                "capability": target.capability,
                "source_url": url,
                "symbol": identity.symbol,
                "exchange": identity.exchange,
                "candidate_isin": identity.isin,
                "currency": identity.currency,
                "asset_class": identity.asset_class,
                "retrieved_at": doc.fetched_at,
                "content_type": doc.content_type,
                "content_hash": digest,
                "bytes": len(raw),
                "identity_verified": False,
                "financial_metrics_verified": False,
                "authorized_for_valuation": False,
                "authorized_for_customer_display": False,
                "evidence_class": "private_document_candidate",
                "document_parse_status": "not_requested",
            }

            self.retain(raw, manifest)

            return dict(
                result,
                status="retrieved_for_review",
                content_hash=digest,
                bytes=len(raw),
            )

        except TimeoutError:
            return dict(
                result,
                reason="source_timeout",
            )

        except Exception:
            return dict(
                result,
                reason="source_or_storage_unavailable",
            )

    def collect(self, identity, targets):

        if not isinstance(identity, AcquisitionIdentity):
            raise ValueError("INVALID_CANDIDATE_IDENTITY")

        attempts = []
        seen = set()

        for index, target in enumerate(targets):

            if index >= MAX_DOCUMENTS:
                break

            if not isinstance(target, AcquisitionTarget):
                continue

            if not all(
                isinstance(v, str)
                for v in (
                    target.source_id,
                    target.capability,
                    target.url,
                )
            ):
                continue

            if target.url in seen:
                continue

            seen.add(target.url)

            attempts.append(
                self._acquire(identity, target)
            )

        count = sum(
            a["status"] == "retrieved_for_review"
            for a in attempts
        )

        if attempts and count == len(attempts):
            status = "retrieved_for_review"
        elif count:
            status = "partial"
        else:
            status = "unavailable"

        return {
            "status": status,
            "attempts": attempts,
            "documents_retrieved": count,
            "independently_verified": False,
            "financial_metrics_verified": False,
            "authorized_for_valuation": False,
            "authorized_for_customer_display": False,
        }
