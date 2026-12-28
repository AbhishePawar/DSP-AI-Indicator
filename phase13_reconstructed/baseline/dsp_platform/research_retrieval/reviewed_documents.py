"""Bounded, reviewed-issuer document acquisition, not financial verification."""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from types import MappingProxyType

from .url_safety import DefaultSafeHttpFetcher, UrlSafetyPolicy


class ReviewedDocumentError(ValueError):
    """Document is unavailable or cannot enter the candidate evidence store."""


@dataclass(frozen=True, slots=True)
class ReviewedSource:
    ticker: str
    exchange: str
    isin: str
    kind: str
    url: str
    period_end: str | None = None


# Server-reviewed exact URLs; no caller-supplied URL or dynamic discovery.
SOURCES = MappingProxyType({
    ("NSE", "TCS"): (
        ReviewedSource("TCS", "NSE", "INE467B01029", "issuer_identity",
            "https://www.tcs.com/investor-relations/investor-faqs"),
        ReviewedSource("TCS", "NSE", "INE467B01029", "annual_results_release",
            "https://www.tcs.com/who-we-are/newsroom/press-release/tcs-financial-results-q4-fy-2026",
            "2026-03-31"),
    ),
})
# Alternate public exchange filings, independently reviewed exact URLs.
EXCHANGE_SOURCES = MappingProxyType({
    ("NSE", "TCS"): (
        ReviewedSource("TCS", "NSE", "INE467B01029", "nse_annual_consolidated",
            "https://nsearchives.nseindia.com/corporate/ixbrl/INTEGRATED_FILING_INDAS_150312_09042026234218_iXBRL_WEB.html",
            "2026-03-31"),
        ReviewedSource("TCS", "NSE", "INE467B01029", "nse_interim_consolidated",
            "https://nsearchives.nseindia.com/corporate/ixbrl/INTEGRATED_FILING_INDAS_200121_08102026220810_iXBRL_WEB.html",
            "2026-09-30"),
    ),
})
MAX_BYTES = 5_000_000


def reviewed_exchange_sources(ticker: str, exchange: str) -> tuple[ReviewedSource, ...]:
    return EXCHANGE_SOURCES.get((exchange.strip().upper(), ticker.strip().upper()), ())


def _check_exchange_markers(source, text):
    # These textual markers reject obvious mismatches, not certify taxonomy or figures.
    required = (
        r"nse symbol\s*tcs\b",
        r"isin\s*ine467b01029\b",
        r"description of presentation currency\s*inr\b",
        r"level of rounding used in financial results\s*lakhs\b",
        r"nature of report standalone or consolidated\s*consolidated\b",
        r"whether results are audited or unaudited for the quarter ended\s*audited\b",
    )
    if not all(re.search(marker, text) for marker in required):
        raise ReviewedDocumentError("NSE_FILING_MARKERS_MISSING")
    year, month, day = source.period_end.split("-")
    if not re.search(r"date of end of reporting period\s*" + day + "-" + month + "-" + year + r"\b", text):
        raise ReviewedDocumentError("NSE_REPORTING_PERIOD_MISMATCH")
    quarter = "fourth quarter" if source.kind == "nse_annual_consolidated" else "second quarter"
    if not re.search(r"reporting quarter\s*" + quarter + r"\b", text):
        raise ReviewedDocumentError("NSE_REPORTING_QUARTER_MISMATCH")



def reviewed_sources(ticker: str, exchange: str) -> tuple[ReviewedSource, ...]:
    key = (exchange.strip().upper(), ticker.strip().upper())
    result = SOURCES.get(key)
    if not result:
        raise ReviewedDocumentError("ISSUER_NOT_REVIEWED")
    return result


def acquire_reviewed_document(source: ReviewedSource, *, fetcher=None):
    """Return private candidate metadata plus exact source bytes."""
    if source not in (reviewed_sources(source.ticker, source.exchange)
                      + reviewed_exchange_sources(source.ticker, source.exchange)):
        raise ReviewedDocumentError("SOURCE_NOT_REVIEWED")
    # No redirect, even to another public host. Existing fetcher pins DNS and
    # verifies TLS; the exact reviewed URL is the only permitted destination.
    if fetcher is None:
        fetcher = DefaultSafeHttpFetcher(policy=UrlSafetyPolicy(
            max_redirects=0, timeout_seconds=15.0,
            max_body_bytes=MAX_BYTES,
            allowed_content_types=frozenset({"text/html"}),
        ))
    try:
        doc, raw = fetcher.fetch_with_raw(source.url)
    except Exception:
        raise ReviewedDocumentError("REVIEWED_SOURCE_UNAVAILABLE") from None
    if (doc.url != source.url or doc.final_url != source.url
            or doc.redirect_chain or doc.status_code != 200
            or doc.content_type != "text/html"):
        raise ReviewedDocumentError("DOCUMENT_TRANSPORT_MISMATCH")
    if not isinstance(raw, bytes) or not 0 < len(raw) <= MAX_BYTES:
        raise ReviewedDocumentError("INVALID_DOCUMENT_SIZE")
    digest = hashlib.sha256(raw).hexdigest()
    if doc.content_hash != digest:
        raise ReviewedDocumentError("DOCUMENT_HASH_MISMATCH")
    # Basic issuer marker is only a rejection guard, not issuer verification.
    text = " ".join(doc.text_content.casefold().split())
    if "tcs" not in text or "tata consultancy services" not in text:
        raise ReviewedDocumentError("ISSUER_MARKERS_MISSING")
    if source.kind == "issuer_identity" and source.isin.casefold() not in text:
        raise ReviewedDocumentError("ISIN_MARKER_MISSING")
    if source.kind == "annual_results_release" and not any(
        marker in text for marker in ("march 31, 2026", "march 31,2026", "31 march 2026")
    ):
        raise ReviewedDocumentError("REPORTING_PERIOD_MARKER_MISSING")
    if source.kind.startswith("nse_"):
        _check_exchange_markers(source, text)
    metadata = {
        "schema_version": 1,
        "ticker": source.ticker,
        "exchange": source.exchange,
        "reviewed_isin": source.isin,
        "document_kind": source.kind,
        "expected_period_end": source.period_end,
        "source_url": source.url,
        "retrieved_at": doc.fetched_at,
        "source_hash": digest,
        "bytes": len(raw),
        "evidence_class": "reviewed_public_document_candidate",
        "identity_status": "review_required",
        "financial_evidence_verified": False,
        "authenticated_provider": False,
        "authorized_for_valuation": False,
        "authorized_for_buffett": False,
        "authorized_for_recommendation": False,
        "authorized_for_customer_display": False,
    }
    if source.kind.startswith("nse_"):
        metadata.update({
            "reported_currency_marker": "INR",
            "reported_money_scale_marker": "lakhs",
            "reported_basis_marker": "consolidated",
            "reported_audit_marker": "audited",
            "marker_status": "review_required",
        })
    return metadata, raw
